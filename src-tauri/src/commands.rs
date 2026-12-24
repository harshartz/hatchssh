use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{Manager, State};
use tokio::net::TcpStream;
use tokio::time::timeout;
use uuid::Uuid;

use crate::db::{
    AppSettings, CommandItem, ConnectionProfile, Database, KnownHostRecord, ServerGroup,
    SessionHistoryRecord, SnippetItem, SshKeyRecord, TransferRecord, TunnelProfile,
    UpsertCommandPayload, UpsertConnectionPayload, UpsertSnippetPayload, UpsertSshKeyPayload,
    UpsertTunnelPayload,
};
use crate::error::{AppError, AppResult};
use crate::local_fs::{
    create_local_directory as fs_create_dir, default_home_dir, delete_local_entry as fs_delete,
    list_local_directory as fs_list_dir, rename_local_entry as fs_rename, LocalDirectoryListing,
    LocalFileEntry,
};
use crate::monitor::{self, ServerStats};
use crate::secrets::{
    decrypt_backup_bundle, delete_keyring_secret, encrypt_backup_bundle, get_keyring_secret,
    new_key, seal, store_keyring_secret, unseal, write_private_file, VaultState, VaultStatus,
};
use crate::server_info::{self, ServerInfo};
use crate::sftp::{self, Progress, RemoteDirectoryListing, SftpConnection, SftpManager};
use crate::ssh_engine::{
    connect_and_authenticate, expand_tilde, spawn_ssh_session, AuthCredentials, ConnectAuth,
    SessionManager,
};
use crate::ssh_import::{self, ImportHost};
use crate::ssh_keys;
use crate::tunnels::{TunnelContext, TunnelManager};

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub vault: Arc<Mutex<VaultState>>,
    pub ssh: Arc<SessionManager>,
    pub sftp: Arc<SftpManager>,
    pub tunnels: Arc<TunnelManager>,
    pub data_dir: PathBuf,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardStats {
    pub total_servers: usize,
    pub online_servers: usize,
    pub offline_servers: usize,
    pub active_sessions: usize,
    pub favorite_count: usize,
    pub group_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReachabilityResult {
    pub reachable: bool,
    pub latency_ms: u128,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenSessionResponse {
    pub session_id: String,
}

fn lock_db<'a>(state: &'a State<'_, AppState>) -> AppResult<std::sync::MutexGuard<'a, Database>> {
    state
        .db
        .lock()
        .map_err(|_| AppError::Validation("DB lock poisoned".into()))
}

fn lock_vault<'a>(
    state: &'a State<'_, AppState>,
) -> AppResult<std::sync::MutexGuard<'a, VaultState>> {
    state
        .vault
        .lock()
        .map_err(|_| AppError::Validation("Vault lock poisoned".into()))
}

fn store_secret_with_fallback(
    state: &State<'_, AppState>,
    secret_ref: &str,
    secret_value: &str,
) -> AppResult<()> {
    match store_keyring_secret(secret_ref, secret_value) {
        Ok(()) => Ok(()),
        Err(keyring_err) => {
            let mut vault = lock_vault(state)?;
            if vault.is_unlocked() {
                vault.store_secret(secret_ref, secret_value)
            } else {
                Err(AppError::SecretStorage(format!(
                    "{keyring_err}. Unlock the local encrypted vault to store secrets without OS keyring."
                )))
            }
        }
    }
}

fn get_secret_with_fallback(
    state: &State<'_, AppState>,
    secret_ref: &str,
) -> AppResult<Option<String>> {
    if let Ok(Some(val)) = get_keyring_secret(secret_ref) {
        return Ok(Some(val));
    }
    let vault = lock_vault(state)?;
    vault.get_secret(secret_ref)
}

fn delete_secret_with_fallback(state: &State<'_, AppState>, secret_ref: &str) {
    let _ = delete_keyring_secret(secret_ref);
    if let Ok(mut vault) = state.vault.lock() {
        let _ = vault.delete_secret(secret_ref);
    }
}

#[tauri::command]
pub async fn get_dashboard_stats(state: State<'_, AppState>) -> AppResult<DashboardStats> {
    let active_sessions = state.ssh.active_session_count().await;
    let db = lock_db(&state)?;
    let conns = db.list_connections()?;
    let groups = db.list_groups()?;
    Ok(DashboardStats {
        total_servers: conns.len(),
        online_servers: conns.iter().filter(|c| c.last_status == "online").count(),
        offline_servers: conns.iter().filter(|c| c.last_status == "offline").count(),
        active_sessions,
        favorite_count: conns.iter().filter(|c| c.is_favorite).count(),
        group_count: groups.len(),
    })
}

#[tauri::command]
pub fn list_connections(state: State<'_, AppState>) -> AppResult<Vec<ConnectionProfile>> {
    let db = lock_db(&state)?;
    db.list_connections()
}

