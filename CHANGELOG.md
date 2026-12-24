# Changelog

All notable changes to Hatch (formerly NEXSSH) will be documented in this file.

## [Unreleased]

## [0.4.0] - 2026-12-24
### Added
- Round button on the edge of the sidebar (and Ctrl+Shift+S) to close and open the sidebar; the choice is remembered.
- Automatic reconnect: a dropped session comes back in the same tab, with its scrollback and folder.
- Confirmation before dangerous commands (`rm -rf`, `reboot`, `DROP TABLE`…), stricter on servers tagged `production`, `prod` or `live`.
- Alerts for high CPU, memory and disk use, and for disks that are about to fill up.
- Notification when a command over 15 seconds finishes while you are elsewhere.
- Inline command suggestions from what you've run on each server.
- Command palette (Ctrl+K, or Ctrl+Shift+K in a terminal) for servers, commands, snippets and actions.
- Import servers from `~/.ssh/config`, and connect through jump hosts (`ProxyJump=name` in a session's SSH options).
- Servers are recognised (system, Docker, Nginx, databases) and matching commands offered.
- Workspaces: save open servers with their pane layout and reopen them together.
- Clickable IP addresses, paths and errors in terminal output.
- Settings > Smart features, with switches for these.
- Working port forwarding: start and stop local, remote and SOCKS5 tunnels. They reconnect after a drop and can start with a session.
- Create SSH keys in the app and add them to a server, optionally switching the session to the key.
- `ProxyCommand` in a session's SSH options and when importing `~/.ssh/config`.
- Backups include workspaces, smart settings and learned commands.

### Changed
- New, shorter startup animation: the hatch lands, its lid swings open and the prompt pops up.
- Settings show one topic at a time, picked from the menu on the left.
- Softer colours in both themes and in the terminal, and status lights that only pulse when something needs attention.
- The server monitor plots CPU and memory history on one graph.
- Learned commands are stored encrypted, and forgotten after 90 days without use.
- New sessions take keyboard focus as soon as they open.

### Fixed
- A session's keep-alive can be set to 0 (off); it used to go back to 30.
- Switching the theme fades the terminal's text together with the background; the text used to change first.
- Home and the other screens open centred when the server monitor is showing; they used to start to the left and jump.
- A tab no longer stays green when the network drops: within about 15 seconds it turns amber and says "not responding", and goes green again if the connection returns.
- Text copied from the terminal now pastes into browsers and other Wayland apps on Linux.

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
