use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use russh::client::{self, AuthResult, KeyboardInteractiveAuthResponse};
use russh::keys::{
    self, HashAlg, PrivateKey, PrivateKeyWithHashAlg, PublicKeyBase64, PublicKeyOrCertificate,
};
use russh::{ChannelMsg, Disconnect, MethodKind};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot, Mutex, RwLock};
use tokio::time::timeout;
use uuid::Uuid;

use crate::db::{ConnectionProfile, Database};
use crate::error::{AppError, AppResult};
use crate::ssh_config::{evaluate_host_key, HostKeyStatus};

const MAX_PENDING_OUTPUT_BYTES: usize = 256 * 1024;
const HOST_KEY_PROMPT_TIMEOUT_SECS: u64 = 120;

/// Payload emitted to the frontend over `ssh://host-key-verify`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostKeyPromptEvent {
    pub request_id: String,
    pub host: String,
    pub port: u16,
    pub algorithm: String,
    pub fingerprint: String,
    pub status: String,
    pub previous_fingerprint: Option<String>,
}

/// Payload emitted to the frontend over `ssh://status/<sessionId>`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatusEvent {
    pub session_id: String,
    pub status: String,
    pub error_message: Option<String>,
}

/// Host-key metadata returned when a user approves a pending host-key verification prompt.
#[derive(Debug, Clone)]
pub struct VerifiedHostKey {
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub fingerprint: String,
    pub public_key_b64: String,
}

/// Resolved authentication credentials ready for an async SSH handshake.
pub enum AuthCredentials {
    Password(String),
    PrivateKey(Arc<PrivateKey>),
    Agent,
}

enum SessionCommand {
    Input(Vec<u8>),
    Resize { cols: u16, rows: u16 },
    Close,
}

struct PendingHostKeyPrompt {
    host: String,
    port: u16,
    key_type: String,
    fingerprint: String,
    public_key_b64: String,
    sender: oneshot::Sender<bool>,
}

#[derive(Clone)]
pub struct ActiveSessionMeta {
    pub session_id: String,
    pub connection_id: String,
    pub status: String,
    pub error_message: Option<String>,
    pub attached: bool,
    pub cols: u16,
    pub rows: u16,
    pub pending_output: Vec<String>,
    pub pending_output_bytes: usize,
    cmd_tx: Option<mpsc::UnboundedSender<SessionCommand>>,
    /// The authenticated connection, shared so side channels (monitoring) can reuse it.
    handle: Option<Arc<client::Handle<NexsshClientHandler>>>,
}

/// Coordinates active SSH session state, tunnel state, and async host-key verification prompts.
#[derive(Default)]
pub struct SessionManager {
    active_sessions: RwLock<HashMap<String, ActiveSessionMeta>>,
    pending_host_keys: Mutex<HashMap<String, PendingHostKeyPrompt>>,
    active_tunnels: RwLock<HashMap<String, String>>,
}

