use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use keyring::Entry;
use rand::RngCore;
use serde::{Deserialize, Serialize};

use crate::db::BackupData;
use crate::error::{AppError, AppResult};

const KEYRING_SERVICE: &str = "io.nexssh.desktop";
const VAULT_FILENAME: &str = "vault.enc";

/// Authenticated encrypted envelope used for backup exports and fallback vault files.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedEnvelope {
    pub version: u8,
    pub kdf: String,
    pub cipher: String,
    pub salt_b64: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

/// Encrypted `.nexsshbackup` bundle containing workspace metadata and optional secrets.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupBundle {
    pub version: u8,
    pub exported_at: String,
    pub data: BackupData,
    pub secrets: HashMap<String, String>,
    /// What the interface keeps itself: workspaces, smart settings and learned commands.
    /// Missing in backups made before it was included.
    #[serde(default)]
    pub client_state: Option<serde_json::Value>,
}

/// Status of the local Argon2id + AES-256-GCM fallback/master vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub secret_count: usize,
}

/// In-memory unlocked vault persisted to `vault.enc` with 0600 permissions.
#[derive(Debug, Default)]
pub struct VaultState {
    vault_path: PathBuf,
    master_password: Option<String>,
    secrets: HashMap<String, String>,
}

impl VaultState {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            vault_path: app_data_dir.join(VAULT_FILENAME),
            master_password: None,
            secrets: HashMap::new(),
        }
    }

    pub fn is_initialized(&self) -> bool {
        self.vault_path.exists()
    }

    pub fn is_unlocked(&self) -> bool {
        self.master_password.is_some()
    }

    pub fn status(&self) -> VaultStatus {
        VaultStatus {
            initialized: self.is_initialized(),
            unlocked: self.is_unlocked(),
            secret_count: self.secrets.len(),
        }
    }

    /// Create a new encrypted vault or unlock an existing one with the master password.
    pub fn unlock_or_init(&mut self, master_password: &str) -> AppResult<VaultStatus> {
        if master_password.is_empty() {
            return Err(AppError::Validation(
                "Master password cannot be empty".into(),
            ));
        }

        if self.vault_path.exists() {
            let raw = fs::read(&self.vault_path)?;
            let envelope: EncryptedEnvelope = serde_json::from_slice(&raw)?;
            let plaintext = decrypt_bytes(&envelope, master_password)?;
            let secrets: HashMap<String, String> = serde_json::from_slice(&plaintext)?;
            self.secrets = secrets;
            self.master_password = Some(master_password.to_string());
        } else {
            self.secrets.clear();
            self.master_password = Some(master_password.to_string());
            self.persist()?;
        }

        Ok(self.status())
    }

    /// Clear in-memory decrypted secrets and lock the vault.
    pub fn lock(&mut self) -> VaultStatus {
        self.master_password = None;
        self.secrets.clear();
        self.status()
    }

    /// Store or update a secret inside the unlocked local encrypted vault.
    pub fn store_secret(&mut self, secret_ref: &str, secret_value: &str) -> AppResult<()> {
        if !self.is_unlocked() {
            return Err(AppError::SecretStorage(
                "Encrypted local vault is locked. Unlock with your master password first.".into(),
            ));
        }
        self.secrets
            .insert(secret_ref.to_string(), secret_value.to_string());
        self.persist()
    }

    /// Retrieve a secret from the unlocked local encrypted vault.
    pub fn get_secret(&self, secret_ref: &str) -> AppResult<Option<String>> {
        if !self.is_unlocked() {
            return Ok(None);
        }
        Ok(self.secrets.get(secret_ref).cloned())
    }

    /// Delete a secret from the unlocked local encrypted vault.
    pub fn delete_secret(&mut self, secret_ref: &str) -> AppResult<()> {
        if !self.is_unlocked() {
            return Ok(());
        }
        if self.secrets.remove(secret_ref).is_some() {
            self.persist()?;
        }
        Ok(())
    }

    fn persist(&self) -> AppResult<()> {
        let password = self
            .master_password
            .as_deref()
            .ok_or_else(|| AppError::SecretStorage("Cannot persist locked vault".into()))?;
        if let Some(parent) = self.vault_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_vec(&self.secrets)?;
        let envelope = encrypt_bytes(&json, password)?;
        let encoded = serde_json::to_vec_pretty(&envelope)?;
        write_private_file(&self.vault_path, &encoded)
    }
}

/// Write a file with `0600` permissions on Unix systems so only the owner can read or write it.
pub fn write_private_file(path: &Path, bytes: &[u8]) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