#[tauri::command]
pub fn save_connection(
    state: State<'_, AppState>,
    payload: UpsertConnectionPayload,
) -> AppResult<ConnectionProfile> {
    let existing_ref = if let Some(id) = payload.id.as_deref() {
        let db = lock_db(&state)?;
        db.get_connection_secret_ref(id)?
    } else {
        None
    };

    let secret_ref = if let Some(secret) = payload.password_or_passphrase.as_deref() {
        if !secret.is_empty() {
            let ref_id = existing_ref.unwrap_or_else(|| Uuid::new_v4().to_string());
            store_secret_with_fallback(&state, &ref_id, secret)?;
            Some(ref_id)
        } else {
            None
        }
    } else {
        None
    };

    let mut db = lock_db(&state)?;
    db.save_connection(&payload, secret_ref)
}

/// Reveal a saved session's password/passphrase. Only called when the user
/// explicitly clicks "show password" in the edit form.
#[tauri::command]
pub fn get_connection_secret(state: State<'_, AppState>, id: String) -> AppResult<Option<String>> {
    let secret_ref = {
        let db = lock_db(&state)?;
        db.get_connection_secret_ref(&id)?
    };
    match secret_ref {
        Some(r) => get_secret_with_fallback(&state, &r),
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn delete_connection(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    // Its tunnels are deleted along with it.
    let tunnels = lock_db(&state)?.list_tunnels()?;
    for tunnel in tunnels.iter().filter(|t| t.connection_id == id) {
        state.tunnels.stop(&app, &tunnel.id).await;
    }
    let secret_ref = {
        let db = lock_db(&state)?;
        db.delete_connection(&id)?
    };
    if let Some(ref_id) = secret_ref {
        delete_secret_with_fallback(&state, &ref_id);
    }
    Ok(())
}

#[tauri::command]
pub fn duplicate_connection(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ConnectionProfile> {
    let mut db = lock_db(&state)?;
    let orig = db.get_connection(&id)?;
    let dup = UpsertConnectionPayload {
        id: None,
        name: format!("{} (Copy)", orig.name),
        host: orig.host,
        port: orig.port,
        username: orig.username,
        auth_method: orig.auth_method,
        password_or_passphrase: None,
        ssh_key_id: orig.ssh_key_id,
        identity_file: orig.identity_file,
        group_id: orig.group_id,
        tags: orig.tags,
        is_favorite: false,
        connect_timeout_secs: orig.connect_timeout_secs,
        keep_alive_interval_secs: orig.keep_alive_interval_secs,
        ssh_options: orig.ssh_options,
        notes: orig.notes,
    };
    db.save_connection(&dup, None)
}

#[tauri::command]
pub fn toggle_favorite(state: State<'_, AppState>, id: String) -> AppResult<ConnectionProfile> {
    let db = lock_db(&state)?;
    db.toggle_favorite(&id)
}

#[tauri::command]
pub fn list_groups(state: State<'_, AppState>) -> AppResult<Vec<ServerGroup>> {
    let db = lock_db(&state)?;
    db.list_groups()
}

#[tauri::command]
pub fn create_group(
    state: State<'_, AppState>,
    name: String,
    parent_id: Option<String>,
    color: String,
) -> AppResult<ServerGroup> {
    let db = lock_db(&state)?;
    db.create_group(&name, parent_id, &color)
}

#[tauri::command]
pub fn update_group(
    state: State<'_, AppState>,
    id: String,
    name: String,
    parent_id: Option<String>,
    color: String,
) -> AppResult<ServerGroup> {
    let db = lock_db(&state)?;
    db.update_group(&id, &name, parent_id, &color)
}

#[tauri::command]
pub fn delete_group(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let db = lock_db(&state)?;
    db.delete_group(&id)
}

#[tauri::command]
pub fn list_ssh_keys(state: State<'_, AppState>) -> AppResult<Vec<SshKeyRecord>> {
    let db = lock_db(&state)?;
    db.list_ssh_keys()
}

#[tauri::command]
pub fn save_ssh_key(
    state: State<'_, AppState>,
    payload: UpsertSshKeyPayload,
) -> AppResult<SshKeyRecord> {
    let existing_ref = if let Some(id) = payload.id.as_deref() {
        let db = lock_db(&state)?;
        Some(db.get_ssh_key_with_ref(id)?.private_key_ref)
    } else {
        None
    };

    let private_key_ref = existing_ref.unwrap_or_else(|| Uuid::new_v4().to_string());
    if let Some(pem) = payload.private_key_pem.as_deref() {
        if !pem.trim().is_empty() {
            store_secret_with_fallback(&state, &private_key_ref, pem.trim())?;
        }
    }
    if let Some(pass) = payload.passphrase.as_deref() {
        if !pass.is_empty() {
            let pass_ref = format!("{private_key_ref}:passphrase");
            store_secret_with_fallback(&state, &pass_ref, pass)?;
        }
    }

    let db = lock_db(&state)?;
    db.save_ssh_key(&payload, &private_key_ref)
}

#[tauri::command]
pub fn delete_ssh_key(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let private_key_ref = {
        let db = lock_db(&state)?;
        db.delete_ssh_key(&id)?
    };
    delete_secret_with_fallback(&state, &private_key_ref);
    delete_secret_with_fallback(&state, &format!("{private_key_ref}:passphrase"));
    Ok(())
}

#[tauri::command]
pub async fn list_tunnels(state: State<'_, AppState>) -> AppResult<Vec<TunnelProfile>> {
    let mut list = {
        let db = lock_db(&state)?;
        db.list_tunnels()?
    };
    for item in &mut list {
        show_status(&state, item);
    }
    Ok(list)
}

fn show_status(state: &State<'_, AppState>, tunnel: &mut TunnelProfile) {
    let now = state.tunnels.status(&tunnel.id);
    tunnel.is_active = state.tunnels.is_active(&tunnel.id);
    tunnel.status = now.status;
    tunnel.message = now.message;
}

/// Save a tunnel. One that is running restarts with its new settings.
#[tauri::command]
pub async fn save_tunnel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    payload: UpsertTunnelPayload,
) -> AppResult<TunnelProfile> {
    let mut tunnel = lock_db(&state)?.save_tunnel(&payload)?;
    if state.tunnels.is_active(&tunnel.id) {
        state.tunnels.stop(&app, &tunnel.id).await;
        // If that fails, the status says why; the tunnel itself is saved.
        let _ = start_tunnel(app, state.clone(), tunnel.id.clone()).await;
    }
    show_status(&state, &mut tunnel);
    Ok(tunnel)
}

#[tauri::command]
pub async fn delete_tunnel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    state.tunnels.stop(&app, &id).await;
    let db = lock_db(&state)?;
    db.delete_tunnel(&id)
}

/// Start forwarding. Does nothing if the tunnel is already running.
#[tauri::command]
pub async fn start_tunnel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    let tunnel = lock_db(&state)?
        .list_tunnels()?
        .into_iter()
        .find(|t| t.id == id)
        .ok_or_else(|| AppError::NotFound(format!("Tunnel {id} not found")))?;
    let ctx = TunnelContext {
        app: app.clone(),
        db: Arc::clone(&state.db),
        ssh: Arc::clone(&state.ssh),
    };
    let connection_id = tunnel.connection_id.clone();
    let resolve = Arc::new(move || {
        let state = app.state::<AppState>();
        let profile = lock_db(&state)?.get_connection(&connection_id)?;
        let auth = resolve_connect_auth(&state, &profile)?;
        Ok((profile, auth))
    });
    state.tunnels.start(ctx, tunnel, resolve).await
}