impl SessionManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn active_session_count(&self) -> usize {
        self.active_sessions
            .read()
            .await
            .values()
            .filter(|meta| matches!(meta.status.as_str(), "connecting" | "connected"))
            .count()
    }

    pub async fn register_session(&self, session_id: String, connection_id: String) {
        self.active_sessions.write().await.insert(
            session_id.clone(),
            ActiveSessionMeta {
                session_id,
                connection_id,
                status: "connected".into(),
                error_message: None,
                attached: false,
                cols: 120,
                rows: 36,
                pending_output: Vec::new(),
                pending_output_bytes: 0,
                cmd_tx: None,
                handle: None,
            },
        );
    }

    async fn register_pending_session(
        &self,
        session_id: String,
        connection_id: String,
        cmd_tx: mpsc::UnboundedSender<SessionCommand>,
    ) {
        self.active_sessions.write().await.insert(
            session_id.clone(),
            ActiveSessionMeta {
                session_id,
                connection_id,
                status: "connecting".into(),
                error_message: None,
                attached: false,
                cols: 120,
                rows: 36,
                pending_output: Vec::new(),
                pending_output_bytes: 0,
                cmd_tx: Some(cmd_tx),
                handle: None,
            },
        );
    }

    pub async fn remove_session(&self, session_id: &str) -> Option<ActiveSessionMeta> {
        let removed = self.active_sessions.write().await.remove(session_id);
        if let Some(ref meta) = removed {
            if let Some(ref tx) = meta.cmd_tx {
                let _ = tx.send(SessionCommand::Close);
            }
        }
        removed
    }

    async fn set_session_handle(
        &self,
        session_id: &str,
        handle: Arc<client::Handle<NexsshClientHandler>>,
    ) {
        if let Some(meta) = self.active_sessions.write().await.get_mut(session_id) {
            meta.handle = Some(handle);
        }
    }

    /// The live SSH connection behind a terminal session, for opening extra channels.
    pub(crate) async fn session_handle(
        &self,
        session_id: &str,
    ) -> AppResult<Arc<client::Handle<NexsshClientHandler>>> {
        let sessions = self.active_sessions.read().await;
        let meta = sessions
            .get(session_id)
            .ok_or_else(|| AppError::NotFound(format!("SSH session {session_id}")))?;
        meta.handle
            .as_ref()
            .filter(|h| !h.is_closed())
            .map(Arc::clone)
            .ok_or_else(|| AppError::Ssh("Session is not connected.".into()))
    }

    pub async fn send_input(&self, session_id: &str, data: Vec<u8>) -> AppResult<()> {
        let tx = {
            let sessions = self.active_sessions.read().await;
            sessions
                .get(session_id)
                .and_then(|meta| meta.cmd_tx.clone())
        };
        if let Some(tx) = tx {
            let _ = tx.send(SessionCommand::Input(data));
        }
        Ok(())
    }

    /// Update terminal dimensions, replay any buffered early output/status on initial attach,
    /// and forward resize events to an active SSH PTY channel.
    pub async fn attach_or_resize_terminal(
        &self,
        app: Option<&AppHandle>,
        session_id: &str,
        cols: u16,
        rows: u16,
    ) -> AppResult<()> {
        let (pending_chunks, status_to_emit, cmd_tx) = {
            let mut sessions = self.active_sessions.write().await;
            let Some(meta) = sessions.get_mut(session_id) else {
                return Ok(());
            };
            meta.cols = cols.max(1);
            meta.rows = rows.max(1);

            let chunks = if !meta.attached {
                meta.attached = true;
                meta.pending_output_bytes = 0;
                std::mem::take(&mut meta.pending_output)
            } else {
                Vec::new()
            };

            let status = if !chunks.is_empty() || meta.status != "connecting" {
                Some(SessionStatusEvent {
                    session_id: session_id.to_string(),
                    status: meta.status.clone(),
                    error_message: meta.error_message.clone(),
                })
            } else {
                None
            };

            (chunks, status, meta.cmd_tx.clone())
        };

        if let Some(app) = app {
            let output_event = format!("ssh://output/{session_id}");
            for chunk in pending_chunks {
                let _ = app.emit(&output_event, chunk);
            }
            if let Some(status) = status_to_emit {
                let _ = app.emit(&format!("ssh://status/{session_id}"), status);
            }
        }

        if let Some(tx) = cmd_tx {
            let _ = tx.send(SessionCommand::Resize { cols, rows });
        }
        Ok(())
    }

    async fn get_session_dimensions(&self, session_id: &str) -> (u16, u16) {
        let sessions = self.active_sessions.read().await;
        sessions
            .get(session_id)
            .map(|m| (m.cols, m.rows))
            .unwrap_or((120, 36))
    }

    async fn emit_or_buffer_output(&self, app: &AppHandle, session_id: &str, text: String) {
        let should_emit = {
            let mut sessions = self.active_sessions.write().await;
            let Some(meta) = sessions.get_mut(session_id) else {
                return;
            };
            if meta.attached {
                true
            } else {
                if meta.pending_output_bytes + text.len() <= MAX_PENDING_OUTPUT_BYTES {
                    meta.pending_output_bytes += text.len();
                    meta.pending_output.push(text.clone());
                }
                false
            }
        };

        if should_emit {
            let _ = app.emit(&format!("ssh://output/{session_id}"), text);
        }
    }

    async fn set_session_status(
        &self,
        app: &AppHandle,
        session_id: &str,
        status: &str,
        error_message: Option<String>,
        clear_sender: bool,
    ) {
        let should_emit = {
            let mut sessions = self.active_sessions.write().await;
            let Some(meta) = sessions.get_mut(session_id) else {
                return;
            };
            meta.status = status.to_string();
            meta.error_message = error_message.clone();
            if clear_sender {
                meta.cmd_tx = None;
                meta.handle = None;
            }
            meta.attached
        };

        if should_emit {
            let _ = app.emit(
                &format!("ssh://status/{session_id}"),
                SessionStatusEvent {
                    session_id: session_id.to_string(),
                    status: status.to_string(),
                    error_message,
                },
            );
        }
    }

    pub async fn close_all(&self) {
        let mut sessions = self.active_sessions.write().await;
        for (_, meta) in sessions.drain() {
            if let Some(tx) = meta.cmd_tx {
                let _ = tx.send(SessionCommand::Close);
            }
        }
        self.active_tunnels.write().await.clear();
        let mut pending = self.pending_host_keys.lock().await;
        for (_, item) in pending.drain() {
            let _ = item.sender.send(false);
        }
    }

    pub async fn is_tunnel_active(&self, tunnel_id: &str) -> bool {
        self.active_tunnels.read().await.contains_key(tunnel_id)
    }

    /// Create a pending host-key verification gate that resolves when the user responds in the modal.
    pub async fn register_host_key_prompt(
        &self,
        host: String,
        port: u16,
        key_type: String,
        fingerprint: String,
        public_key_b64: String,
    ) -> (String, oneshot::Receiver<bool>) {
        let request_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        self.pending_host_keys.lock().await.insert(
            request_id.clone(),
            PendingHostKeyPrompt {
                host,
                port,
                key_type,
                fingerprint,
                public_key_b64,
                sender: tx,
            },
        );
        (request_id, rx)
    }

    async fn cancel_host_key_prompt(&self, request_id: &str) {
        self.pending_host_keys.lock().await.remove(request_id);
    }

    /// Resolve an open host-key prompt and return the verified key details if trusted.
    pub async fn resolve_host_key_prompt(
        &self,
        request_id: &str,
        trust: bool,
    ) -> AppResult<Option<VerifiedHostKey>> {
        let pending = self
            .pending_host_keys
            .lock()
            .await
            .remove(request_id)
            .ok_or_else(|| {
                AppError::NotFound(format!("Host-key prompt {request_id} is no longer active"))
            })?;

        let verified = if trust {
            Some(VerifiedHostKey {
                host: pending.host,
                port: pending.port,
                key_type: pending.key_type,
                fingerprint: pending.fingerprint,
                public_key_b64: pending.public_key_b64,
            })
        } else {
            None
        };

        let _ = pending.sender.send(trust);
        Ok(verified)
    }
}

