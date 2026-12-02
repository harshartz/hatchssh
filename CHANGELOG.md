# Changelog

All notable changes to NEXSSH will be documented in this file.

## [0.1.0] - Unreleased (Phase 1 Scaffold)
### Added
- Original NEXSSH branding, geometric SVG logo, banner, splash, and desktop icon assets
- Architecture specification (`docs/ARCHITECTURE.md`) and persistent progress tracker (`PROGRESS.md`)
- Tauri 2 + Rust + React + TypeScript + Tailwind CSS + xterm.js workspace scaffold
- 12-table SQLite schema (`001_initial.sql`) with strict secret-reference separation
- Linux Secret Service (`keyring`) and AES-256-GCM / Argon2id cryptographic helpers
- GitHub Actions CI and release packaging workflows for Ubuntu `.deb` and `.AppImage`
