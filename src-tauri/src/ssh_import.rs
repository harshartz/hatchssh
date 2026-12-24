//! Reads servers from an OpenSSH client config (`~/.ssh/config`) and resolves jump hosts.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::db::ConnectionProfile;
use crate::error::{AppError, AppResult};
use crate::ssh_engine::expand_tilde;

const MAX_INCLUDE_DEPTH: usize = 8;
const MAX_JUMPS: usize = 8;

/// One server from the config, with its settings already worked out.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportHost {
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    /// "private_key" or "agent".
    pub auth_method: String,
    pub identity_file: Option<String>,
    /// Comma-separated jump hosts as written in the config.
    pub proxy_jump: Option<String>,
    pub proxy_command: Option<String>,
    /// Why Hatch can't connect to this one, if so.
    pub unsupported: Option<String>,
}

/// A `Host` block (or the settings before the first one, which apply to every host).
#[derive(Debug, Default)]
struct Block {
    patterns: Vec<String>,
    options: Vec<(String, String)>,
}

pub fn read_user_config() -> AppResult<Vec<ImportHost>> {
    let path = expand_tilde("~/.ssh/config");
    if !path.exists() {
        return Ok(Vec::new());
    }
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "root".into());
    let mut blocks = vec![Block {
        patterns: vec!["*".into()],
        options: Vec::new(),
    }];
    read_blocks(&path, &mut blocks, 0)?;
    let mut hosts = resolve_hosts(&blocks, &user);
    for host in &mut hosts {
        host.auth_method = auth_method(host.identity_file.as_deref()).into();
    }
    Ok(hosts)
}

/// A key file Hatch can open without asking is used directly. Otherwise the agent, if one is
/// running, is the best guess: it holds keys that are protected by a passphrase.
fn auth_method(identity_file: Option<&str>) -> &'static str {
    let agent = std::env::var_os("SSH_AUTH_SOCK").is_some();
    match identity_file {
        Some(file) if russh::keys::load_secret_key(expand_tilde(file), None).is_ok() => {
            "private_key"
        }
        _ if agent => "agent",
        _ => "private_key",
    }
}

fn read_blocks(path: &Path, blocks: &mut Vec<Block>, depth: usize) -> AppResult<()> {
    if depth > MAX_INCLUDE_DEPTH {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&std::fs::read(path)?).into_owned();
    for line in text.lines() {
        let Some((key, value)) = split_option(line) else {
            continue;
        };
        match key.as_str() {
            "host" => blocks.push(Block {
                patterns: words(&value),
                options: Vec::new(),
            }),
            // Conditions can't be evaluated here, so these settings apply to nobody.
            "match" => blocks.push(Block::default()),
            "include" => {
                // Included `Host` lines end with the file: what follows belongs to this block again.
                let current = blocks
                    .last()
                    .map(|b| b.patterns.clone())
                    .unwrap_or_default();
                for file in words(&value).iter().flat_map(|w| include_files(w)) {
                    // An unreadable include is skipped, like ssh does.
                    let _ = read_blocks(&file, blocks, depth + 1);
                    blocks.push(Block {
                        patterns: current.clone(),
                        options: Vec::new(),
                    });
                }
            }
            _ => {
                if let Some(block) = blocks.last_mut() {
                    block.options.push((key, value));
                }
            }
        }
    }
    Ok(())
}

/// `Key value`, `Key=value` or `Key "value"`; None for blank lines and comments.
fn split_option(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let end = line.find(|c: char| c.is_whitespace() || c == '=')?;
    let value = line[end..].trim_start();
    let value = value.strip_prefix('=').unwrap_or(value).trim();
    (!value.is_empty()).then(|| (line[..end].to_ascii_lowercase(), value.to_string()))
}

/// Split on spaces, keeping quoted parts together.
fn words(value: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut word = String::new();
    let mut quoted = false;
    for c in value.chars() {
        match c {
            '"' => quoted = !quoted,
            c if c.is_whitespace() && !quoted => {
                if !word.is_empty() {
                    out.push(std::mem::take(&mut word));
                }
            }
            c => word.push(c),
        }
    }
    if !word.is_empty() {
        out.push(word);
    }
    out
}

/// Files named by an `Include`: relative to `~/.ssh`, with wildcards in the file name.
fn include_files(pattern: &str) -> Vec<PathBuf> {
    let mut path = expand_tilde(pattern);
    if path.is_relative() {
        path = expand_tilde("~/.ssh").join(path);
    }
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if !name.contains(['*', '?']) {
        return vec![path];
    }
    let Some(entries) = path.parent().and_then(|dir| std::fs::read_dir(dir).ok()) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| wildcard_match(&name, &e.file_name().to_string_lossy()))
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    files.sort();
    files
}