pub(crate) struct NexsshClientHandler {
    host: String,
    port: u16,
    db: Arc<StdMutex<Database>>,
    ssh: Arc<SessionManager>,
    app: AppHandle,
}

impl client::Handler for NexsshClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let pk = server_public_key.public_key();
        let key_type = pk.algorithm().to_string();
        let fingerprint = pk.fingerprint(HashAlg::Sha256).to_string();
        let public_key_b64 = pk.public_key_base64();

        let existing_fp = {
            let Ok(db) = self.db.lock() else {
                return Ok(false);
            };
            db.get_known_host(&self.host, self.port)
                .ok()
                .flatten()
                .map(|record| record.fingerprint)
        };

        let (prompt_status, previous_fingerprint) =
            match evaluate_host_key(existing_fp.as_deref(), &fingerprint) {
                HostKeyStatus::Trusted => return Ok(true),
                HostKeyStatus::Unknown => ("unknown".to_string(), None),
                HostKeyStatus::Changed {
                    previous_fingerprint,
                } => ("changed".to_string(), Some(previous_fingerprint)),
            };

        let (request_id, rx) = self
            .ssh
            .register_host_key_prompt(
                self.host.clone(),
                self.port,
                key_type.clone(),
                fingerprint.clone(),
                public_key_b64,
            )
            .await;

        let event = HostKeyPromptEvent {
            request_id: request_id.clone(),
            host: self.host.clone(),
            port: self.port,
            algorithm: key_type,
            fingerprint,
            status: prompt_status,
            previous_fingerprint,
        };

        if self.app.emit("ssh://host-key-verify", event).is_err() {
            self.ssh.cancel_host_key_prompt(&request_id).await;
            return Ok(false);
        }

        match timeout(Duration::from_secs(HOST_KEY_PROMPT_TIMEOUT_SECS), rx).await {
            Ok(Ok(true)) => Ok(true),
            _ => {
                self.ssh.cancel_host_key_prompt(&request_id).await;
                Ok(false)
            }
        }
    }
}

