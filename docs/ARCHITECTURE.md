# NEXSSH Architecture Specification

**Tagline:** *One Gateway. All Your Servers.*  
**Stack:** Tauri 2 · Rust · React 18 · TypeScript · Vite · Tailwind CSS · xterm.js · SQLite · `russh` / `russh-sftp` · Linux Secret Service

---

## 1. System Overview

NEXSSH separates UI presentation from privileged SSH, cryptographic, and filesystem operations across Tauri 2's typed IPC boundary:

```text
+-------------------------------------------------------------------+
|                   Frontend (WebKitGTK / React / TS)               |
|  - Sidebar & Header Shell       - Dashboard & Connection Manager  |
|  - xterm.js Multi-Tab/Split UI  - SFTP Dual-Pane Browser          |
|  - Host-Key Verification Modal  - Keys / Tunnels / Commands / Log |
+---------------------------------+---------------------------------+
                                  | Tauri IPC (invoke + events)
+---------------------------------v---------------------------------+
|                        Rust Core Backend                          |
|                                                                   |
|  +-----------------+  +-----------------+  +-------------------+  |
|  |   db.rs         |  |   secrets.rs    |  |   ssh_engine.rs   |  |
|  | SQLite + Pools  |  | Linux Keyring + |  | russh async PTY,  |  |
|  | 12-Table Schema |  | AES-256-GCM /   |  | SFTP, Tunnels,    |  |
|  | (No Secrets!)   |  | Argon2id Vault  |  | HostKey Verifier  |  |
|  +-----------------+  +-----------------+  +-------------------+  |
+-------------------------------------------------------------------+
```

---

## 2. Security & Secret Storage Model

1. **Zero Plaintext Secrets in SQLite:**
   - SQLite stores only non-sensitive metadata (`name`, `host`, `port`, `username`, `auth_type`, `secret_ref`, `identity_file_path`, `group_id`, `tags`).
   - `secret_ref` is an opaque UUID pointing to an entry in the **Linux Secret Service** (`org.freedesktop.secrets`, via the Rust `keyring` crate) under service `io.nexssh.desktop`.
2. **Fallback & Master Password Encrypted Vault:**
   - When Secret Service (e.g., `gnome-keyring` / `kwallet`) is unavailable, secrets can be stored in an encrypted local vault file (`~/.local/share/io.nexssh.desktop/vault.enc`) encrypted with **AES-256-GCM** using a key derived via **Argon2id** from the user's master password, with file permissions restricted to `0600`.
3. **Encrypted Backups:**
   - Exported `.nexsshbackup` bundles require a user-supplied backup password, derive an encryption key with Argon2id + random salt, and authenticate/encrypt the payload using AES-256-GCM.
4. **Strict Host-Key Verification:**
   - Unknown host keys pause connection establishment and emit a `host-key-verify` event with `(host, port, algorithm, sha256_fingerprint)` for explicit user approval before continuing.
   - Changed host keys for an existing `(host, port)` in `known_hosts` trigger a high-severity MITM warning modal and block connection unless explicitly acknowledged and replaced by the user.
5. **Safe Logging & Errors:**
   - `AppError` maps internal failures to sanitized messages. Passwords, passphrases, and private keys are never logged or returned across IPC.

---

## 3. SQLite Schema Summary (`src-tauri/migrations/001_initial.sql`)

| Table | Purpose |
| --- | --- |
| `groups` | Nested server folders (`parent_id`), colors, and icons |
| `connections` | SSH host profiles (`secret_ref`, `ssh_key_id`, timeout, keep-alive, terminal overrides) |
| `tags` / `connection_tags` | Many-to-many tagging for connections |
| `ssh_keys` | Managed key metadata (`algorithm`, `fingerprint`, `public_key`, `private_key_ref`) |
| `known_hosts` | Trusted `(host, port, key_type, fingerprint, public_key_b64)` records |
| `sessions` | Connection history (`started_at`, `ended_at`, `duration_secs`, `status`) |
| `tunnels` | Local (`L`), Remote (`R`), and Dynamic SOCKS (`D`) forwarding profiles |
| `commands` / `snippets` | Reusable categorized commands (`is_mutating` safety flag) & snippets |
| `transfer_history` | SFTP upload/download audit records |
| `settings` | Key/value JSON application, appearance, terminal, SSH, and security preferences |

---

## 4. SSH Engine & Terminal Multiplexing Design

- **Session Registry:** `Arc<RwLock<HashMap<String, ActiveSession>>>` keyed by `session_id` (UUID).
- **Independent Sessions:** Each terminal tab or split pane maps to its own `session_id` backed by an async Tokio task holding the `russh` session + PTY channel.
- **Data Streaming:** Remote PTY stdout/stderr streams to the frontend via Tauri window events (`ssh://output/<session_id>` and `ssh://status/<session_id>`), while keystrokes and resize events flow from `xterm.js` via `send_terminal_input` and `resize_terminal`.
- **Clean Shutdown:** Dropping a session or exiting the application closes all SSH channels and aborts active port-forwarding listeners to prevent orphaned sockets or processes.

---

## 5. Future-Ready Extension Points

- **Cross-Platform (Windows/macOS):** `keyring` already abstracts Windows Credential Manager and macOS Keychain; `russh` is pure Rust with no OpenSSH binary dependency.
- **Encrypted Cloud Sync:** `connections`, `groups`, `tags`, and `commands` carry `updated_at` timestamps and UUIDs for conflict resolution.
- **Server Inventory / Docker / K8s Views:** Modular command-runner adapters can plug into authenticated SSH channels using read-only probes.
