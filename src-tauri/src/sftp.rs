//! Remote file management over SFTP.
//!
//! Each saved connection gets its own dedicated SSH connection running the `sftp`
//! subsystem (separate from interactive terminal sessions). It goes through the same
//! handshake, host-key verification and authentication as terminals, and is cached
//! so browsing stays fast; a dead connection is dropped and re-opened on next use.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use russh::client;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::fs::Metadata;
use russh_sftp::client::SftpSession;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;

use crate::db::{ConnectionProfile, Database};
use crate::error::{AppError, AppResult};
use crate::ssh_engine::{
    connect_and_authenticate, AuthCredentials, NexsshClientHandler, SessionManager,
};

const COPY_CHUNK: usize = 256 * 1024;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(120);

/// One authenticated SSH connection with an open SFTP subsystem channel.
pub struct SftpConnection {
    ssh: client::Handle<NexsshClientHandler>,
    pub sftp: SftpSession,
}

impl SftpConnection {
    fn is_alive(&self) -> bool {
        !self.ssh.is_closed()
    }
}

/// Cache of open SFTP connections, keyed by connection profile id.
#[derive(Default)]
pub struct SftpManager {
    conns: Mutex<HashMap<String, Arc<SftpConnection>>>,
}

impl SftpManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// Return the cached live connection, or open a new one with `credentials`.
    pub async fn get_or_connect(
        &self,
        app: &AppHandle,
        db: &Arc<StdMutex<Database>>,
        ssh: &Arc<SessionManager>,
        profile: &ConnectionProfile,
        credentials: impl FnOnce() -> AppResult<AuthCredentials>,
    ) -> AppResult<Arc<SftpConnection>> {
        let mut conns = self.conns.lock().await;
        if let Some(conn) = conns.get(&profile.id) {
            if conn.is_alive() {
                return Ok(Arc::clone(conn));
            }
            conns.remove(&profile.id);
        }
        let conn = Arc::new(open_sftp(app, db, ssh, profile, credentials()?).await?);
        conns.insert(profile.id.clone(), Arc::clone(&conn));
        Ok(conn)
    }

    pub async fn cached(&self, connection_id: &str) -> Option<Arc<SftpConnection>> {
        let conns = self.conns.lock().await;
        conns
            .get(connection_id)
            .filter(|c| c.is_alive())
            .map(Arc::clone)
    }

    /// Drop a cached connection (closing it once no transfer still holds it).
    pub async fn evict(&self, connection_id: &str) {
        if let Some(conn) = self.conns.lock().await.remove(connection_id) {
            let _ = conn.sftp.close().await;
        }
    }

    pub async fn close_all(&self) {
        let drained: Vec<_> = self.conns.lock().await.drain().map(|(_, c)| c).collect();
        for conn in drained {
            let _ = conn.sftp.close().await;
        }
    }
}

async fn open_sftp(
    app: &AppHandle,
    db: &Arc<StdMutex<Database>>,
    ssh: &Arc<SessionManager>,
    profile: &ConnectionProfile,
    credentials: AuthCredentials,
) -> AppResult<SftpConnection> {
    let handle = connect_and_authenticate(app, db, ssh, profile, credentials).await?;
    let channel = handle
        .channel_open_session()
        .await
        .map_err(|e| AppError::Ssh(format!("Failed to open SFTP channel: {e}")))?;
    channel
        .request_subsystem(true, "sftp")
        .await
        .map_err(|e| AppError::Ssh(format!("Server refused the SFTP subsystem: {e}")))?;
    let sftp = SftpSession::new(channel.into_stream())
        .await
        .map_err(|e| AppError::Ssh(format!("SFTP handshake failed: {e}")))?;
    sftp.set_timeout(30);
    Ok(SftpConnection { ssh: handle, sftp })
}

/// True when the error means the connection itself is unusable (not a server-side
/// "no such file"/"permission denied" style status reply).
pub fn is_connection_error(err: &AppError) -> bool {
    matches!(err, AppError::Ssh(msg) if msg.starts_with(CONN_ERR_PREFIX))
}

const CONN_ERR_PREFIX: &str = "SFTP connection lost";

fn sftp_err(context: &str, err: SftpError) -> AppError {
    match err {
        SftpError::Status(status) => {
            let msg = if status.error_message.trim().is_empty() {
                format!("{:?}", status.status_code)
            } else {
                status.error_message
            };
            AppError::Ssh(format!("{context}: {msg}"))
        }
        other => AppError::Ssh(format!("{CONN_ERR_PREFIX} ({context}): {other}")),
    }
}

