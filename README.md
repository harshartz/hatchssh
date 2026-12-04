<p align="center">
  <img src="assets/branding/nexssh-banner.svg" alt="NEXSSH — One Gateway. All Your Servers." width="100%" />
</p>

# NEXSSH

**One Gateway. All Your Servers.**

NEXSSH is a modern, secure, lightweight Linux desktop SSH client and remote server management platform built with **Tauri 2**, **Rust**, **React**, **TypeScript**, **xterm.js**, and **SQLite**.

> **Project Status:** Active development — Phase 1 scaffolded. See [PROGRESS.md](./PROGRESS.md) and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for current implementation status and build instructions.

---

## Core Capabilities (Target Feature Set)

- **SSH Connection Manager:** Profiles, nested server groups, tags, favorites, import/export, quick connect, and independent multi-session state.
- **Security-First Credential Storage:** Linux Secret Service (`org.freedesktop.secrets`) integration, AES-256-GCM + Argon2id encrypted vault/backups, strict SSH host-key verification prompts, and zero plaintext secrets in SQLite.
- **Integrated `xterm.js` Terminal:** Multiple tabs, horizontal/vertical split panes, custom themes & fonts, search, scrollback, PTY resize, and configurable keyboard shortcuts.
- **Dual-Pane SFTP File Manager:** Side-by-side local and remote browsing, transfer queue, progress, upload/download, and file management.
- **SSH Key & Tunnel Management:** Ed25519/RSA key lifecycle and Local/Remote/Dynamic SOCKS5 port forwarding.
- **Server Monitoring & Command Library:** Agentless read-only system metrics, reusable commands, and explicit-confirmation multi-server execution.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Desktop Runtime | Tauri 2 (WebKitGTK) |
| Backend | Rust, Tokio, `russh`, `russh-sftp`, `rusqlite` |
| Security | Linux Secret Service (`keyring`), `argon2`, `aes-gcm` |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Lucide Icons, `xterm.js` |
| Packaging | Ubuntu `.deb` and `.AppImage` via Tauri Bundler & GitHub Actions |

---

## Architecture Overview

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the complete system diagram, 12-table SQLite schema, IPC design, and security model.

---

## Installation

Replace `OWNER/REPO` with this repository's path on GitHub.

**Linux and macOS**

```bash
curl -fsSL https://github.com/OWNER/REPO/releases/latest/download/install.sh | bash
```

**Windows (PowerShell)**

```powershell
irm https://github.com/OWNER/REPO/releases/latest/download/install.ps1 | iex
```

| System | What gets installed |
| --- | --- |
| Debian / Ubuntu / Mint | `.deb` via `apt` (x86_64, arm64) |
| Fedora / RHEL / openSUSE | `.rpm` via `dnf` / `yum` / `zypper` |
| Other Linux (Arch, etc.) | AppImage in `~/.local/bin` (no root needed) |
| macOS 11+ (Intel & Apple Silicon) | `NEXSSH.app` in `/Applications`, `nexssh` linked on PATH |
| Windows 10/11 | Per-user installer in `%LOCALAPPDATA%\NEXSSH`, added to PATH |

Installer options (Linux/macOS), passed after `bash -s --`:

```bash
curl -fsSL .../install.sh | bash -s -- --version v0.2.0   # a specific release
curl -fsSL .../install.sh | bash -s -- --method appimage  # force AppImage on Linux
curl -fsSL .../install.sh | bash -s -- --uninstall        # remove NEXSSH
```

Every download is verified against the release's `SHA256SUMS.txt`.

### Version and updates

```bash
nexssh --version        # nexssh 0.2.0 (1a2b3c4 linux-x86_64)
nexssh check-update     # compare with the latest GitHub release
nexssh update           # download and install the latest release
```

## Publishing a Release (maintainers)

```bash
./scripts/release.sh 0.2.0          # bumps package.json + Cargo.toml, commits, tags v0.2.0
git push origin HEAD --follow-tags  # triggers .github/workflows/release.yml
```

The release workflow builds Linux (x86_64 + arm64: deb, rpm, AppImage), macOS (universal .app) and Windows (x64 NSIS), then publishes one GitHub Release with stable asset names, the install scripts (with the repository filled in) and `SHA256SUMS.txt`.

## Development Setup (Ubuntu Linux)

### 1. Install System Prerequisites
```bash
sudo apt update && sudo apt install -y build-essential curl wget file patchelf pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsqlite3-dev libsecret-1-dev libxdo-dev libfuse2
```

### 2. Install Frontend & Build Dependencies
```bash
npm install
./scripts/generate-icons.sh
```

### 3. Run in Development Mode
```bash
npx tauri dev
```

### 4. Build Release Packages (`.deb` and `.AppImage`)
```bash
npx tauri build
```

---

## Security Architecture

- Passwords, key passphrases, and private keys are **never** stored in plaintext inside SQLite.
- Secrets are stored in the OS keyring (`io.nexssh.desktop`) or an Argon2id + AES-256-GCM encrypted vault.
- SSH host keys are verified against `known_hosts` on every connection; unknown or changed keys require explicit user confirmation.
- See [SECURITY.md](./SECURITY.md) for vulnerability reporting guidelines.

---

## Screenshots

*Real application screenshots will be added once the live Tauri desktop UI build is verified on Ubuntu (Phase 8).*

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md).  
Licensed under the [MIT License](./LICENSE).