/// Shell-style match with `*` and `?`.
fn wildcard_match(pattern: &str, text: &str) -> bool {
    let (p, t): (Vec<char>, Vec<char>) = (pattern.chars().collect(), text.chars().collect());
    let (mut pi, mut ti) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while ti < t.len() {
        if pi < p.len() && p[pi] == '*' {
            star = Some((pi, ti));
            pi += 1;
        } else if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if let Some((sp, st)) = star {
            pi = sp + 1;
            ti = st + 1;
            star = Some((sp, st + 1));
        } else {
            return false;
        }
    }
    p[pi..].iter().all(|c| *c == '*')
}

fn block_applies(block: &Block, alias: &str) -> bool {
    let mut matched = false;
    for pattern in &block.patterns {
        if let Some(negated) = pattern.strip_prefix('!') {
            if wildcard_match(negated, alias) {
                return false;
            }
        } else if wildcard_match(pattern, alias) {
            matched = true;
        }
    }
    matched
}

/// Every host named without wildcards, with the first value that applies for each setting.
fn resolve_hosts(blocks: &[Block], default_user: &str) -> Vec<ImportHost> {
    let mut seen = HashSet::new();
    let aliases = blocks
        .iter()
        .flat_map(|b| &b.patterns)
        .filter(|p| !p.contains(['*', '?', '!']))
        .filter(|p| seen.insert((*p).clone()));

    aliases
        .map(|alias| {
            let get = |key: &str| {
                blocks
                    .iter()
                    .filter(|b| block_applies(b, alias))
                    .flat_map(|b| &b.options)
                    .find(|(k, _)| k == key)
                    .map(|(_, v)| words(v).join(" "))
            };
            let not_none = |v: &String| !v.eq_ignore_ascii_case("none");
            let username = get("user").unwrap_or_else(|| default_user.to_string());
            let host = get("hostname")
                .unwrap_or_else(|| alias.clone())
                .replace("%h", alias);
            let proxy_jump = get("proxyjump").filter(not_none);
            // Taken as written: its quotes and spaces are for the shell.
            let proxy_command = blocks
                .iter()
                .filter(|b| block_applies(b, alias))
                .flat_map(|b| &b.options)
                .find(|(k, _)| k == "proxycommand")
                .map(|(_, v)| v.clone())
                .filter(|v| proxy_jump.is_none() && not_none(v));
            // `ssh -W` in a ProxyCommand and everything else run as they are; only `%` codes that
            // would be filled in wrongly are refused.
            let unknown_code = proxy_command.as_deref().and_then(unsupported_code);
            ImportHost {
                identity_file: get("identityfile").filter(not_none).map(|f| {
                    f.replace("%d", "~")
                        .replace("%h", &host)
                        .replace("%r", &username)
                }),
                alias: alias.clone(),
                port: get("port").and_then(|p| p.parse().ok()).unwrap_or(22),
                username,
                host,
                auth_method: "private_key".into(),
                proxy_jump,
                unsupported: unknown_code.map(|c| format!("ProxyCommand uses %{c}")),
                proxy_command,
            }
        })
        .collect()
}

/// The first `%` code in a `ProxyCommand` that can't be filled in.
fn unsupported_code(command: &str) -> Option<char> {
    let mut chars = command.chars();
    while let Some(c) = chars.next() {
        if c == '%' {
            match chars.next() {
                Some('h' | 'p' | 'r' | 'n' | '%') => {}
                other => return Some(other.unwrap_or(' ')),
            }
        }
    }
    None
}

/// A profile's SSH options: `Key=value`, separated by `;` or new lines. A `ProxyCommand` takes the
/// rest of its line, since commands may contain `;` themselves.
fn profile_options(ssh_options: &str) -> Vec<(String, String)> {
    let mut options = Vec::new();
    for mut line in ssh_options.lines() {
        while !line.is_empty() {
            let end = line.find(';').unwrap_or(line.len());
            let Some((key, value)) = split_option(&line[..end]) else {
                line = line.get(end + 1..).unwrap_or("");
                continue;
            };
            if key == "proxycommand" {
                options.extend(split_option(line));
                break;
            }
            options.push((key, value));
            line = line.get(end + 1..).unwrap_or("");
        }
    }
    options
}