#[tauri::command]
pub async fn stop_tunnel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    state.tunnels.stop(&app, &id).await;
    Ok(())
}

/// Create a key pair and keep it with the managed keys.
#[tauri::command]
pub async fn generate_ssh_key(
    state: State<'_, AppState>,
    name: String,
    algorithm: String,
    passphrase: Option<String>,
    description: String,
) -> AppResult<SshKeyRecord> {
    if name.trim().is_empty() {
        return Err(AppError::Validation("SSH key name cannot be empty".into()));
    }
    let passphrase = passphrase.filter(|p| !p.is_empty());
    let key = {
        let (name, algorithm, passphrase) = (name.clone(), algorithm.clone(), passphrase.clone());
        tokio::task::spawn_blocking(move || {
            ssh_keys::generate(&algorithm, &name, passphrase.as_deref())
        })
        .await
        .map_err(|e| AppError::Crypto(e.to_string()))??
    };
    save_ssh_key(
        state,
        UpsertSshKeyPayload {
            id: None,
            name,
            algorithm,
            fingerprint: key.fingerprint,
            public_key: key.public_key,
            private_key_pem: Some(key.private_pem),
            has_passphrase: passphrase.is_some(),
            passphrase,
            description,
        },
    )
}

/// Add a managed key to a server's `authorized_keys`, logging in the way the session does now.
/// With `use_for_login`, the session switches to the key once a login with it has worked.
/// Returns false if the server already had the key.
#[tauri::command]
pub async fn install_ssh_key(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    key_id: String,
    connection_id: String,
    use_for_login: bool,
) -> AppResult<bool> {
    let (key, profile) = {
        let db = lock_db(&state)?;
        (
            db.get_ssh_key_with_ref(&key_id)?.record,
            db.get_connection(&connection_id)?,
        )
    };
    let auth = resolve_connect_auth(&state, &profile)?;
    let handle = connect_and_authenticate(&app, &state.db, &state.ssh, &profile, auth).await?;
    let added = ssh_keys::install(&handle, &key.public_key).await?;
    if use_for_login {
        let with_key = ConnectionProfile {
            auth_method: "private_key".into(),
            ssh_key_id: Some(key_id.clone()),
            identity_file: None,
            ..profile
        };
        let auth = resolve_connect_auth(&state, &with_key)?;
        connect_and_authenticate(&app, &state.db, &state.ssh, &with_key, auth)
            .await
            .map_err(|e| {
                AppError::Ssh(format!(
                    "The key was added, but logging in with it didn't work, so the session is unchanged. {e}"
                ))
            })?;
        lock_db(&state)?.use_ssh_key(&connection_id, &key_id)?;
    }
    Ok(added)
}