/// Encrypt a `.nexsshbackup` bundle with Argon2id + AES-256-GCM.
pub fn encrypt_backup_bundle(
    data: BackupData,
    secrets: HashMap<String, String>,
    client_state: Option<serde_json::Value>,
    backup_password: &str,
) -> AppResult<Vec<u8>> {
    let bundle = BackupBundle {
        version: 1,
        exported_at: Utc::now().to_rfc3339(),
        data,
        secrets,
        client_state,
    };
    let json = serde_json::to_vec(&bundle)?;
    let envelope = encrypt_bytes(&json, backup_password)?;
    Ok(serde_json::to_vec_pretty(&envelope)?)
}

/// Decrypt and authenticate a `.nexsshbackup` file payload.
pub fn decrypt_backup_bundle(raw_bytes: &[u8], backup_password: &str) -> AppResult<BackupBundle> {
    let envelope: EncryptedEnvelope = serde_json::from_slice(raw_bytes)?;
    let plaintext = decrypt_bytes(&envelope, backup_password)?;
    Ok(serde_json::from_slice(&plaintext)?)
}

/// Store a credential secret in the Linux Secret Service / OS keyring.
pub fn store_keyring_secret(secret_ref: &str, secret_value: &str) -> AppResult<()> {
    let entry = Entry::new(KEYRING_SERVICE, secret_ref)
        .map_err(|e| AppError::SecretStorage(format!("Keyring init failed: {e}")))?;
    entry
        .set_password(secret_value)
        .map_err(|e| AppError::SecretStorage(format!("Failed to write secret to OS keyring: {e}")))
}

/// Retrieve a credential secret from the Linux Secret Service / OS keyring.
pub fn get_keyring_secret(secret_ref: &str) -> AppResult<Option<String>> {
    let entry = Entry::new(KEYRING_SERVICE, secret_ref)
        .map_err(|e| AppError::SecretStorage(format!("Keyring init failed: {e}")))?;
    match entry.get_password() {
        Ok(val) => Ok(Some(val)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::SecretStorage(format!(
            "Failed to read secret from OS keyring: {e}"
        ))),
    }
}

/// Delete a credential secret from the OS keyring.
pub fn delete_keyring_secret(secret_ref: &str) -> AppResult<()> {
    let entry = Entry::new(KEYRING_SERVICE, secret_ref)
        .map_err(|e| AppError::SecretStorage(format!("Keyring init failed: {e}")))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::SecretStorage(format!(
            "Failed to delete secret from OS keyring: {e}"
        ))),
    }
}

fn derive_key(password: &str, salt: &[u8]) -> AppResult<[u8; 32]> {
    let mut key = [0u8; 32];
    Argon2::default()
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| AppError::Crypto(format!("Key derivation failed: {e}")))?;
    Ok(key)
}

/// A random AES-256 key, as text for the keyring.
pub fn new_key() -> String {
    let mut key = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut key);
    B64.encode(key)
}

fn key_cipher(key_b64: &str) -> AppResult<Aes256Gcm> {
    let key = B64
        .decode(key_b64)
        .map_err(|_| AppError::Crypto("Invalid key encoding".into()))?;
    Aes256Gcm::new_from_slice(&key)
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {e}")))
}

/// Encrypt with a key from `new_key`. The nonce comes first in the result.
pub fn seal(plaintext: &[u8], key_b64: &str) -> AppResult<Vec<u8>> {
    let mut out = vec![0u8; 12];
    rand::thread_rng().fill_bytes(&mut out);
    let ciphertext = key_cipher(key_b64)?
        .encrypt(Nonce::from_slice(&out), plaintext)
        .map_err(|_| AppError::Crypto("Encryption failed".into()))?;
    out.extend(ciphertext);
    Ok(out)
}

pub fn unseal(sealed: &[u8], key_b64: &str) -> AppResult<Vec<u8>> {
    if sealed.len() < 12 {
        return Err(AppError::Crypto("Encrypted data is incomplete".into()));
    }
    let (nonce, ciphertext) = sealed.split_at(12);
    key_cipher(key_b64)?
        .decrypt(Nonce::from_slice(nonce), ciphertext)
        .map_err(|_| AppError::Crypto("Decryption failed".into()))
}

