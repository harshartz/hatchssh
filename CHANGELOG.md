# Changelog

All notable changes to Hatch (formerly NEXSSH) will be documented in this file.

## [0.3.0] - 2026-12-11
### Added
- Launch splash: dots link up into the Hatch logo, then fade into the app.
- Monitor every server at once in a split view; monitor history is kept across tab switches and the current tab is marked.
- Motion throughout: 3D home background, view transitions, animated logo, theme cross-fade, and feedback, connect and live-data animations.
- `install.sh --force` reinstalls a deb of the same version.

### Changed
- The window opens maximized, with no white flash at launch.
- Clicking the active split layout again returns to a single pane.
- Switching between open tabs no longer animates; connect and broadcast glows are subtler.

### Fixed
- Terminal font and cursor styles no longer break in the installed app (index.html has no inline tags for Tauri's CSP to block).

## [0.2.1] - 2026-12-10
### Changed
- The Hatch logo no longer has a square background: app icons, in-app logo, banner and splash show just the outlined hatch on a transparent background.

## [0.2.0] - 2026-12-10
### Added
- Session groups in the sidebar
- Search saved sessions and connect (Ctrl+F in full screen)
- Drag tabs to reorder them, or onto a pane to move or swap them
- Broadcast keystrokes to every visible pane (Ctrl+Shift+B)

### Changed
- Renamed NEXSSH to **Hatch**, with a new logo (a hatch with its lid open and a terminal prompt inside).
- The command is now `hatchssh` (was `nexssh`); the app installs as `Hatch.app` and in `%LOCALAPPDATA%\Hatch`, and release files are named `hatch-*`. Linux packages are named `hatchssh` (set in `src-tauri/tauri.linux.conf.json`) so they never collide with the Python `hatch` package in Fedora and Debian.
- Installers replace an existing NEXSSH install: run `nexssh update` once. Saved sessions, keys and passwords are kept, because the app identifier, data directory and keyring service are unchanged.

## [0.1.0] - Unreleased (Phase 1 Scaffold)
### Added
- Original NEXSSH branding, geometric SVG logo, banner, splash, and desktop icon assets
- Architecture specification (`docs/ARCHITECTURE.md`)
- Tauri 2 + Rust + React + TypeScript + Tailwind CSS + xterm.js workspace scaffold
- 12-table SQLite schema (`001_initial.sql`) with strict secret-reference separation
- Linux Secret Service (`keyring`) and AES-256-GCM / Argon2id cryptographic helpers
- GitHub Actions CI and release packaging workflows for Ubuntu `.deb` and `.AppImage`
