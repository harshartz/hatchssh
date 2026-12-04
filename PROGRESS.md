# NEXSSH Implementation & Progress Tracker

> **Purpose of this file:** Persistent, session-independent record of what NEXSSH is, how it is structured, what has already been scaffolded/implemented, what has been verified vs. not yet compiled, and the exact next steps to resume development in any future session.

- **Project Path:** `/home/vcl-harsh/nexssh`
- **Target OS:** Ubuntu Linux (`.deb` and `.AppImage`)
- **Last Updated:** 2026-12-04

---

## 1. What We Are Building

**NEXSSH** (*One Gateway. All Your Servers.*) is a native Linux desktop SSH client and remote server management platform built with:
- **Desktop Shell:** Tauri 2
- **Frontend:** React + TypeScript + Vite + Tailwind CSS + Lucide icons + `xterm.js`
- **Backend:** Rust (`tokio`, `russh` / `russh-sftp`, `rusqlite`, `keyring`, `argon2`, `aes-gcm`)
- **Database:** SQLite (local metadata & history; zero plaintext secrets)
- **Visual Identity:** Dark-first UI (`#0B1020` background, `#10182B` sidebar, `#151F35` cards, `#5865F2` primary, `#7C3AED` secondary, `#00C2FF` accent)

---

## 2. Environment Status & Host Prerequisites

### Observed During Scaffolding
- **Agent Execution Constraint:** `antigravity-cli` was running inside strict snap confinement (`/snap/antigravity-cli/26`, `Ubuntu Core 26` runtime) without access to host `apt`, `gcc`, `rustc`, `node`, or `webkit2gtk-4.1`. Therefore, **none of the Rust or TypeScript code in `/home/vcl-harsh/nexssh` has been compiled or executed yet.**
- **Host Terminal Observations:**
  - `rustup` (`rustc 1.100.1`, `cargo 1.100.1`) and `nvm` (`node v26.14.0`, `npm v11.21.3`) were installed under `/root/.cargo` and `/root/.nvm`. *(If developing as user `vcl-harsh`, either install `rustup`/`nvm` under `vcl-harsh` too or ensure permissions/PATH include them.)*
  - The previous multi-line `apt install` command failed to parse because line breaks stripped `\` continuations. Run this **single-line** command on the Ubuntu host before building:

```bash
sudo apt update && sudo apt install -y build-essential curl wget file patchelf pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsqlite3-dev libsecret-1-dev libxdo-dev libfuse2
```

*(Note: You also had a warning about missing GPG key for `https://apt.releases.hashicorp.com noble` during `apt update`, which does not block installing Ubuntu's `noble` packages above.)*

---

## 3. Phase-by-Phase Progress Checklist

### Phase 1: Project Initialization & Architecture
- [x] Architecture specification created ([docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md))
- [x] Original NEXSSH SVG branding assets created (`assets/branding/*.svg`)
- [x] GitHub repo boilerplate, templates, and CI/CD workflows created (`.github/`, `README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`)
- [x] React + TypeScript + Vite + Tailwind CSS + xterm.js project files scaffolded (`package.json`, `src/`)
- [x] Application shell (Sidebar, Header, Dashboard, Connections UI, Terminal Workspace, Settings, History, Module views) scaffolded
- [x] Tauri 2 + Rust project scaffolded (`src-tauri/Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`)
- [x] SQLite 12-table migration (`001_initial.sql`) & `db.rs` CRUD module written
- [x] Keyring + AES-256-GCM / Argon2id secret & backup module (`secrets.rs`) written
- [x] Verified on host (2026-12-04): `npm run typecheck`, `npm run build`, `vitest` (5/5), `cargo check`, `cargo test` (11/11), `cargo clippy --all-targets` (0 warnings), and `npx tauri dev` launches and stays up

### Phase 2: Real SSH Core (`russh`)
- [x] `known_hosts` DB table + full CRUD (`list_known_hosts`, `get_known_host`, `upsert_known_host`, `delete_known_host`), host-key prompt types, and `HostKeyModal.tsx` UI
- [x] `ssh_engine.rs` `SessionManager` with active session registry, tunnel state tracking, and `tokio::sync::oneshot` host-key verification prompt resolution wired to `resolve_host_key_prompt`
- [x] `commands.rs` IPC interface & `ssh_config.rs` connection/tunnel/group validation + unit tests
- [x] Wired real `russh` (`0.65`, `ring` + `rsa` + `flate2`) async TCP connect, password + keyboard-interactive + private-key + SSH agent auth, `check_server_key` callback -> `SessionManager` host-key modal event, PTY allocation, and bidirectional terminal streaming in `src-tauri/src/ssh_engine.rs` & `commands.rs`
- [ ] **Pending:** Compile & test live `russh` transport on host (`cargo check`, `cargo test`, `npx tauri dev`) and run integration tests against a local OpenSSH test server