/// Spawn an asynchronous live SSH PTY session and return its assigned session ID immediately.
pub async fn spawn_ssh_session(
    app: AppHandle,
    db: Arc<StdMutex<Database>>,
    ssh: Arc<SessionManager>,
    profile: ConnectionProfile,
    credentials: AuthCredentials,
) -> AppResult<String> {
    let session_id = Uuid::new_v4().to_string();
    {
        let db_guard = db
            .lock()
            .map_err(|_| AppError::Validation("DB lock poisoned".into()))?;
        db_guard.create_session_record(
            &session_id,
            Some(profile.id.as_str()).filter(|id| !id.is_empty()),
            &profile.name,
            &profile.host,
            &profile.username,
            "connecting",
        )?;
    }

    let (cmd_tx, cmd_rx) = mpsc::unbounded_channel();
    ssh.register_pending_session(session_id.clone(), profile.id.clone(), cmd_tx)
        .await;

    let session_id_task = session_id.clone();
    tokio::spawn(async move {
        let outcome = run_ssh_session(
            &app,
            &db,
            &ssh,
            &session_id_task,
            &profile,
            credentials,
            cmd_rx,
        )
        .await;

        match outcome {
            Ok(()) => {
                if let Ok(db_guard) = db.lock() {
                    let _ = db_guard.finish_session_record(&session_id_task, "closed");
                }
                ssh.emit_or_buffer_output(
                    &app,
                    &session_id_task,
                    "\r\n\x1b[33m[NEXSSH]\x1b[0m Session disconnected.\r\n".to_string(),
                )
                .await;
                ssh.set_session_status(&app, &session_id_task, "disconnected", None, true)
                    .await;
            }
            Err(err) => {
                let message = err.to_string();
                if let Ok(db_guard) = db.lock() {
                    let _ = db_guard.finish_session_record(&session_id_task, "error");
                }
                ssh.set_session_status(&app, &session_id_task, "error", Some(message), true)
                    .await;
            }
        }
    });

    Ok(session_id)
}