const LEARNED_KEY_REF: &str = "learned-commands-key";
const MAX_LEARNED_BYTES: usize = 16 * 1024 * 1024;

fn learned_path(state: &State<'_, AppState>) -> PathBuf {
    state.data_dir.join("learned-commands.enc")
}

/// Commands kept for suggestions, or None if there are none yet. They are encrypted with a key
/// from the system keyring (or the vault); without that key this fails, and nothing is lost.
#[tauri::command]
pub async fn load_learned_commands(state: State<'_, AppState>) -> AppResult<Option<String>> {
    let path = learned_path(&state);
    if !path.exists() {
        return Ok(None);
    }
    let key = get_secret_with_fallback(&state, LEARNED_KEY_REF)?.ok_or_else(|| {
        AppError::SecretStorage("The key for learned commands is not available.".into())
    })?;
    let plaintext = unseal(&fs::read(path)?, &key)?;
    Ok(Some(String::from_utf8_lossy(&plaintext).into_owned()))
}

#[tauri::command]
pub async fn save_learned_commands(state: State<'_, AppState>, data: String) -> AppResult<()> {
    if data.len() > MAX_LEARNED_BYTES {
        return Err(AppError::Validation("Too many learned commands".into()));
    }
    let key = match get_secret_with_fallback(&state, LEARNED_KEY_REF)? {
        Some(key) => key,
        None => {
            let key = new_key();
            store_secret_with_fallback(&state, LEARNED_KEY_REF, &key)?;
            key
        }
    };
    write_private_file(&learned_path(&state), &seal(data.as_bytes(), &key)?)
}