// ---------------------------------------------------------------------------
// Paths

pub fn join_remote(dir: &str, name: &str) -> String {
    if dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}/{name}")
    }
}

fn remote_parent(path: &str) -> Option<String> {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    match trimmed.rfind('/') {
        Some(0) => Some("/".into()),
        Some(idx) => Some(trimmed[..idx].to_string()),
        None => None,
    }
}

fn remote_name(path: &str) -> String {
    path.trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .to_string()
}

fn validate_name(name: &str) -> AppResult<&str> {
    let name = name.trim();
    if name.is_empty() || name == "." || name == ".." || name.contains('/') {
        return Err(AppError::Validation(format!("Invalid name: \"{name}\"")));
    }
    Ok(name)
}

// ---------------------------------------------------------------------------
// Browsing

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub modified_at: Option<String>,
    pub permissions: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDirectoryListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<RemoteFileEntry>,
}

fn format_mode(meta: &Metadata) -> String {
    meta.permissions
        .map(|p| format!("{:o}", p & 0o777))
        .unwrap_or_else(|| "-".into())
}

fn format_mtime(meta: &Metadata) -> Option<String> {
    meta.modified()
        .ok()
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339())
}

/// List a remote directory (empty path = the login user's home), folders first.
pub async fn list_dir(
    conn: &SftpConnection,
    path: &str,
    include_hidden: bool,
) -> AppResult<RemoteDirectoryListing> {
    let requested = if path.trim().is_empty() {
        "."
    } else {
        path.trim()
    };
    let current = conn
        .sftp
        .canonicalize(requested)
        .await
        .map_err(|e| sftp_err(&format!("Cannot open {requested}"), e))?;

    let read = conn
        .sftp
        .read_dir(current.as_str())
        .await
        .map_err(|e| sftp_err(&format!("Cannot list {current}"), e))?;

    let mut entries = Vec::new();
    for item in read {
        let name = item.file_name();
        if !include_hidden && name.starts_with('.') {
            continue;
        }
        let entry_path = join_remote(&current, &name);
        let lmeta = item.metadata();
        let is_symlink = lmeta.is_symlink();
        // Follow symlinks so linked folders open like folders.
        let meta = if is_symlink {
            conn.sftp
                .metadata(entry_path.as_str())
                .await
                .unwrap_or(lmeta)
        } else {
            lmeta
        };
        entries.push(RemoteFileEntry {
            is_dir: meta.is_dir(),
            size: meta.size.unwrap_or(0),
            modified_at: format_mtime(&meta),
            permissions: format_mode(&meta),
            name,
            path: entry_path,
            is_symlink,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(RemoteDirectoryListing {
        parent_path: remote_parent(&current),
        current_path: current,
        entries,
    })
}

pub async fn create_dir(conn: &SftpConnection, parent: &str, name: &str) -> AppResult<String> {
    let path = join_remote(parent, validate_name(name)?);
    conn.sftp
        .create_dir(path.as_str())
        .await
        .map_err(|e| sftp_err(&format!("Cannot create folder {path}"), e))?;
    Ok(path)
}

pub async fn rename(conn: &SftpConnection, old_path: &str, new_name: &str) -> AppResult<String> {
    let parent = remote_parent(old_path).unwrap_or_else(|| "/".into());
    let new_path = join_remote(&parent, validate_name(new_name)?);
    conn.sftp
        .rename(old_path, new_path.as_str())
        .await
        .map_err(|e| sftp_err(&format!("Cannot rename {old_path}"), e))?;
    Ok(new_path)
}

/// Delete a remote file, or a folder and everything inside it.
pub async fn delete(conn: &SftpConnection, path: &str) -> AppResult<()> {
    if path.trim().is_empty() || path.trim_end_matches('/').is_empty() {
        return Err(AppError::Validation(
            "Refusing to delete the remote root".into(),
        ));
    }
    let meta = conn
        .sftp
        .symlink_metadata(path)
        .await
        .map_err(|e| sftp_err(&format!("Cannot delete {path}"), e))?;
    if !meta.is_dir() {
        return conn
            .sftp
            .remove_file(path)
            .await
            .map_err(|e| sftp_err(&format!("Cannot delete {path}"), e));
    }

    // Depth-first: collect every folder, delete files as we go, then folders deepest first.
    let mut dirs = vec![path.to_string()];
    let mut stack = vec![path.to_string()];
    while let Some(dir) = stack.pop() {
        let read = conn
            .sftp
            .read_dir(dir.as_str())
            .await
            .map_err(|e| sftp_err(&format!("Cannot list {dir}"), e))?;
        for item in read {
            let child = join_remote(&dir, &item.file_name());
            // Symlinks are removed as links; never descend into them.
            if item.metadata().is_dir() && !item.metadata().is_symlink() {
                dirs.push(child.clone());
                stack.push(child);
            } else {
                conn.sftp
                    .remove_file(child.as_str())
                    .await
                    .map_err(|e| sftp_err(&format!("Cannot delete {child}"), e))?;
            }
        }
    }
    for dir in dirs.iter().rev() {
        conn.sftp
            .remove_dir(dir.as_str())
            .await
            .map_err(|e| sftp_err(&format!("Cannot delete folder {dir}"), e))?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Transfers

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressEvent {
    pub transfer_id: String,
    pub connection_id: String,
    pub direction: String,
    pub name: String,
    pub current_file: String,
    pub bytes_done: u64,
    pub bytes_total: u64,
}

pub struct Progress<'a> {
    app: &'a AppHandle,
    event: TransferProgressEvent,
    last_emit: Instant,
}

impl<'a> Progress<'a> {
    pub fn new(
        app: &'a AppHandle,
        transfer_id: &str,
        connection_id: &str,
        direction: &str,
        name: String,
    ) -> Self {
        Self {
            app,
            event: TransferProgressEvent {
                transfer_id: transfer_id.into(),
                connection_id: connection_id.into(),
                direction: direction.into(),
                name,
                current_file: String::new(),
                bytes_done: 0,
                bytes_total: 0,
            },
            last_emit: Instant::now() - PROGRESS_INTERVAL,
        }
    }

    pub fn bytes_done(&self) -> u64 {
        self.event.bytes_done
    }

    fn set_file(&mut self, name: &str) {
        self.event.current_file = name.to_string();
        self.emit(true);
    }

    fn add(&mut self, n: u64) {
        self.event.bytes_done += n;
        self.emit(false);
    }

    fn emit(&mut self, force: bool) {
        if force || self.last_emit.elapsed() >= PROGRESS_INTERVAL {
            self.last_emit = Instant::now();
            let _ = self.app.emit("sftp://progress", self.event.clone());
        }
    }

    pub fn finish(&mut self) {
        self.emit(true);
    }
}

/// Upload a local file or folder (recursively) into `remote_dir`.
/// Returns the remote path that was created.
pub async fn upload(
    conn: &SftpConnection,
    local_path: &Path,
    remote_dir: &str,
    progress: &mut Progress<'_>,
) -> AppResult<String> {
    let name = local_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .ok_or_else(|| AppError::Validation(format!("Cannot upload {}", local_path.display())))?;
    let remote_root = join_remote(remote_dir, &name);

    // Plan the whole tree first so progress knows the total size.
    let mut dirs: Vec<String> = Vec::new();
    let mut files: Vec<(PathBuf, String, u64)> = Vec::new();
    let meta = std::fs::metadata(local_path)?;
    if meta.is_dir() {
        let mut stack = vec![(local_path.to_path_buf(), remote_root.clone())];
        while let Some((local_dir, remote)) = stack.pop() {
            dirs.push(remote.clone());
            for item in std::fs::read_dir(&local_dir)? {
                let item = item?;
                let child_name = item.file_name().to_string_lossy().into_owned();
                let child_remote = join_remote(&remote, &child_name);
                let child_meta = std::fs::metadata(item.path())?;
                if child_meta.is_dir() {
                    stack.push((item.path(), child_remote));
                } else if child_meta.is_file() {
                    files.push((item.path(), child_remote, child_meta.len()));
                }
            }
        }
    } else {
        files.push((local_path.to_path_buf(), remote_root.clone(), meta.len()));
    }
    progress.event.bytes_total = files.iter().map(|f| f.2).sum();

    for dir in &dirs {
        let exists = conn.sftp.try_exists(dir.as_str()).await.unwrap_or(false);
        if !exists {
            conn.sftp
                .create_dir(dir.as_str())
                .await
                .map_err(|e| sftp_err(&format!("Cannot create folder {dir}"), e))?;
        }
    }

    let mut buf = vec![0u8; COPY_CHUNK];
    for (local, remote, _) in &files {
        progress.set_file(&remote_name(remote));
        let mut src = tokio::fs::File::open(local).await?;
        let mut dst = conn
            .sftp
            .create(remote.as_str())
            .await
            .map_err(|e| sftp_err(&format!("Cannot write {remote}"), e))?;
        loop {
            let n = src.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n])
                .await
                .map_err(|e| AppError::Ssh(format!("{CONN_ERR_PREFIX} (writing {remote}): {e}")))?;
            progress.add(n as u64);
        }
        dst.shutdown()
            .await
            .map_err(|e| AppError::Ssh(format!("Failed to finish writing {remote}: {e}")))?;
    }
    progress.finish();
    Ok(remote_root)
}

/// Download a remote file or folder (recursively) into `local_dir`.
/// Returns the local path that was created.
pub async fn download(
    conn: &SftpConnection,
    remote_path: &str,
    local_dir: &Path,
    progress: &mut Progress<'_>,
) -> AppResult<PathBuf> {
    let name = remote_name(remote_path);
    if name.is_empty() {
        return Err(AppError::Validation(format!(
            "Cannot download {remote_path}"
        )));
    }
    let local_root = local_dir.join(&name);

    let meta = conn
        .sftp
        .metadata(remote_path)
        .await
        .map_err(|e| sftp_err(&format!("Cannot read {remote_path}"), e))?;

    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut files: Vec<(String, PathBuf, u64)> = Vec::new();
    if meta.is_dir() {
        let mut stack = vec![(remote_path.to_string(), local_root.clone())];
        while let Some((remote, local)) = stack.pop() {
            dirs.push(local.clone());
            let read = conn
                .sftp
                .read_dir(remote.as_str())
                .await
                .map_err(|e| sftp_err(&format!("Cannot list {remote}"), e))?;
            for item in read {
                let child_name = item.file_name();
                let child_remote = join_remote(&remote, &child_name);
                let child_local = local.join(&child_name);
                let m = item.metadata();
                if m.is_dir() && !m.is_symlink() {
                    stack.push((child_remote, child_local));
                } else if m.is_symlink() {
                    // Follow file symlinks; skip linked folders to avoid loops.
                    if let Ok(target) = conn.sftp.metadata(child_remote.as_str()).await {
                        if !target.is_dir() {
                            files.push((child_remote, child_local, target.size.unwrap_or(0)));
                        }
                    }
                } else {
                    files.push((child_remote, child_local, m.size.unwrap_or(0)));
                }
            }
        }
    } else {
        files.push((
            remote_path.to_string(),
            local_root.clone(),
            meta.size.unwrap_or(0),
        ));
    }
    progress.event.bytes_total = files.iter().map(|f| f.2).sum();

    for dir in &dirs {
        tokio::fs::create_dir_all(dir).await?;
    }

    let mut buf = vec![0u8; COPY_CHUNK];
    for (remote, local, _) in &files {
        progress.set_file(&remote_name(remote));
        let mut src = conn
            .sftp
            .open(remote.as_str())
            .await
            .map_err(|e| sftp_err(&format!("Cannot read {remote}"), e))?;
        let mut dst = tokio::fs::File::create(local).await?;
        loop {
            let n = src
                .read(&mut buf)
                .await
                .map_err(|e| AppError::Ssh(format!("{CONN_ERR_PREFIX} (reading {remote}): {e}")))?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n]).await?;
            progress.add(n as u64);
        }
        dst.flush().await?;
    }
    progress.finish();
    Ok(local_root)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_path_helpers() {
        assert_eq!(join_remote("/", "etc"), "/etc");
        assert_eq!(join_remote("/home/u", "a.txt"), "/home/u/a.txt");
        assert_eq!(remote_parent("/"), None);
        assert_eq!(remote_parent("/etc"), Some("/".into()));
        assert_eq!(remote_parent("/home/u/"), Some("/home".into()));
        assert_eq!(remote_name("/home/u/a.txt"), "a.txt");
        assert_eq!(remote_name("/home/u/"), "u");
        assert!(validate_name("ok.txt").is_ok());
        assert!(validate_name("../x").is_err());
        assert!(validate_name("..").is_err());
        assert!(validate_name("  ").is_err());
    }
}