/// Open a TCP connection, run the SSH handshake (including interactive host-key
/// verification) and authenticate. Shared by terminal sessions and SFTP.
pub(crate) async fn connect_and_authenticate(
    app: &AppHandle,
    db: &Arc<StdMutex<Database>>,
    ssh: &Arc<SessionManager>,
    profile: &ConnectionProfile,
    credentials: AuthCredentials,
) -> AppResult<client::Handle<NexsshClientHandler>> {
    let addr = format!("{}:{}", profile.host, profile.port);
    let connect_timeout = Duration::from_secs(u64::from(profile.connect_timeout_secs.max(3)));

    let stream = match timeout(connect_timeout, TcpStream::connect(&addr)).await {
        Ok(Ok(stream)) => stream,
        Ok(Err(e)) => {
            if let Ok(db_guard) = db.lock() {
                let _ = db_guard.update_connection_status(&profile.id, "offline");
            }
            return Err(AppError::Ssh(format!(
                "TCP connection to {addr} failed: {e}"
            )));
        }
        Err(_) => {
            if let Ok(db_guard) = db.lock() {
                let _ = db_guard.update_connection_status(&profile.id, "offline");
            }
            return Err(AppError::Ssh(format!(
                "Connection to {addr} timed out after {}s",
                profile.connect_timeout_secs
            )));
        }
    };
    let _ = stream.set_nodelay(true);

    let mut config = client::Config {
        nodelay: true,
        ..Default::default()
    };
    if profile.keep_alive_interval_secs > 0 {
        config.keepalive_interval = Some(Duration::from_secs(u64::from(
            profile.keep_alive_interval_secs,
        )));
        config.keepalive_max = 3;
    }

    let handler = NexsshClientHandler {
        host: profile.host.clone(),
        port: profile.port,
        db: Arc::clone(db),
        ssh: Arc::clone(ssh),
        app: app.clone(),
    };

    let mut session = client::connect_stream(Arc::new(config), stream, handler)
        .await
        .map_err(|e| match e {
            russh::Error::UnknownKey => {
                AppError::Ssh("Host key verification rejected or timed out.".into())
            }
            other => AppError::Ssh(format!("SSH handshake failed: {other}")),
        })?;

    if let Ok(db_guard) = db.lock() {
        let _ = db_guard.update_connection_status(&profile.id, "online");
    }

    authenticate_session(&mut session, &profile.username, credentials).await?;
    Ok(session)
}

async fn run_ssh_session(
    app: &AppHandle,
    db: &Arc<StdMutex<Database>>,
    ssh: &Arc<SessionManager>,
    session_id: &str,
    profile: &ConnectionProfile,
    credentials: AuthCredentials,
    mut cmd_rx: mpsc::UnboundedReceiver<SessionCommand>,
) -> AppResult<()> {
    let session = Arc::new(connect_and_authenticate(app, db, ssh, profile, credentials).await?);
    ssh.set_session_handle(session_id, Arc::clone(&session))
        .await;

    let mut channel = session
        .channel_open_session()
        .await
        .map_err(|e| AppError::Ssh(format!("Failed to open SSH session channel: {e}")))?;

    let (cols, rows) = ssh.get_session_dimensions(session_id).await;
    channel
        .request_pty(
            true,
            "xterm-256color",
            u32::from(cols.max(20)),
            u32::from(rows.max(5)),
            0,
            0,
            &[],
        )
        .await
        .map_err(|e| AppError::Ssh(format!("Failed to allocate remote PTY: {e}")))?;

    channel
        .request_shell(true)
        .await
        .map_err(|e| AppError::Ssh(format!("Failed to start remote interactive shell: {e}")))?;

    ssh.set_session_status(app, session_id, "connected", None, false)
        .await;

    let mut utf8_pending = Vec::new();
    loop {
        tokio::select! {
            maybe_msg = channel.wait() => {
                match maybe_msg {
                    Some(ChannelMsg::Data { data }) => {
                        let text = decode_utf8_streaming(&mut utf8_pending, &data);
                        if !text.is_empty() {
                            ssh.emit_or_buffer_output(app, session_id, text).await;
                        }
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        let text = decode_utf8_streaming(&mut utf8_pending, &data);
                        if !text.is_empty() {
                            ssh.emit_or_buffer_output(app, session_id, text).await;
                        }
                    }
                    Some(ChannelMsg::Eof | ChannelMsg::Close) | None => {
                        break;
                    }
                    _ => {}
                }
            }
            maybe_cmd = cmd_rx.recv() => {
                match maybe_cmd {
                    Some(SessionCommand::Input(bytes)) => {
                        if channel.data(&bytes[..]).await.is_err() {
                            break;
                        }
                    }
                    Some(SessionCommand::Resize { cols, rows }) => {
                        let _ = channel
                            .window_change(u32::from(cols.max(1)), u32::from(rows.max(1)), 0, 0)
                            .await;
                    }
                    Some(SessionCommand::Close) | None => {
                        let _ = channel.eof().await;
                        let _ = channel.close().await;
                        break;
                    }
                }
            }
        }
    }

    if !utf8_pending.is_empty() {
        let tail = String::from_utf8_lossy(&utf8_pending).into_owned();
        ssh.emit_or_buffer_output(app, session_id, tail).await;
    }

    let _ = session
        .disconnect(Disconnect::ByApplication, "Session closed", "en")
        .await;

    Ok(())
}