#[tauri::command]
pub async fn clear_learned_commands(state: State<'_, AppState>) -> AppResult<()> {
    match fs::remove_file(learned_path(&state)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn list_commands(state: State<'_, AppState>) -> AppResult<Vec<CommandItem>> {
    let db = lock_db(&state)?;
    db.list_commands()
}

#[tauri::command]
pub fn save_command(
    state: State<'_, AppState>,
    payload: UpsertCommandPayload,
) -> AppResult<CommandItem> {
    let db = lock_db(&state)?;
    db.save_command(&payload)
}

#[tauri::command]
pub fn toggle_command_favorite(state: State<'_, AppState>, id: String) -> AppResult<CommandItem> {
    let db = lock_db(&state)?;
    db.toggle_command_favorite(&id)
}

#[tauri::command]
pub fn delete_command(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let db = lock_db(&state)?;
    db.delete_command(&id)
}

#[tauri::command]
pub fn list_snippets(state: State<'_, AppState>) -> AppResult<Vec<SnippetItem>> {
    let db = lock_db(&state)?;
    db.list_snippets()
}

#[tauri::command]
pub fn save_snippet(
    state: State<'_, AppState>,
    payload: UpsertSnippetPayload,
) -> AppResult<SnippetItem> {
    let db = lock_db(&state)?;
    db.save_snippet(&payload)
}

#[tauri::command]
pub fn delete_snippet(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let db = lock_db(&state)?;
    db.delete_snippet(&id)
}

#[tauri::command]
pub fn list_known_hosts(state: State<'_, AppState>) -> AppResult<Vec<KnownHostRecord>> {
    let db = lock_db(&state)?;
    db.list_known_hosts()
}

#[tauri::command]
pub fn delete_known_host(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let db = lock_db(&state)?;
    db.delete_known_host(&id)
}

#[tauri::command]
pub fn list_history(state: State<'_, AppState>) -> AppResult<Vec<SessionHistoryRecord>> {
    let db = lock_db(&state)?;
    db.list_history()
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>) -> AppResult<()> {
    let db = lock_db(&state)?;
    db.clear_history()
}

#[tauri::command]
pub fn list_transfers(state: State<'_, AppState>) -> AppResult<Vec<TransferRecord>> {
    let db = lock_db(&state)?;
    db.list_transfers()
}

#[tauri::command]
pub fn get_local_home_dir() -> String {
    default_home_dir()
}

#[tauri::command]
pub fn list_local_directory(
    path: String,
    include_hidden: bool,
) -> AppResult<LocalDirectoryListing> {
    fs_list_dir(&path, include_hidden)
}

#[tauri::command]
pub fn create_local_directory(
    parent_path: String,
    folder_name: String,
) -> AppResult<LocalFileEntry> {
    fs_create_dir(&parent_path, &folder_name)
}

#[tauri::command]
pub fn rename_local_entry(old_path: String, new_name: String) -> AppResult<String> {
    fs_rename(&old_path, &new_name)
}

#[tauri::command]
pub fn delete_local_entry(path: String) -> AppResult<()> {
    fs_delete(&path)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    let db = lock_db(&state)?;
    db.get_settings()
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    let db = lock_db(&state)?;
    db.update_settings(&settings)
}

#[tauri::command]
pub fn get_vault_status(state: State<'_, AppState>) -> AppResult<VaultStatus> {
    let vault = lock_vault(&state)?;
    Ok(vault.status())
}

#[tauri::command]
pub fn unlock_vault(state: State<'_, AppState>, master_password: String) -> AppResult<VaultStatus> {
    let mut vault = lock_vault(&state)?;
    vault.unlock_or_init(&master_password)
}

#[tauri::command]
pub fn lock_vault_cmd(state: State<'_, AppState>) -> AppResult<VaultStatus> {
    let mut vault = lock_vault(&state)?;
    Ok(vault.lock())
}

#[tauri::command]
pub fn export_encrypted_backup(
    state: State<'_, AppState>,
    file_path: String,
    backup_password: String,
    client_state: Option<serde_json::Value>,
) -> AppResult<usize> {
    if file_path.trim().is_empty() {
        return Err(AppError::Validation("Backup file path is required".into()));
    }
    let data = {
        let db = lock_db(&state)?;
        db.export_backup_data()?
    };

    let mut secrets = HashMap::new();
    for conn in &data.connections {
        if let Some(secret_ref) = conn.secret_ref.as_deref() {
            if let Ok(Some(val)) = get_secret_with_fallback(&state, secret_ref) {
                secrets.insert(secret_ref.to_string(), val);
            }
        }
    }
    for key in &data.ssh_keys {
        if let Ok(Some(val)) = get_secret_with_fallback(&state, &key.private_key_ref) {
            secrets.insert(key.private_key_ref.clone(), val);
        }
        let pass_ref = format!("{}:passphrase", key.private_key_ref);
        if let Ok(Some(pass)) = get_secret_with_fallback(&state, &pass_ref) {
            secrets.insert(pass_ref, pass);
        }
    }

    let count = data.connections.len();
    let encrypted = encrypt_backup_bundle(data, secrets, client_state, &backup_password)?;
    write_private_file(Path::new(&file_path), &encrypted)?;
    Ok(count)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoredBackup {
    pub count: usize,
    pub client_state: Option<serde_json::Value>,
}

#[tauri::command]
pub fn import_encrypted_backup(
    state: State<'_, AppState>,
    file_path: String,
    backup_password: String,
) -> AppResult<RestoredBackup> {
    if file_path.trim().is_empty() {
        return Err(AppError::Validation("Backup file path is required".into()));
    }
    let raw = fs::read(Path::new(&file_path))?;
    let bundle = decrypt_backup_bundle(&raw, &backup_password)?;
    let count = bundle.data.connections.len();

    {
        let mut db = lock_db(&state)?;
        db.import_backup_data(&bundle.data)?;
    }

    for (secret_ref, secret_val) in bundle.secrets {
        let _ = store_secret_with_fallback(&state, &secret_ref, &secret_val);
    }

    Ok(RestoredBackup {
        count,
        client_state: bundle.client_state,
    })
}

#[tauri::command]
pub async fn test_ssh_connection(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ReachabilityResult> {
    let (host, port, timeout_secs) = {
        let conn = lock_db(&state)?.get_connection(&id)?;
        let timeout_secs = conn.connect_timeout_secs;
        // Behind a jump host only the first hop can be reached from here.
        let first = resolve_jump_profiles(&state, &conn)?
            .into_iter()
            .next()
            .unwrap_or(conn);
        if ssh_import::proxy_command(&first)?.is_some() {
            return Ok(ReachabilityResult {
                reachable: true,
                latency_ms: 0,
                message: "Connects through a ProxyCommand, which is only tested by connecting"
                    .into(),
            });
        }
        (first.host, first.port, timeout_secs)
    };

    let addr = format!("{host}:{port}");
    let start = Instant::now();
    let res = timeout(
        Duration::from_secs(u64::from(timeout_secs.max(3))),
        TcpStream::connect(&addr),
    )
    .await;

    let latency_ms = start.elapsed().as_millis();
    let (reachable, status, message) = match res {
        Ok(Ok(_stream)) => (true, "online", format!("TCP endpoint {addr} is reachable")),
        Ok(Err(e)) => (
            false,
            "offline",
            format!("Connection to {addr} failed: {e}"),
        ),
        Err(_) => (
            false,
            "offline",
            format!("Connection to {addr} timed out after {timeout_secs}s"),
        ),
    };

    if let Ok(db) = state.db.lock() {
        let _ = db.update_connection_status(&id, status);
    }

    Ok(ReachabilityResult {
        reachable,
        latency_ms,
        message,
    })
}

/// Load a private key from an explicit identity file, or fall back to the
/// standard `~/.ssh` default keys.
fn load_key_from_disk(
    identity_file: Option<&str>,
    passphrase: Option<&str>,
) -> AppResult<AuthCredentials> {
    if let Some(identity_file) = identity_file.map(str::trim).filter(|s| !s.is_empty()) {
        let resolved = expand_tilde(identity_file);
        let key = russh::keys::load_secret_key(&resolved, passphrase).map_err(|e| {
            AppError::Ssh(format!(
                "Failed to load identity file '{}': {e}",
                resolved.display()
            ))
        })?;
        return Ok(AuthCredentials::PrivateKey(Arc::new(key)));
    }

    for candidate in ["~/.ssh/id_ed25519", "~/.ssh/id_ecdsa", "~/.ssh/id_rsa"] {
        let resolved = expand_tilde(candidate);
        if !resolved.exists() {
            continue;
        }
        match russh::keys::load_secret_key(&resolved, passphrase) {
            Ok(key) => return Ok(AuthCredentials::PrivateKey(Arc::new(key))),
            Err(russh::keys::Error::KeyIsEncrypted) => {
                return Err(AppError::Ssh(format!(
                    "Default SSH key '{}' is encrypted. Enter its passphrase.",
                    resolved.display()
                )));
            }
            Err(_) => continue,
        }
    }

    Err(AppError::Ssh(
        "No SSH key or identity file configured, and no usable default key (~/.ssh/id_ed25519, id_ecdsa, id_rsa) was found."
            .into(),
    ))
}

fn resolve_connection_credentials(
    state: &State<'_, AppState>,
    profile: &ConnectionProfile,
) -> AppResult<AuthCredentials> {
    match profile.auth_method.as_str() {
        "password" => {
            let secret_ref = profile.secret_ref.as_deref().ok_or_else(|| {
                AppError::Ssh(
                    "No password saved for this connection. Edit the connection profile and enter a password."
                        .into(),
                )
            })?;
            let password = get_secret_with_fallback(state, secret_ref)?.ok_or_else(|| {
                AppError::Ssh(
                    "Saved password could not be retrieved from keyring/vault. Unlock the local vault or re-enter the password."
                        .into(),
                )
            })?;
            Ok(AuthCredentials::Password(password))
        }
        "private_key" => {
            let conn_passphrase = match profile.secret_ref.as_deref() {
                Some(ref_id) => get_secret_with_fallback(state, ref_id)?,
                None => None,
            };

            if let Some(ssh_key_id) = profile.ssh_key_id.as_deref() {
                let key_with_ref = {
                    let db = lock_db(state)?;
                    db.get_ssh_key_with_ref(ssh_key_id)?
                };
                let pem = get_secret_with_fallback(state, &key_with_ref.private_key_ref)?
                    .ok_or_else(|| {
                        AppError::Ssh(format!(
                            "Private key material for '{}' was not found in keyring/vault.",
                            key_with_ref.record.name
                        ))
                    })?;
                let own_passphrase = get_secret_with_fallback(
                    state,
                    &format!("{}:passphrase", key_with_ref.private_key_ref),
                )?;
                // The session's secret can also be a password from before it used this key.
                let mut decoded = russh::keys::decode_secret_key(&pem, conn_passphrase.as_deref());
                if decoded.is_err() && own_passphrase.is_some() {
                    decoded = russh::keys::decode_secret_key(&pem, own_passphrase.as_deref());
                }
                let key = decoded.map_err(|e| {
                    AppError::Ssh(format!(
                        "Failed to decode SSH key '{}': {e}",
                        key_with_ref.record.name
                    ))
                })?;
                return Ok(AuthCredentials::PrivateKey(Arc::new(key)));
            }

            load_key_from_disk(profile.identity_file.as_deref(), conn_passphrase.as_deref())
        }
        "agent" => Ok(AuthCredentials::Agent),
        other => Err(AppError::Validation(format!(
            "Unsupported authentication method: {other}"
        ))),
    }
}

/// The jump hosts of a profile (`ProxyJump=a,b` in its SSH options), first hop first.
/// Each one is a saved session's name, or `[user@]host[:port]` using the agent or default keys.
fn resolve_jump_profiles(
    state: &State<'_, AppState>,
    profile: &ConnectionProfile,
) -> AppResult<Vec<ConnectionProfile>> {
    let saved = lock_db(state)?.list_connections()?;
    ssh_import::jump_chain(profile, &saved)
}

/// Credentials for a profile and for every jump host on the way to it.
fn resolve_connect_auth(
    state: &State<'_, AppState>,
    profile: &ConnectionProfile,
) -> AppResult<ConnectAuth> {
    let mut jumps = Vec::new();
    for hop in resolve_jump_profiles(state, profile)? {
        let credentials = resolve_connection_credentials(state, &hop)?;
        jumps.push((hop, credentials));
    }
    Ok(ConnectAuth {
        target: resolve_connection_credentials(state, profile)?,
        jumps,
    })
}

#[tauri::command]
pub async fn open_ssh_session(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
) -> AppResult<OpenSessionResponse> {
    let profile = {
        let db = lock_db(&state)?;
        db.get_connection(&connection_id)?
    };
    let credentials = resolve_connect_auth(&state, &profile)?;
    let session_id = spawn_ssh_session(
        app,
        Arc::clone(&state.db),
        Arc::clone(&state.ssh),
        profile,
        credentials,
    )
    .await?;
    Ok(OpenSessionResponse { session_id })
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickConnectPayload {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: String,
    pub password_or_passphrase: Option<String>,
    pub identity_file: Option<String>,
}

/// Open a one-off SSH session without persisting a connection profile.
/// Credentials live only in memory for the lifetime of the handshake.
#[tauri::command]
pub async fn open_quick_session(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    payload: QuickConnectPayload,
) -> AppResult<OpenSessionResponse> {
    let host = payload.host.trim().to_string();
    let username = payload.username.trim().to_string();
    crate::ssh_config::validate_connection_input(
        &host,
        &host,
        payload.port,
        &username,
        &payload.auth_method,
    )?;
    let secret = payload.password_or_passphrase.filter(|s| !s.is_empty());

    let credentials = match payload.auth_method.as_str() {
        "password" => AuthCredentials::Password(secret.ok_or_else(|| {
            AppError::Validation("Password is required for password authentication".into())
        })?),
        "private_key" => load_key_from_disk(payload.identity_file.as_deref(), secret.as_deref())?,
        _ => AuthCredentials::Agent,
    };

    let (timeout_secs, keep_alive_secs) = {
        let db = lock_db(&state)?;
        let settings = db.get_settings()?;
        (
            settings.default_timeout_secs,
            settings.default_keep_alive_secs,
        )
    };
    let now = chrono::Utc::now().to_rfc3339();
    let profile = ConnectionProfile {
        id: String::new(),
        name: format!("{username}@{host}"),
        host,
        port: payload.port,
        username,
        auth_method: payload.auth_method,
        secret_ref: None,
        ssh_key_id: None,
        identity_file: payload.identity_file,
        group_id: None,
        tags: Vec::new(),
        is_favorite: false,
        connect_timeout_secs: timeout_secs,
        keep_alive_interval_secs: keep_alive_secs,
        ssh_options: String::new(),
        notes: String::new(),
        last_status: "unknown".into(),
        last_connected_at: None,
        created_at: now.clone(),
        updated_at: now,
    };

    let session_id = spawn_ssh_session(
        app,
        Arc::clone(&state.db),
        Arc::clone(&state.ssh),
        profile,
        ConnectAuth::direct(credentials),
    )
    .await?;
    Ok(OpenSessionResponse { session_id })
}

#[tauri::command]
pub async fn send_terminal_input(
    state: State<'_, AppState>,
    session_id: String,
    data: String,
) -> AppResult<()> {
    state.ssh.send_input(&session_id, data.into_bytes()).await
}

#[tauri::command]
pub async fn resize_terminal(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> AppResult<()> {
    state
        .ssh
        .attach_or_resize_terminal(Some(&app), &session_id, cols, rows)
        .await
}

#[tauri::command]
pub async fn close_ssh_session(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    state.ssh.remove_session(&session_id).await;
    if let Ok(db) = state.db.lock() {
        let _ = db.finish_session_record(&session_id, "closed");
    }
    Ok(())
}

/// Sample live resource usage of the server behind a connected terminal session.
#[tauri::command]
pub async fn get_server_stats(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<ServerStats> {
    let handle = state.ssh.session_handle(&session_id).await?;
    let result = monitor::sample(&handle).await;
    if result.is_err() {
        state.ssh.check_link(&app, &session_id, handle);
    }
    result
}

/// Find out which OS and well-known services a connected server runs.
#[tauri::command]
pub async fn detect_server(
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<ServerInfo> {
    let handle = state.ssh.session_handle(&session_id).await?;
    server_info::detect(&handle).await
}

/// Servers listed in the user's `~/.ssh/config`, ready to import.
#[tauri::command]
pub async fn read_ssh_config() -> AppResult<Vec<ImportHost>> {
    ssh_import::read_user_config()
}

/// Show a desktop notification.
#[tauri::command]
pub async fn show_notification(
    app: tauri::AppHandle,
    title: String,
    body: String,
) -> AppResult<()> {
    use tauri_plugin_notification::NotificationExt;
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| AppError::Notification(e.to_string()))
}

#[tauri::command]
pub async fn resolve_host_key_prompt(
    state: State<'_, AppState>,
    request_id: String,
    trust: bool,
) -> AppResult<()> {
    if let Some(verified) = state
        .ssh
        .resolve_host_key_prompt(&request_id, trust)
        .await?
    {
        let db = lock_db(&state)?;
        db.upsert_known_host(
            &verified.host,
            verified.port,
            &verified.key_type,
            &verified.fingerprint,
            &verified.public_key_b64,
        )?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// SFTP

/// Cached SFTP connection for a saved profile, opening one (with the profile's
/// saved credentials) if needed.
async fn sftp_connection(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    connection_id: &str,
) -> AppResult<Arc<SftpConnection>> {
    if let Some(conn) = state.sftp.cached(connection_id).await {
        return Ok(conn);
    }
    let profile = {
        let db = lock_db(state)?;
        db.get_connection(connection_id)?
    };
    state
        .sftp
        .get_or_connect(app, &state.db, &state.ssh, &profile, || {
            resolve_connect_auth(state, &profile)
        })
        .await
}

/// Drop the cached connection if `result` failed because the link itself broke.
async fn evict_if_broken<T>(
    state: &State<'_, AppState>,
    connection_id: &str,
    result: &AppResult<T>,
) {
    if let Err(err) = result {
        if sftp::is_connection_error(err) {
            state.sftp.evict(connection_id).await;
        }
    }
}

#[tauri::command]
pub async fn sftp_list_directory(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    path: String,
    include_hidden: bool,
) -> AppResult<RemoteDirectoryListing> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let result = sftp::list_dir(&conn, &path, include_hidden).await;
    if matches!(&result, Err(e) if sftp::is_connection_error(e)) {
        // The cached connection went stale (e.g. server restarted): reconnect once.
        state.sftp.evict(&connection_id).await;
        let conn = sftp_connection(&app, &state, &connection_id).await?;
        return sftp::list_dir(&conn, &path, include_hidden).await;
    }
    result
}

#[tauri::command]
pub async fn sftp_create_directory(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    parent_path: String,
    name: String,
) -> AppResult<String> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let result = sftp::create_dir(&conn, &parent_path, &name).await;
    evict_if_broken(&state, &connection_id, &result).await;
    result
}

#[tauri::command]
pub async fn sftp_rename(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    old_path: String,
    new_name: String,
) -> AppResult<String> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let result = sftp::rename(&conn, &old_path, &new_name).await;
    evict_if_broken(&state, &connection_id, &result).await;
    result
}

#[tauri::command]
pub async fn sftp_delete(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    path: String,
) -> AppResult<()> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let result = sftp::delete(&conn, &path).await;
    evict_if_broken(&state, &connection_id, &result).await;
    result
}

fn file_name_of(path: &str) -> String {
    Path::new(path.trim_end_matches('/'))
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

fn finish_transfer_record(
    state: &State<'_, AppState>,
    mut record: TransferRecord,
    bytes: u64,
    ok: bool,
) -> TransferRecord {
    let status = if ok { "completed" } else { "failed" };
    if let Ok(db) = state.db.lock() {
        let _ = db.finish_transfer(&record.id, bytes as i64, status);
    }
    record.bytes_transferred = bytes as i64;
    record.status = status.into();
    record
}

/// Upload a local file or folder into a remote directory. Progress is streamed as
/// `sftp://progress` events; the transfer is recorded in transfer history.
#[tauri::command]
pub async fn sftp_upload(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    local_path: String,
    remote_dir: String,
) -> AppResult<TransferRecord> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let name = file_name_of(&local_path);
    let remote_target = sftp::join_remote(&remote_dir, &name);
    let record = {
        let db = lock_db(&state)?;
        db.create_transfer(Some(&connection_id), "upload", &local_path, &remote_target)?
    };
    let mut progress = Progress::new(&app, &record.id, &connection_id, "upload", name);
    let result = sftp::upload(&conn, Path::new(&local_path), &remote_dir, &mut progress).await;
    evict_if_broken(&state, &connection_id, &result).await;
    let record = finish_transfer_record(&state, record, progress.bytes_done(), result.is_ok());
    result.map(|_| record)
}

/// Download a remote file or folder into a local directory.
#[tauri::command]
pub async fn sftp_download(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    remote_path: String,
    local_dir: String,
) -> AppResult<TransferRecord> {
    let conn = sftp_connection(&app, &state, &connection_id).await?;
    let name = file_name_of(&remote_path);
    let local_target = Path::new(&local_dir)
        .join(&name)
        .to_string_lossy()
        .into_owned();
    let record = {
        let db = lock_db(&state)?;
        db.create_transfer(
            Some(&connection_id),
            "download",
            &local_target,
            &remote_path,
        )?
    };
    let mut progress = Progress::new(&app, &record.id, &connection_id, "download", name);
    let result = sftp::download(&conn, &remote_path, Path::new(&local_dir), &mut progress).await;
    evict_if_broken(&state, &connection_id, &result).await;
    let record = finish_transfer_record(&state, record, progress.bytes_done(), result.is_ok());
    result.map(|_| record)
}

#[tauri::command]
pub async fn sftp_disconnect(state: State<'_, AppState>, connection_id: String) -> AppResult<()> {
    state.sftp.evict(&connection_id).await;
    Ok(())
}
