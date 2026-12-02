use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostKeyStatus {
    Trusted,
    Unknown,
    Changed { previous_fingerprint: String },
}

/// Validate connection fields before persisting or opening a network socket.
pub fn validate_connection_input(
    name: &str,
    host: &str,
    port: u16,
    username: &str,
    auth_method: &str,
) -> AppResult<()> {
    if name.trim().is_empty() {
        return Err(AppError::Validation("Connection name cannot be empty".into()));
    }
    if host.trim().is_empty() || host.contains(char::is_whitespace) {
        return Err(AppError::Validation(
            "Host must be a valid hostname or IP without whitespace".into(),
        ));
    }
    if port == 0 {
        return Err(AppError::Validation("Port must be between 1 and 65535".into()));
    }
    if username.trim().is_empty() {
        return Err(AppError::Validation("Username cannot be empty".into()));
    }
    if !matches!(auth_method, "password" | "private_key" | "agent") {
        return Err(AppError::Validation(format!(
            "Unsupported authentication method: {auth_method}"
        )));
    }
    Ok(())
}

/// Compare an incoming server host-key fingerprint against a stored known_hosts record.
pub fn evaluate_host_key(
    stored_fingerprint: Option<&str>,
    presented_fingerprint: &str,
) -> HostKeyStatus {
    match stored_fingerprint {
        None => HostKeyStatus::Unknown,
        Some(existing) if existing == presented_fingerprint => HostKeyStatus::Trusted,
        Some(existing) => HostKeyStatus::Changed {
            previous_fingerprint: existing.to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_connection_profiles() {
        assert!(validate_connection_input("Web01", "10.0.1.5", 22, "ubuntu", "private_key").is_ok());
        assert!(validate_connection_input("", "10.0.1.5", 22, "ubuntu", "password").is_err());
        assert!(validate_connection_input("Web01", "bad host", 22, "ubuntu", "password").is_err());
        assert!(validate_connection_input("Web01", "10.0.1.5", 0, "ubuntu", "password").is_err());
        assert!(validate_connection_input("Web01", "10.0.1.5", 22, "ubuntu", "none").is_err());
    }

    #[test]
    fn evaluates_known_host_fingerprints() {
        assert_eq!(evaluate_host_key(None, "SHA256:abc"), HostKeyStatus::Unknown);
        assert_eq!(
            evaluate_host_key(Some("SHA256:abc"), "SHA256:abc"),
            HostKeyStatus::Trusted
        );
        assert_eq!(
            evaluate_host_key(Some("SHA256:abc"), "SHA256:xyz"),
            HostKeyStatus::Changed {
                previous_fingerprint: "SHA256:abc".to_string()
            }
        );
    }
}
