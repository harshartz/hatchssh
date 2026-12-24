<p align="center">
  <img src="assets/branding/hatch-banner.svg" alt="Hatch — One Gateway. All Your Servers." width="100%" />
</p>

# Hatch

**One Gateway. All Your Servers.**

Hatch is a modern, minimal desktop SSH client built with **Tauri 2**, **Rust**, **React** and **xterm.js**. It runs on Linux, macOS and Windows.

> **Status:** early development (v0.x). Expect rough edges and breaking changes.

## Install

**Linux and macOS**

```bash
curl -fsSL https://github.com/harshartz/hatchssh/releases/latest/download/install.sh | bash
```

**Windows (PowerShell)**

```powershell
irm https://github.com/harshartz/hatchssh/releases/latest/download/install.ps1 | iex
```

Then check the installed version:

```bash
hatchssh --version
```

| System | What gets installed |
| --- | --- |
| Debian / Ubuntu / Mint | `.deb` via `apt` (x86_64, arm64) |
| Fedora / RHEL / openSUSE | `.rpm` via `dnf` / `yum` / `zypper` |
| Other Linux (Arch, etc.) | AppImage in `~/.local/bin` (no root needed) |
| macOS 11+ (Intel and Apple Silicon) | `Hatch.app` in `/Applications`, `hatchssh` on your PATH |
| Windows 10 / 11 | Per-user install in `%LOCALAPPDATA%\Hatch`, added to PATH |

Every download is verified against the release's `SHA256SUMS.txt`.

### Installer options (Linux / macOS)

```bash
# Install a specific version
curl -fsSL https://github.com/harshartz/hatchssh/releases/latest/download/install.sh | bash -s -- --version v0.2.0

# Force the AppImage on Linux
curl -fsSL https://github.com/harshartz/hatchssh/releases/latest/download/install.sh | bash -s -- --method appimage

# Uninstall
curl -fsSL https://github.com/harshartz/hatchssh/releases/latest/download/install.sh | bash -s -- --uninstall
```

On Windows, set `$env:HATCH_VERSION = "v0.2.0"` or `$env:HATCH_UNINSTALL = "1"` before running the PowerShell command.

### Version and updates

```bash
hatchssh --version      # print the installed version
hatchssh check-update   # check GitHub for a newer release
hatchssh update         # install the latest release
hatchssh --help         # all commands
```

You can also find the version in the app under **Settings**.

### Upgrading from NEXSSH

Hatch was called NEXSSH before v0.2.0. To upgrade, run `nexssh update` once, or run the install command above. Either one installs Hatch and removes NEXSSH. Your saved sessions, keys and passwords are kept. From then on, the command is `hatchssh`.

## Features

- **Session sidebar** with search and favorites. One click connects using saved credentials.
- **Quick Connect** with `user@host:port`, using a password, an SSH key or ssh-agent. Optionally save the session.
- **Split panes**: up to four independent SSH sessions in 1, 2, 3 or 2×2 layouts. Duplicate any session in one click.
- **Drag and drop**: drag a tab to reorder it, or drag a tab or a pane title bar onto a pane to move it there (swapping with what was there). Esc cancels.
- **Full-screen mode** (F11 or Ctrl+Shift+Enter) and **light / dark themes**.
- **Broadcast input** (Ctrl+Shift+B): with split panes, keystrokes in the focused pane go to every visible pane; leave a pane out with its Broadcast badge.
- **Live server monitor**: CPU, memory, swap, load, network throughput, disk usage and top processes for the focused session, read from `/proc` over the existing connection (Linux servers, nothing to install).
- **Secure credential storage**: passwords and keys go to the OS keyring (Secret Service, macOS Keychain, Windows Credential Manager) or an Argon2id + AES-256-GCM encrypted vault. Nothing is stored in plain text.
- **Host-key verification** against known hosts, with a clear warning when a key changes.
- Encrypted backup and restore, a command library and snippets.
- **SFTP**: browse local and remote files side by side, and upload or download files and folders.
- **Port forwarding**: local (-L), remote (-R) and SOCKS5 (-D) tunnels that reconnect on their own and can start with a session.
- **SSH keys**: create Ed25519 or RSA keys, and add them to a server in one step.
- **Automatic reconnect** into the same tab and folder when a connection drops.
- **Command guard**: asks before dangerous commands, more strictly on servers tagged `production`, `prod` or `live`.
- **Alerts** for CPU, memory and disk, and a notification when a long command finishes.
- **Command palette**, inline command suggestions, clickable output and saved **workspaces**.
- **Import from `~/.ssh/config`** with **jump hosts** and proxy commands (`ProxyJump=name` or `ProxyCommand=…` in a session's SSH options).

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+T` | Quick Connect |
| `Ctrl+Shift+D` | Duplicate the focused session |
| `Ctrl+Shift+W` | Close the focused session |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous session |
| `Ctrl+Alt+Arrow` | Move focus between panes |
| `F11` / `Ctrl+Shift+Enter` | Full screen |
| `Ctrl+K` (`Ctrl+Shift+K` in a terminal) | Command palette |
| `→` or `End` | Accept the suggested command |
| `Ctrl+Shift+S` | Open / close the sidebar |
| `Ctrl+Shift+M` | Toggle the server monitor |
| `Ctrl+Shift+B` | Type in all visible panes at once (broadcast) |
| `Ctrl+F` (full screen) | Search saved sessions and connect |

## Build from source

Prerequisites: [Rust](https://rustup.rs), Node.js 20+, and the [Tauri system dependencies](https://tauri.app/start/prerequisites/). On Ubuntu / Debian:

```bash
sudo apt install -y build-essential curl wget file patchelf pkg-config libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libsecret-1-dev libdbus-1-dev libxdo-dev
```

Then:

```bash
git clone https://github.com/harshartz/hatchssh.git
cd hatchssh
npm install
npx tauri dev      # run in development mode
npx tauri build    # build installable packages
```

Run the tests with `npm test` and `cd src-tauri && cargo test`.

## Releasing (maintainers)

```bash
./scripts/release.sh 0.2.0          # bump version, commit, tag v0.2.0
git push origin HEAD --follow-tags  # build and publish the release
```

GitHub Actions builds Linux (x86_64 and arm64: deb, rpm, AppImage), macOS (universal) and Windows (x64), then publishes a release with the install scripts and checksums.

## Security

Secrets are never written to the SQLite database. SSH host keys are checked on every connection, and unknown or changed keys need your explicit approval. To report a vulnerability, see [SECURITY.md](./SECURITY.md). Architecture details are in [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

## Contributing and license

Contributions are welcome. Please read [CONTRIBUTING.md](./CONTRIBUTING.md). Licensed under the [MIT License](./LICENSE).