/// Encrypt bytes with Argon2id + AES-256-GCM authenticated encryption.
pub fn encrypt_bytes(plaintext: &[u8], password: &str) -> AppResult<EncryptedEnvelope> {
    if password.is_empty() {
        return Err(AppError::Validation(
            "Encryption password cannot be empty".into(),
        ));
    }
    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_bytes);

    let key = derive_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {e}")))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|_| AppError::Crypto("Encryption failed".into()))?;

    Ok(EncryptedEnvelope {
        version: 1,
        kdf: "argon2id".into(),
        cipher: "aes-256-gcm".into(),
        salt_b64: B64.encode(salt),
        nonce_b64: B64.encode(nonce_bytes),
        ciphertext_b64: B64.encode(ciphertext),
    })
}

/// Decrypt and authenticate an Argon2id + AES-256-GCM envelope.
pub fn decrypt_bytes(envelope: &EncryptedEnvelope, password: &str) -> AppResult<Vec<u8>> {
    let salt = B64
        .decode(&envelope.salt_b64)
        .map_err(|_| AppError::Crypto("Invalid salt encoding".into()))?;
    let nonce_bytes = B64
        .decode(&envelope.nonce_b64)
        .map_err(|_| AppError::Crypto("Invalid nonce encoding".into()))?;
    let ciphertext = B64
        .decode(&envelope.ciphertext_b64)
        .map_err(|_| AppError::Crypto("Invalid ciphertext encoding".into()))?;

    if nonce_bytes.len() != 12 {
        return Err(AppError::Crypto("Invalid AES-GCM nonce length".into()));
    }

    let key = derive_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {e}")))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    cipher.decrypt(nonce, ciphertext.as_ref()).map_err(|_| {
        AppError::Crypto("Decryption failed: invalid password or corrupted data".into())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use uuid::Uuid;

    #[test]
    fn encrypted_envelope_round_trip_and_tamper_rejection() {
        let payload = br#"{"profiles":[{"name":"prod-1","host":"10.0.0.1"}]}"#;
        let env = encrypt_bytes(payload, "correct-horse-battery-staple").unwrap();
        let recovered = decrypt_bytes(&env, "correct-horse-battery-staple").unwrap();
        assert_eq!(recovered, payload);

        let wrong_pw = decrypt_bytes(&env, "wrong-password");
        assert!(wrong_pw.is_err());
    }

    #[test]
    fn vault_lifecycle_and_backup_round_trip() {
        let tmp_dir = std::env::temp_dir().join(format!("nexssh-vault-test-{}", Uuid::new_v4()));
        let mut vault = VaultState::new(&tmp_dir);
        assert!(!vault.is_initialized());
        assert!(!vault.is_unlocked());

        let status = vault.unlock_or_init("master-pass-123").unwrap();
        assert!(status.initialized);
        assert!(status.unlocked);

        vault.store_secret("ref-1", "s3cr3t-pw").unwrap();
        assert_eq!(
            vault.get_secret("ref-1").unwrap().as_deref(),
            Some("s3cr3t-pw")
        );

        let locked = vault.lock();
        assert!(!locked.unlocked);
        assert_eq!(vault.get_secret("ref-1").unwrap(), None);

        assert!(vault.unlock_or_init("wrong-master-pass").is_err());
        let re_unlocked = vault.unlock_or_init("master-pass-123").unwrap();
        assert!(re_unlocked.unlocked);
        assert_eq!(
            vault.get_secret("ref-1").unwrap().as_deref(),
            Some("s3cr3t-pw")
        );

        let db = Database::open_in_memory().unwrap();
        let data = db.export_backup_data().unwrap();
        let mut secrets = HashMap::new();
        secrets.insert("ref-1".into(), "s3cr3t-pw".into());

        let bundle_bytes = encrypt_backup_bundle(
            data,
            secrets,
            Some(serde_json::json!({"workspaces": []})),
            "backup-pw-456",
        )
        .unwrap();
        assert!(decrypt_backup_bundle(&bundle_bytes, "wrong-pw").is_err());
        let restored = decrypt_backup_bundle(&bundle_bytes, "backup-pw-456").unwrap();
        assert_eq!(
            restored.secrets.get("ref-1").map(String::as_str),
            Some("s3cr3t-pw")
        );

        assert!(restored.client_state.is_some());

        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn learned_commands_are_encrypted_with_their_own_key() {
        let key = new_key();
        let sealed = seal(b"docker ps", &key).unwrap();
        assert!(!sealed.windows(6).any(|w| w == b"docker"));
        assert_eq!(unseal(&sealed, &key).unwrap(), b"docker ps");
        assert!(unseal(&sealed, &new_key()).is_err());
        assert!(unseal(b"short", &key).is_err());
    }
}