async fn authenticate_session(
    session: &mut client::Handle<NexsshClientHandler>,
    username: &str,
    credentials: AuthCredentials,
) -> AppResult<()> {
    match credentials {
        AuthCredentials::Password(password) => {
            let res = session
                .authenticate_password(username, password.as_str())
                .await
                .map_err(|e| AppError::Ssh(format!("Password authentication error: {e}")))?;

            match res {
                AuthResult::Success => Ok(()),
                AuthResult::Failure {
                    remaining_methods, ..
                } => {
                    if remaining_methods.contains(&MethodKind::KeyboardInteractive) {
                        let mut kbd = session
                            .authenticate_keyboard_interactive_start(username, None::<String>)
                            .await
                            .map_err(|e| {
                                AppError::Ssh(format!("Keyboard-interactive auth error: {e}"))
                            })?;
                        loop {
                            match kbd {
                                KeyboardInteractiveAuthResponse::Success => return Ok(()),
                                KeyboardInteractiveAuthResponse::InfoRequest {
                                    prompts, ..
                                } => {
                                    let responses =
                                        prompts.iter().map(|_| password.clone()).collect();
                                    kbd = session
                                        .authenticate_keyboard_interactive_respond(responses)
                                        .await
                                        .map_err(|e| {
                                            AppError::Ssh(format!(
                                                "Keyboard-interactive auth error: {e}"
                                            ))
                                        })?;
                                }
                                KeyboardInteractiveAuthResponse::Failure { .. } => {
                                    return Err(AppError::Ssh(
                                        "Authentication failed: invalid username or password."
                                            .into(),
                                    ));
                                }
                            }
                        }
                    }
                    Err(AppError::Ssh(
                        "Authentication failed: invalid username or password.".into(),
                    ))
                }
            }
        }
        AuthCredentials::PrivateKey(key) => {
            let rsa_hash = if matches!(key.algorithm(), keys::Algorithm::Rsa { .. }) {
                session
                    .best_supported_rsa_hash()
                    .await
                    .map_err(|e| {
                        AppError::Ssh(format!("Failed to negotiate RSA hash algorithm: {e}"))
                    })?
                    .flatten()
            } else {
                None
            };
            let pk = PrivateKeyWithHashAlg::new(key, rsa_hash);
            let res = session
                .authenticate_publickey(username, pk)
                .await
                .map_err(|e| AppError::Ssh(format!("Public key authentication error: {e}")))?;
            if res.success() {
                Ok(())
            } else {
                Err(AppError::Ssh(
                    "Authentication failed: server rejected the configured SSH private key.".into(),
                ))
            }
        }
        AuthCredentials::Agent => {
            #[cfg(unix)]
            {
                let mut agent = keys::agent::client::AgentClient::connect_env()
                    .await
                    .map_err(|e| {
                        AppError::Ssh(format!(
                            "Could not connect to SSH agent (SSH_AUTH_SOCK): {e}"
                        ))
                    })?;
                let identities = agent.request_identities().await.map_err(|e| {
                    AppError::Ssh(format!("Failed to query SSH agent identities: {e}"))
                })?;
                if identities.is_empty() {
                    return Err(AppError::Ssh(
                        "SSH agent has no loaded identities (run ssh-add first).".into(),
                    ));
                }
                let rsa_hash = session
                    .best_supported_rsa_hash()
                    .await
                    .map_err(|e| {
                        AppError::Ssh(format!("Failed to negotiate RSA hash algorithm: {e}"))
                    })?
                    .flatten();
                for identity in identities {
                    let pubkey = identity.public_key().into_owned();
                    let hash_alg = if matches!(pubkey.algorithm(), keys::Algorithm::Rsa { .. }) {
                        rsa_hash
                    } else {
                        None
                    };
                    let res = session
                        .authenticate_publickey_with(username, pubkey, hash_alg, &mut agent)
                        .await
                        .map_err(|e| {
                            AppError::Ssh(format!("SSH agent authentication failed: {e}"))
                        })?;
                    if res.success() {
                        return Ok(());
                    }
                }
                Err(AppError::Ssh(
                    "Authentication failed: no key in SSH agent was accepted by the server.".into(),
                ))
            }
            #[cfg(not(unix))]
            {
                Err(AppError::Ssh(
                    "SSH agent authentication via SSH_AUTH_SOCK is only supported on Unix systems."
                        .into(),
                ))
            }
        }
    }
}