/// The `ProxyJump` entries of a profile's SSH options.
fn proxy_jumps(ssh_options: &str) -> Vec<String> {
    profile_options(ssh_options)
        .into_iter()
        .find(|(key, value)| key == "proxyjump" && !value.eq_ignore_ascii_case("none"))
        .map(|(_, value)| {
            value
                .split(',')
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// The profile's `ProxyCommand`, with `%h`, `%p`, `%r`, `%n` and `%%` filled in.
pub fn proxy_command(profile: &ConnectionProfile) -> AppResult<Option<String>> {
    let Some((_, command)) = profile_options(&profile.ssh_options)
        .into_iter()
        .find(|(key, value)| key == "proxycommand" && !value.eq_ignore_ascii_case("none"))
    else {
        return Ok(None);
    };
    let mut out = String::new();
    let mut chars = command.chars();
    while let Some(c) = chars.next() {
        if c != '%' {
            out.push(c);
            continue;
        }
        let port = profile.port.to_string();
        let value = match chars.next() {
            Some('h') => &profile.host,
            Some('p') => &port,
            Some('r') => &profile.username,
            Some('n') => &profile.name,
            Some('%') => {
                out.push('%');
                continue;
            }
            other => {
                return Err(AppError::Validation(format!(
                    "ProxyCommand uses '%{}', which Hatch doesn't support",
                    other.map(String::from).unwrap_or_default()
                )))
            }
        };
        // The result goes to a shell, so a name must not be able to add commands of its own.
        let safe = |c: char| c.is_alphanumeric() || "._:@-".contains(c);
        if value.starts_with('-') || !value.chars().all(safe) {
            return Err(AppError::Validation(format!(
                "'{value}' can't be used in a ProxyCommand"
            )));
        }
        out.push_str(value);
    }
    Ok(Some(out))
}

/// The servers to go through to reach `profile`, first hop first. A jump host may be a saved
/// session with jump hosts of its own; those come before it.
pub fn jump_chain(
    profile: &ConnectionProfile,
    saved: &[ConnectionProfile],
) -> AppResult<Vec<ConnectionProfile>> {
    let mut chain = Vec::new();
    let mut visiting = vec![profile.id.clone()];
    add_jumps(profile, profile, saved, &mut chain, &mut visiting)?;
    Ok(chain)
}

fn add_jumps(
    of: &ConnectionProfile,
    target: &ConnectionProfile,
    saved: &[ConnectionProfile],
    chain: &mut Vec<ConnectionProfile>,
    visiting: &mut Vec<String>,
) -> AppResult<()> {
    for (i, spec) in proxy_jumps(&of.ssh_options).iter().enumerate() {
        let named = saved.iter().find(|c| c.name.eq_ignore_ascii_case(spec));
        let hop = match named {
            Some(found) => found.clone(),
            None => parse_hop(spec, target)?,
        };
        if visiting.contains(&hop.id) && !hop.id.is_empty() {
            return Err(AppError::Validation(format!(
                "Jump hosts of '{}' go round in a circle at '{}'",
                target.name, hop.name
            )));
        }
        // Later hops are reached through the earlier ones, so only the first uses its own.
        if i == 0 {
            visiting.push(hop.id.clone());
            add_jumps(&hop, target, saved, chain, visiting)?;
            visiting.pop();
        }
        chain.push(hop);
        if chain.len() > MAX_JUMPS {
            return Err(AppError::Validation(format!(
                "'{}' uses too many jump hosts",
                target.name
            )));
        }
    }
    Ok(())
}

/// `[user@]host[:port]`, logging in with the agent or the default keys.
fn parse_hop(spec: &str, target: &ConnectionProfile) -> AppResult<ConnectionProfile> {
    let spec = spec.strip_prefix("ssh://").unwrap_or(spec);
    let (username, address) = match spec.rsplit_once('@') {
        Some((user, address)) => (user.to_string(), address),
        None => (target.username.clone(), spec),
    };
    let invalid = || AppError::Validation(format!("Jump host '{spec}' is not valid"));
    let (host, port) = if let Some(rest) = address.strip_prefix('[') {
        let (host, tail) = rest.split_once(']').ok_or_else(invalid)?;
        let port = match tail.strip_prefix(':') {
            Some(p) => p.parse().map_err(|_| invalid())?,
            None => 22,
        };
        (host.to_string(), port)
    } else {
        match address.split_once(':') {
            Some((host, port)) if !port.contains(':') => {
                (host.to_string(), port.parse().map_err(|_| invalid())?)
            }
            _ => (address.to_string(), 22),
        }
    };
    if host.is_empty() || username.is_empty() {
        return Err(invalid());
    }
    Ok(ConnectionProfile {
        id: String::new(),
        name: spec.to_string(),
        host,
        port,
        username,
        auth_method: auth_method(None).into(),
        secret_ref: None,
        ssh_key_id: None,
        identity_file: None,
        ssh_options: String::new(),
        ..target.clone()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Vec<ImportHost> {
        let dir = std::env::temp_dir().join(format!("hatch-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("config");
        std::fs::write(&file, text).unwrap();
        let mut blocks = vec![Block {
            patterns: vec!["*".into()],
            options: Vec::new(),
        }];
        read_blocks(&file, &mut blocks, 0).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        resolve_hosts(&blocks, "me")
    }

    fn profile(id: &str, name: &str, ssh_options: &str) -> ConnectionProfile {
        ConnectionProfile {
            id: id.into(),
            name: name.into(),
            host: format!("{name}.example"),
            port: 22,
            username: "deploy".into(),
            auth_method: "agent".into(),
            secret_ref: None,
            ssh_key_id: None,
            identity_file: None,
            group_id: None,
            tags: Vec::new(),
            is_favorite: false,
            connect_timeout_secs: 15,
            keep_alive_interval_secs: 30,
            ssh_options: ssh_options.into(),
            notes: String::new(),
            last_status: "unknown".into(),
            last_connected_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn reads_hosts_with_shared_defaults() {
        let hosts = parse(
            "# servers\nHost web db\n  HostName %h.internal\n  Port=2222\n\nHost db\n  User postgres\n  Port 1\n\nHost bastion\n  IdentityFile \"~/.ssh/my key\"\n\nHost *.lab\n  User nobody\n\nHost * !bastion\n  User admin\n  ProxyJump bastion\n",
        );
        let names: Vec<_> = hosts.iter().map(|h| h.alias.as_str()).collect();
        assert_eq!(names, ["web", "db", "bastion"]);
        assert_eq!(hosts[0].host, "web.internal");
        assert_eq!(hosts[0].username, "admin");
        assert_eq!(hosts[0].proxy_jump.as_deref(), Some("bastion"));
        // The first value wins, as in ssh.
        assert_eq!(
            (hosts[1].username.as_str(), hosts[1].port),
            ("postgres", 2222)
        );
        assert_eq!(hosts[2].username, "me");
        assert_eq!(hosts[2].proxy_jump, None);
        assert_eq!(hosts[2].identity_file.as_deref(), Some("~/.ssh/my key"));
    }

    #[test]
    fn skips_match_blocks_and_reads_proxy_commands() {
        let hosts = parse("Host a\n ProxyCommand nc -X 5 -x \"p q:1\" %h %p\nMatch user root\n Port 99\nHost b\nHost c\n ProxyCommand x %C\n");
        assert_eq!(hosts.len(), 3);
        assert_eq!(hosts[0].unsupported, None);
        assert_eq!(
            hosts[0].proxy_command.as_deref(),
            Some("nc -X 5 -x \"p q:1\" %h %p")
        );
        assert!(hosts[2].unsupported.is_some());
        assert_eq!(hosts[1].port, 22);
        assert_eq!(hosts[1].unsupported, None);
    }

    #[test]
    fn fills_in_proxy_commands() {
        let with = |o: &str| proxy_command(&profile("1", "web", o));
        assert_eq!(with("ServerAliveInterval=5").unwrap(), None);
        assert_eq!(with("ProxyCommand=none").unwrap(), None);
        assert_eq!(
            with("Compression=yes; ProxyCommand=a %r@%h:%p; b 100%%")
                .unwrap()
                .as_deref(),
            Some("a deploy@web.example:22; b 100%")
        );
        assert!(with("ProxyCommand=a %C").is_err());
        let mut evil = profile("1", "web", "ProxyCommand=nc %h %p");
        evil.host = "$(reboot)".into();
        assert!(proxy_command(&evil).is_err());
        evil.host = "-oProxyCommand=x".into();
        assert!(proxy_command(&evil).is_err());
    }

    #[test]
    fn matches_wildcards() {
        assert!(wildcard_match("*.lab", "a.lab"));
        assert!(wildcard_match("web-??", "web-01"));
        assert!(wildcard_match("*", ""));
        assert!(!wildcard_match("*.lab", "a.labs"));
        assert!(!wildcard_match("web-?", "web-01"));
    }

    #[test]
    fn follows_saved_jump_hosts_in_order() {
        let saved = [
            profile("1", "edge", ""),
            profile("2", "bastion", "ProxyJump=edge"),
        ];
        let target = profile(
            "3",
            "db",
            "ServerAliveCountMax=3; ProxyJump=bastion,root@10.0.0.9:2200",
        );
        let chain = jump_chain(&target, &saved).unwrap();
        let names: Vec<_> = chain.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["edge", "bastion", "root@10.0.0.9:2200"]);
        assert_eq!((chain[2].username.as_str(), chain[2].port), ("root", 2200));
        assert_eq!(chain[2].host, "10.0.0.9");
        assert!(jump_chain(&saved[0], &saved).unwrap().is_empty());
    }

    #[test]
    fn rejects_circular_and_invalid_jumps() {
        let saved = [
            profile("1", "a", "ProxyJump=b"),
            profile("2", "b", "ProxyJump=a"),
        ];
        assert!(jump_chain(&saved[0], &saved).is_err());
        assert!(jump_chain(&profile("3", "c", "ProxyJump=host:abc"), &saved).is_err());
    }
}