### Phase 3: Terminal Experience
- [x] `TerminalWorkspace.tsx` using `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-web-links` with multi-tab, horizontal/vertical split panes, themes, initial PTY resize sync, and keyboard shortcuts (`Ctrl+Shift+T`, `Ctrl+Shift+W`, `Ctrl+Tab`, `Ctrl+Shift+Tab`)
- [x] Frontend `ssh://output/<sessionId>` and `ssh://status/<sessionId>` event listeners wired without recreating XTerm instances on status updates
- [x] Live `russh` PTY stream producer & early-output attach buffer attached in `ssh_engine.rs` (awaiting host verification)

### UI Redesign (2026-12-04)
- [x] Light mode fixed: palette moved to CSS variables (`src/index.css`, `.light` / `.dark` on `<html>`), persisted to settings + localStorage; xterm swaps to a light theme in place
- [x] Minimal layout: session sidebar with search + favorites (`Sidebar.tsx`), tab header with theme/fullscreen/split (`Header.tsx`), home screen with inline Quick Connect (`HomeView.tsx`)
- [x] Quick Connect (`QuickConnectForm.tsx`, accepts `user@host:port`) backed by new `open_quick_session` IPC command (no profile saved; credentials in memory only); "Save this session" toggle = Save & Connect via keyring
- [x] Full screen: F11 / header button → Tauri `setFullscreen` + hidden sidebar (`core:window:allow-set-fullscreen` capability)
- [x] Terminal panes stay mounted across tab/view switches (scrollback no longer lost)
- [x] Split panes (up to 4, MobaXterm-style): layouts 1 / 2 side-by-side / 2 stacked / 3 / 2x2 via header picker; each pane is an independent SSH session; empty panes offer Quick Connect, hidden open sessions, or saved sessions; model + tests in `src/lib/paneLayout.ts`
- [x] Duplicate session: tab hover button, pane header button, or Ctrl+Shift+D (opens a new independent connection with the same settings; quick-connect tabs reuse in-memory credentials)
- [x] Shortcuts: Ctrl+Alt+Arrow moves pane focus, Ctrl+Tab cycles sessions into the focused pane, Ctrl+Shift+W closes
- [ ] `DashboardView.tsx` and `ConnectionsView.tsx` are no longer routed (group management UI lives only in the connection modal now); delete or re-home them

### Phase 4: SFTP File Manager
- [x] Dual-panel SFTP UI layout (`SftpView.tsx`) & `transfer_history` DB CRUD
- [x] Local filesystem backend (`src-tauri/src/local_fs.rs`) + IPC commands (`get_local_home_dir`, `list_local_directory`, `create_local_directory`, `rename_local_entry`, `delete_local_entry`) wired to `SftpView.tsx` left pane
- [ ] **Pending:** Wire `russh-sftp` remote browse, upload, download, rename, delete, mkdir, permissions, and cancellable transfer queue

### Phase 5: Advanced SSH (Keys & Tunnels)
- [x] `SshKeysView.tsx` and `TunnelsView.tsx` full CRUD UI + `ssh_keys` & `tunnels` DB CRUD & keyring/vault private key storage + SHA-256 public key fingerprint calculation
- [ ] **Pending:** Implement in-app Ed25519/RSA keypair generation (`ssh-key` / `russh-keys`) and live local (`-L`), remote (`-R`), and dynamic SOCKS5 (`-D`) port forwarding listeners

### Phase 6: Server Management (Monitoring, Groups, Commands, Multi-Exec)
- [x] `groups`, `tags`, `commands`, `snippets` DB CRUD + full interactive UI views (`ConnectionsView.tsx` group filter & creation, `CommandsView.tsx` category filter & CRUD, `SnippetsView.tsx`, `HistoryView.tsx`)
- [ ] **Pending:** Implement read-only SSH system monitoring probe (`uname`, `/proc/meminfo`, `/proc/loadavg`, `df`, `ip -j`), live command execution, and confirmed multi-server concurrent runner

### Phase 7: Security & Encrypted Backup
- [x] AES-256-GCM + Argon2id encryption helpers and fallback encrypted local vault (`vault.enc`, mode `0600`) in `src-tauri/src/secrets.rs`
- [x] `.nexsshbackup` encrypted export/import IPC commands (`export_encrypted_backup`, `import_encrypted_backup`) + `SettingsView.tsx` backup & known-hosts controls + `MasterPasswordModal.tsx` lock screen
- [ ] **Pending:** Full security audit once live `russh` engine is attached

### Phase 8: Polish & Automated Testing
- [x] Expanded Vitest component tests (`src/App.test.tsx`) and Rust unit tests (`db.rs`, `secrets.rs`, `ssh_config.rs`, `local_fs.rs`, `ssh_engine.rs`)
- [x] `npm test`, `cargo test`, `clippy` clean pass on host (2026-12-04)
- [ ] **Pending:** Error-handling review, and add real UI screenshots to `README.md`

