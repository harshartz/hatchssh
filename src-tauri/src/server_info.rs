//! Recognises what a server runs (distribution and well-known tools), so the app can
//! offer matching commands. Uses a side channel of the terminal's own SSH connection.

use russh::client;
use serde::Serialize;

use crate::error::AppResult;
use crate::monitor::{run_script, section};
use crate::ssh_engine::NexsshClientHandler;

/// Run through `sh -c '…'`, so it must not contain single quotes.
const SCRIPT: &str = r#"export LC_ALL=C PATH="$PATH:/usr/sbin:/sbin:/usr/local/bin"
echo @@id; sed -n "s/^ID=//p" /etc/os-release 2>/dev/null | tr -d "\""
echo @@name; sed -n "s/^PRETTY_NAME=//p" /etc/os-release 2>/dev/null | tr -d "\"" || true
echo @@kernel; uname -s
echo @@tools; for t in docker nginx apache2 httpd psql mysql redis-cli mongosh kubectl systemctl apt dnf yum apk pacman git pm2 ufw; do command -v $t >/dev/null 2>&1 && echo $t; done
echo @@end"#;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    /// `ID` from os-release, e.g. "ubuntu"; empty when unknown.
    pub os_id: String,
    /// e.g. "Ubuntu 24.04.1 LTS", or the kernel name on systems without os-release.
    pub os_name: String,
    pub tools: Vec<String>,
}

pub(crate) async fn detect(handle: &client::Handle<NexsshClientHandler>) -> AppResult<ServerInfo> {
    Ok(parse(&run_script(handle, SCRIPT).await?))
}

fn parse(output: &str) -> ServerInfo {
    let first = |name: &str| {
        section(output, name)
            .first()
            .map(|l| l.trim().to_string())
            .unwrap_or_default()
    };
    let name = first("name");
    ServerInfo {
        os_id: first("id"),
        os_name: if name.is_empty() {
            first("kernel")
        } else {
            name
        },
        tools: section(output, "tools")
            .iter()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_os_and_tools() {
        let info = parse("@@id\nubuntu\n@@name\nUbuntu 24.04.1 LTS\n@@kernel\nLinux\n@@tools\ndocker\nsystemctl\n@@end\n");
        assert_eq!(info.os_id, "ubuntu");
        assert_eq!(info.os_name, "Ubuntu 24.04.1 LTS");
        assert_eq!(info.tools, ["docker", "systemctl"]);
    }

    #[test]
    fn falls_back_to_the_kernel_name() {
        let info = parse("@@id\n@@name\n@@kernel\nFreeBSD\n@@tools\n@@end\n");
        assert_eq!(info.os_name, "FreeBSD");
        assert!(info.tools.is_empty());
    }

    #[test]
    fn script_is_safe_to_single_quote() {
        assert!(!SCRIPT.contains('\''));
    }
}