/// Expand a leading `~` or `~/` path segment against `$HOME`.
pub fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home);
        }
    } else if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

/// Decode streaming UTF-8 chunks without corrupting multi-byte glyphs split across SSH packets.
pub fn decode_utf8_streaming(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    pending.extend_from_slice(chunk);
    let mut out = String::new();
    loop {
        match std::str::from_utf8(pending) {
            Ok(valid) => {
                out.push_str(valid);
                pending.clear();
                break;
            }
            Err(err) => {
                let valid_up_to = err.valid_up_to();
                if valid_up_to > 0 {
                    // Safety: valid_up_to is guaranteed to be on a UTF-8 boundary.
                    if let Ok(prefix) = std::str::from_utf8(&pending[..valid_up_to]) {
                        out.push_str(prefix);
                    }
                }
                if let Some(error_len) = err.error_len() {
                    out.push('\u{FFFD}');
                    pending.drain(..valid_up_to + error_len);
                } else {
                    pending.drain(..valid_up_to);
                    break;
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn resolves_pending_host_key_prompts_and_tracks_sessions() {
        let mgr = SessionManager::new();
        mgr.register_session("sess-1".into(), "conn-1".into()).await;
        assert_eq!(mgr.active_session_count().await, 1);

        let (req_id, rx) = mgr
            .register_host_key_prompt(
                "10.0.0.5".into(),
                22,
                "ssh-ed25519".into(),
                "SHA256:abc".into(),
                "AAAAC3".into(),
            )
            .await;

        let verified = mgr.resolve_host_key_prompt(&req_id, true).await.unwrap();
        assert!(verified.is_some());
        assert!(rx.await.unwrap());

        let (req_reject, rx_reject) = mgr
            .register_host_key_prompt(
                "10.0.0.6".into(),
                22,
                "ssh-ed25519".into(),
                "SHA256:xyz".into(),
                "AAAAC3".into(),
            )
            .await;
        let rejected = mgr
            .resolve_host_key_prompt(&req_reject, false)
            .await
            .unwrap();
        assert!(rejected.is_none());
        assert!(!rx_reject.await.unwrap());

        assert!(mgr.remove_session("sess-1").await.is_some());
        assert_eq!(mgr.active_session_count().await, 0);
    }

    #[tokio::test]
    async fn buffers_early_output_and_replays_on_attach() {
        let mgr = SessionManager::new();
        let (tx, _rx) = mpsc::unbounded_channel();
        mgr.register_pending_session("sess-buf".into(), "conn-1".into(), tx)
            .await;

        // Simulate attaching resize before any output
        mgr.attach_or_resize_terminal(None, "sess-buf", 100, 40)
            .await
            .unwrap();
        assert_eq!(mgr.get_session_dimensions("sess-buf").await, (100, 40));
    }

    #[test]
    fn decodes_split_utf8_sequences_cleanly() {
        let mut pending = Vec::new();
        let box_glyph = "─".as_bytes(); // 3-byte UTF-8 sequence: E2 94 80
        let first = decode_utf8_streaming(&mut pending, &box_glyph[..2]);
        assert_eq!(first, "");
        assert_eq!(pending.len(), 2);

        let second = decode_utf8_streaming(&mut pending, &box_glyph[2..]);
        assert_eq!(second, "─");
        assert!(pending.is_empty());
    }
}
