# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in NEXSSH (including credential leakage, host-key verification bypass, command injection, or SFTP path traversal), please **do not** open a public GitHub issue.

Report security issues privately via GitHub Security Advisories or directly to the maintainers with:
- A clear description of the vulnerability and impact
- Steps to reproduce
- Affected version/commit

## Security Commitments
- Passwords, passphrases, and private keys are never stored in plaintext in SQLite or logs.
- SSH host-key verification is enforced on all connections.
- Encrypted backups use Argon2id key derivation and AES-256-GCM authenticated encryption.
