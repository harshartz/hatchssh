use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use tokio::net::TcpStream;
use tokio::time::timeout;
use uuid::Uuid;

use crate::db::{
    AppSettings, CommandItem, ConnectionProfile, Database, ServerGroup, SessionHistoryRecord,
    SshKeyRecord, TunnelProfile, UpsertConnectionPayload,
};
use crate::error::{AppError, AppResult};
use crate::secrets::{delete_keyring_secret, store_keyring_secret};

pub struct AppState {
    pub db: Mutex<Database>,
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

#[tauri::command]
pub fn get_dashboard_stats(state: State<'_, AppState>) -> AppResult<DashboardStats> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    let conns = db.list_connections()?;
    let groups = db.list_groups()?;
    Ok(DashboardStats {
        total_servers: conns.len(),
        online_servers: conns.iter().filter(|c| c.last_status == "online").count(),
        offline_servers: conns.iter().filter(|c| c.last_status == "offline").count(),
        active_sessions: 0,
        favorite_count: conns.iter().filter(|c| c.is_favorite).count(),
        group_count: groups.len(),
    })
}

#[tauri::command]
pub fn list_connections(state: State<'_, AppState>) -> AppResult<Vec<ConnectionProfile>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_connections()
}

#[tauri::command]
pub fn save_connection(
    state: State<'_, AppState>,
    payload: UpsertConnectionPayload,
) -> AppResult<ConnectionProfile> {
    let secret_ref = if let Some(secret) = payload.password_or_passphrase.as_deref() {
        if !secret.is_empty() {
            let ref_id = Uuid::new_v4().to_string();
            store_keyring_secret(&ref_id, secret)?;
            Some(ref_id)
        } else {
            None
        }
    } else {
        None
    };

    let mut db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.save_connection(&payload, secret_ref)
}

#[tauri::command]
pub fn delete_connection(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    if let Some(secret_ref) = db.delete_connection(&id)? {
        let _ = delete_keyring_secret(&secret_ref);
    }
    Ok(())
}

#[tauri::command]
pub fn duplicate_connection(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ConnectionProfile> {
    let mut db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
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
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.toggle_favorite(&id)
}

#[tauri::command]
pub fn list_groups(state: State<'_, AppState>) -> AppResult<Vec<ServerGroup>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_groups()
}

#[tauri::command]
pub fn create_group(
    state: State<'_, AppState>,
    name: String,
    parent_id: Option<String>,
    color: String,
) -> AppResult<ServerGroup> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.create_group(&name, parent_id, &color)
}

#[tauri::command]
pub fn list_ssh_keys(state: State<'_, AppState>) -> AppResult<Vec<SshKeyRecord>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_ssh_keys()
}

#[tauri::command]
pub fn list_tunnels(state: State<'_, AppState>) -> AppResult<Vec<TunnelProfile>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_tunnels()
}

#[tauri::command]
pub fn list_commands(state: State<'_, AppState>) -> AppResult<Vec<CommandItem>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_commands()
}

#[tauri::command]
pub fn list_history(state: State<'_, AppState>) -> AppResult<Vec<SessionHistoryRecord>> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.list_history()
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>) -> AppResult<()> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.clear_history()
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.get_settings()
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> AppResult<AppSettings> {
    let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
    db.update_settings(&settings)
}

#[tauri::command]
pub async fn test_ssh_connection(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ReachabilityResult> {
    let (host, port, timeout_secs) = {
        let db = state.db.lock().map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
        let conn = db.get_connection(&id)?;
        (conn.host, conn.port, conn.connect_timeout_secs)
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
        Ok(Ok(_stream)) => (
            true,
            "online",
            format!("TCP endpoint {addr} is reachable"),
        ),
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

#[tauri::command]
pub async fn open_ssh_session(
    _state: State<'_, AppState>,
    _connection_id: String,
) -> AppResult<OpenSessionResponse> {
    Err(AppError::Ssh(
        "Phase 2 SSH PTY engine (russh) is scheduled next; Phase 1 scaffold handles storage, keyring, and TCP reachability."
            .into(),
    ))
}

#[tauri::command]
pub async fn send_terminal_input(_session_id: String, _data: String) -> AppResult<()> {
    Err(AppError::Ssh("Interactive SSH PTY engine not yet attached (Phase 2).".into()))
}

#[tauri::command]
pub async fn resize_terminal(_session_id: String, _cols: u16, _rows: u16) -> AppResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn close_ssh_session(_session_id: String) -> AppResult<()> {
    Ok(())
}

#[tauri::command]
pub async fn resolve_host_key_prompt(_request_id: String, _trust: bool) -> AppResult<()> {
    Ok(())
}