### Phase 9: Release Packaging & Distribution
- [x] (2026-12-04) Cross-platform release pipeline: `release.yml` builds linux x86_64/aarch64 (deb, rpm, AppImage on ubuntu-22.04), macOS universal `.app`, Windows x64 NSIS; publishes stable asset names (`nexssh-<os>-<arch>.<ext>`), rendered `install.sh` / `install.ps1`, `SHA256SUMS.txt`
- [x] `scripts/install.sh` (Linux/macOS: apt/dnf/yum/zypper/AppImage/.app, checksum verify, receipt, `--version`, `--force`, `--uninstall`) and `scripts/install.ps1` (Windows, per-user, PATH); AppImage path tested end-to-end locally
- [x] CLI in `src-tauri/src/cli.rs`: `nexssh --version`, `check-update`, `update` (repo baked in via `NEXSSH_REPO` at build time); version shown in Settings
- [x] `scripts/release.sh X.Y.Z` bumps package.json (source of truth; tauri.conf.json reads it) + Cargo.toml and tags; workflow rejects tag/version mismatches
- [x] keyring now enables apple-native + windows-native backends; CI adds macOS/Windows compile+test and shellcheck
- [ ] Create GitHub repo, push, tag first release; macOS code signing/notarization and Windows Authenticode are not set up (see below)
- [x] `tauri.conf.json` configured for `deb` and `appimage`, plus `.github/workflows/ci.yml` & `release.yml`
- [x] One-line `curl` installer ([scripts/install.sh](./scripts/install.sh)) and local Ubuntu build+install script ([scripts/bootstrap-ubuntu.sh](./scripts/bootstrap-ubuntu.sh)) added, with `release.yml` injecting repo & `SHA256SUMS.txt`
- [ ] **Pending:** Generate raster PNG/ICO icons (`./scripts/generate-icons.sh`), run `npx tauri build`, publish a tagged GitHub Release (`v*.*.*`), and test installing the `.deb` / `.AppImage` on Ubuntu

---

## 4. Directory & File Map

```text
/home/vcl-harsh/nexssh/
├── PROGRESS.md                          # <-- This master progress file
├── README.md                            # GitHub README (update with real screenshots in Phase 8)
├── LICENSE / CONTRIBUTING.md / SECURITY.md / CHANGELOG.md
├── package.json / vite.config.ts / tsconfig.json / tailwind.config.js
├── assets/branding/                     # Original SVG logo, icon, banner, splash
├── docs/ARCHITECTURE.md                 # Technical architecture & schema design
├── scripts/{generate-icons.sh,install.sh,bootstrap-ubuntu.sh}
├── .github/workflows/{ci,release}.yml   # Automated PR checks & DEB/AppImage release builds
├── src/                                 # React + TypeScript + xterm.js frontend
│   ├── types/nexssh.ts
│   ├── lib/tauri.ts
│   └── components/
│       ├── layout/{Sidebar,Header}.tsx
│       ├── dashboard/DashboardView.tsx
│       ├── connections/{ConnectionsView,ConnectionModal}.tsx
│       ├── terminal/TerminalWorkspace.tsx
│       ├── security/{HostKeyModal,MasterPasswordModal}.tsx
│       └── views/{SftpView,SshKeysView,TunnelsView,CommandsView,SnippetsView,HistoryView,SettingsView}.tsx
└── src-tauri/                           # Rust + Tauri 2 backend
    ├── Cargo.toml / tauri.conf.json / build.rs
    ├── capabilities/default.json
    ├── migrations/001_initial.sql
    └── src/{main,lib,error,db,secrets,ssh_config,ssh_engine,local_fs,commands}.rs
```

---

## 5. Known Environment Gotcha: VS Code Snap

If you launch from a terminal inside **VS Code installed as a snap**, the app aborts at startup with
`GLib-GIO-ERROR: Settings schema 'org.gnome.settings-daemon.plugins.xsettings' does not contain a key named 'antialiasing'`
(or `symbol lookup error ... /snap/core20/...libpthread.so.0`). The cause is the snap leaking `GTK_PATH`, `GSETTINGS_SCHEMA_DIR`, `GIO_MODULE_DIR`, `LOCPATH`, `XDG_DATA_DIRS` etc. into child processes. It is **not** a NEXSSH bug. Fix: run from a normal GNOME Terminal, or restore the originals first:

```bash
for v in $(env | grep -o '^[A-Z_]*_VSCODE_SNAP_ORIG'); do b=${v%_VSCODE_SNAP_ORIG}; o=${!v}; if [ -z "$o" ]; then unset "$b"; else export "$b=$o"; fi; done; unset GTK_MODULES
npx tauri dev
```

## 6. Immediate Next Commands (Resume Here on Host)

```bash
# 1. Install missing Ubuntu system packages (single-line, no broken line continuations)
sudo apt update && sudo apt install -y build-essential curl wget file patchelf pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsqlite3-dev libsecret-1-dev libxdo-dev libfuse2

# 2. Ensure cargo and node are on PATH (if installed under your user; or re-run rustup/nvm as vcl-harsh)
cd /home/vcl-harsh/nexssh
npm install

# 3. Generate Tauri app icons from assets/branding/nexssh-icon.svg
./scripts/generate-icons.sh

# 4. Verify frontend TypeScript + Vite build
npm run typecheck
npm run build

# 5. Verify Rust backend compiles & passes unit tests
cd src-tauri && cargo check && cargo test && cd ..

# 6. Launch NEXSSH in development mode
npx tauri dev
```
