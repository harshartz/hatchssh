use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use keyring::Entry;
use rand::RngCore;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const KEYRING_SERVICE: &str = "io.nexssh.desktop";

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
    cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| AppError::Crypto("Decryption failed: invalid password or corrupted data".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_envelope_round_trip_and_tamper_rejection() {
        let payload = br#"{"profiles":[{"name":"prod-1","host":"10.0.0.1"}]}"#;
        let env = encrypt_bytes(payload, "correct-horse-battery-staple").unwrap();
        let recovered = decrypt_bytes(&env, "correct-horse-battery-staple").unwrap();
        assert_eq!(recovered, payload);

        let wrong_pw = decrypt_bytes(&env, "wrong-password");
        assert!(wrong_pw.is_err());
    }
}
