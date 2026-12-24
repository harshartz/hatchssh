//! Creates SSH keys and adds public keys to servers (like `ssh-copy-id`).

use russh::client;
use russh::keys::ssh_key::{private::RsaKeypair, LineEnding};
use russh::keys::{Algorithm, HashAlg, PrivateKey, PublicKey};

use crate::error::{AppError, AppResult};
use crate::monitor::run_script;
use crate::ssh_engine::NexsshClientHandler;

const RSA_BITS: usize = 4096;

pub struct GeneratedKey {
    /// OpenSSH format, encrypted if a passphrase was given.
    pub private_pem: String,
    pub public_key: String,
    pub fingerprint: String,
}

/// Create a key pair. RSA takes a moment, so call this off the async threads.
pub fn generate(
    algorithm: &str,
    comment: &str,
    passphrase: Option<&str>,
) -> AppResult<GeneratedKey> {
    let failed = |e: russh::keys::ssh_key::Error| AppError::Crypto(format!("Key creation: {e}"));
    let mut rng = rand_010::rng();
    let mut key = match algorithm {
        "ed25519" => PrivateKey::random(&mut rng, Algorithm::Ed25519).map_err(failed)?,
        "rsa" => PrivateKey::from(RsaKeypair::random(&mut rng, RSA_BITS).map_err(failed)?),
        other => {
            return Err(AppError::Validation(format!(
                "Unsupported SSH key algorithm: {other}"
            )))
        }
    };
    key.set_comment(clean_comment(comment));
    let public_key = key.public_key().to_openssh().map_err(failed)?;
    let fingerprint = key.public_key().fingerprint(HashAlg::Sha256).to_string();
    if let Some(passphrase) = passphrase.filter(|p| !p.is_empty()) {
        key = key.encrypt(&mut rng, passphrase).map_err(failed)?;
    }
    Ok(GeneratedKey {
        private_pem: key.to_openssh(LineEnding::LF).map_err(failed)?.to_string(),
        public_key,
        fingerprint,
    })
}

/// Comments end up in a shell command and in `authorized_keys`, so only plain characters stay.
fn clean_comment(comment: &str) -> String {
    comment
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || "._@-".contains(c) {
                c
            } else {
                '-'
            }
        })
        .take(64)
        .collect()
}

/// Runs through `sh -c '…'`, so it must not contain single quotes.
fn install_script(public_key: &str) -> AppResult<String> {
    let mut key = PublicKey::from_openssh(public_key.trim())
        .map_err(|_| AppError::Validation("This key's public part can't be read.".into()))?;
    let comment = clean_comment(key.comment().as_ref());
    key.set_comment(comment);
    let line = key
        .to_openssh()
        .map_err(|e| AppError::Crypto(e.to_string()))?;
    // Compared without the comment, which may differ on the server.
    let blob = line.split(' ').take(2).collect::<Vec<_>>().join(" ");
    Ok(format!(
        r#"umask 077; cd || exit; f=.ssh/authorized_keys
mkdir -p .ssh && touch "$f" || exit
if grep -qF "{blob}" "$f"; then echo @@present; exit; fi
if [ -s "$f" ] && [ -n "$(tail -c 1 "$f")" ]; then echo >> "$f"; fi
echo "{line}" >> "$f" && echo @@added
if command -v restorecon >/dev/null 2>&1; then restorecon -F .ssh "$f" >/dev/null 2>&1; fi"#
    ))
}

/// Let `public_key` log in to the connected server. Returns false if it already could.
pub(crate) async fn install(
    handle: &client::Handle<NexsshClientHandler>,
    public_key: &str,
) -> AppResult<bool> {
    let output = run_script(handle, &install_script(public_key)?).await?;
    if output.contains("@@added") {
        Ok(true)
    } else if output.contains("@@present") {
        Ok(false)
    } else {
        Err(AppError::Ssh(
            "The server didn't let Hatch change ~/.ssh/authorized_keys.".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_keys_that_load_again() {
        let plain = generate("ed25519", "me on laptop", None).unwrap();
        assert!(plain.public_key.starts_with("ssh-ed25519 "));
        assert!(plain.public_key.ends_with(" me-on-laptop"));
        let loaded = russh::keys::decode_secret_key(&plain.private_pem, None).unwrap();
        assert_eq!(
            loaded.public_key().fingerprint(HashAlg::Sha256).to_string(),
            plain.fingerprint
        );

        let locked = generate("ed25519", "", Some("open sesame")).unwrap();
        assert!(russh::keys::decode_secret_key(&locked.private_pem, None).is_err());
        assert!(russh::keys::decode_secret_key(&locked.private_pem, Some("open sesame")).is_ok());
        assert!(generate("dsa", "", None).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn installs_a_key_once_and_keeps_existing_ones() {
        let home = std::env::temp_dir().join(format!("hatch-keys-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        let file = home.join(".ssh/authorized_keys");
        // No newline at the end, as some editors leave it.
        std::fs::write(&file, "ssh-ed25519 AAAAold old").unwrap();
        let key = generate("ed25519", "$(reboot) 'x\"", None).unwrap();
        let script = install_script(&key.public_key).unwrap();
        assert!(!script.contains('\''));
        let run = || {
            let out = std::process::Command::new("sh")
                .args(["-c", &script])
                .env("HOME", &home)
                .output()
                .unwrap();
            String::from_utf8(out.stdout).unwrap()
        };
        assert!(run().contains("@@added"));
        assert!(run().contains("@@present"));
        let text = std::fs::read_to_string(&file).unwrap();
        std::fs::remove_dir_all(&home).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines, ["ssh-ed25519 AAAAold old", key.public_key.as_str()]);
        assert!(install_script("not a key").is_err());
    }
}
