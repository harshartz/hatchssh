# Contributing to NEXSSH

Thank you for contributing to NEXSSH!

## Development Workflow
1. Fork the repository and create a branch from `main`.
2. Ensure Ubuntu Tauri prerequisites, Rust (`stable`), and Node.js LTS are installed.
3. Run quality checks before opening a PR:
   ```bash
   npm run typecheck
   npm test
   npm run build
   cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test
   ```
4. Never commit `.env` files, SSH keys, keyrings, SQLite databases, or plaintext credentials.
5. Do not bypass SSH host-key verification or downgrade cryptographic defaults.
