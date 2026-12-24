use std::path::Path;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::ssh_config::{validate_connection_input, validate_group_input, validate_tunnel_input};

const INITIAL_MIGRATION: &str = include_str!("../migrations/001_initial.sql");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerGroup {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub color: String,
    pub icon: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: String,
    pub secret_ref: Option<String>,
    pub ssh_key_id: Option<String>,
    pub identity_file: Option<String>,
    pub group_id: Option<String>,
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub connect_timeout_secs: u32,
    pub keep_alive_interval_secs: u32,
    pub ssh_options: String,
    pub notes: String,
    pub last_status: String,
    pub last_connected_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertConnectionPayload {
    pub id: Option<String>,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_method: String,
    pub password_or_passphrase: Option<String>,
    pub ssh_key_id: Option<String>,
    pub identity_file: Option<String>,
    pub group_id: Option<String>,
    pub tags: Vec<String>,
    pub is_favorite: bool,
    pub connect_timeout_secs: u32,
    pub keep_alive_interval_secs: u32,
    pub ssh_options: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub command: String,
    pub description: String,
    pub is_mutating: bool,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionHistoryRecord {
    pub id: String,
    pub connection_name: String,
    pub host: String,
    pub username: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_secs: Option<i64>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyRecord {
    pub id: String,
    pub name: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub public_key: String,
    pub description: String,
    pub has_passphrase: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSshKeyPayload {
    pub id: Option<String>,
    pub name: String,
    pub algorithm: String,
    pub fingerprint: String,
    pub public_key: String,
    pub private_key_pem: Option<String>,
    pub passphrase: Option<String>,
    pub description: String,
    pub has_passphrase: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyWithRef {
    pub record: SshKeyRecord,
    pub private_key_ref: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelProfile {
    pub id: String,
    pub connection_id: String,
    pub name: String,
    pub forwarding_type: String,
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    /// Start together with a session to its server.
    #[serde(default)]
    pub auto_start: bool,
    pub is_active: bool,
    /// Filled in from the running tunnels (see `tunnels.rs`).
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTunnelPayload {
    pub id: Option<String>,
    pub connection_id: String,
    pub name: String,
    pub forwarding_type: String,
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    #[serde(default)]
    pub auto_start: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCommandPayload {
    pub id: Option<String>,
    pub name: String,
    pub category: String,
    pub command: String,
    pub description: String,
    pub is_mutating: bool,
    pub is_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnippetItem {
    pub id: String,
    pub title: String,
    pub content: String,
    pub category: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSnippetPayload {
    pub id: Option<String>,
    pub title: String,
    pub content: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHostRecord {
    pub id: String,
    pub host: String,
    pub port: u16,
    pub key_type: String,
    pub fingerprint: String,
    pub public_key_b64: String,
    pub trusted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferRecord {
    pub id: String,
    pub connection_id: Option<String>,
    pub direction: String,
    pub local_path: String,
    pub remote_path: String,
    pub bytes_transferred: i64,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupData {
    pub groups: Vec<ServerGroup>,
    pub connections: Vec<ConnectionProfile>,
    pub ssh_keys: Vec<SshKeyWithRef>,
    pub tunnels: Vec<TunnelProfile>,
    pub commands: Vec<CommandItem>,
    pub snippets: Vec<SnippetItem>,
    pub known_hosts: Vec<KnownHostRecord>,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub accent_color: String,
    pub terminal_font_family: String,
    pub terminal_font_size: u16,
    pub terminal_scrollback: u32,
    pub default_ssh_port: u16,
    pub default_timeout_secs: u32,
    pub default_keep_alive_secs: u32,
    pub require_master_password: bool,
    /// Selecting terminal text copies it; right-click pastes (PuTTY-style).
    #[serde(default)]
    pub terminal_copy_on_select: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            accent_color: "#5865F2".into(),
            terminal_font_family: "JetBrains Mono, monospace".into(),
            terminal_font_size: 14,
            terminal_scrollback: 10000,
            default_ssh_port: 22,
            default_timeout_secs: 15,
            default_keep_alive_secs: 30,
            require_master_password: false,
            terminal_copy_on_select: false,
        }
    }
}

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| AppError::Validation(format!("Cannot create db directory: {e}")))?;
        }
        let conn = Connection::open(path)?;
        let db = Self { conn };
        db.migrate()?;
        Ok(db)
    }

    pub fn open_in_memory() -> AppResult<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self { conn };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> AppResult<()> {
        self.conn.execute_batch(INITIAL_MIGRATION)?;
        let has_auto_start: bool = self.conn.query_row(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('tunnels') WHERE name = 'auto_start'",
            [],
            |r| r.get(0),
        )?;
        if !has_auto_start {
            self.conn.execute_batch(
                "ALTER TABLE tunnels ADD COLUMN auto_start INTEGER NOT NULL DEFAULT 0",
            )?;
        }
        Ok(())
    }

    pub fn list_groups(&self) -> AppResult<Vec<ServerGroup>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, parent_id, color, icon, created_at FROM groups ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ServerGroup {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get(2)?,
                color: row.get(3)?,
                icon: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn create_group(
        &self,
        name: &str,
        parent_id: Option<String>,
        color: &str,
    ) -> AppResult<ServerGroup> {
        validate_group_input(name, color)?;
        let grp = ServerGroup {
            id: Uuid::new_v4().to_string(),
            name: name.trim().to_string(),
            parent_id,
            color: color.trim().to_string(),
            icon: "folder".into(),
            created_at: Utc::now().to_rfc3339(),
        };
        self.conn.execute(
            "INSERT INTO groups (id, name, parent_id, color, icon, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![grp.id, grp.name, grp.parent_id, grp.color, grp.icon, grp.created_at],
        )?;
        Ok(grp)
    }

    pub fn update_group(
        &self,
        id: &str,
        name: &str,
        parent_id: Option<String>,
        color: &str,
    ) -> AppResult<ServerGroup> {
        validate_group_input(name, color)?;
        let affected = self.conn.execute(
            "UPDATE groups SET name = ?2, parent_id = ?3, color = ?4 WHERE id = ?1",
            params![id, name.trim(), parent_id, color.trim()],
        )?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Group {id} not found")));
        }
        self.conn
            .query_row(
                "SELECT id, name, parent_id, color, icon, created_at FROM groups WHERE id = ?1",
                [id],
                |row| {
                    Ok(ServerGroup {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        parent_id: row.get(2)?,
                        color: row.get(3)?,
                        icon: row.get(4)?,
                        created_at: row.get(5)?,
                    })
                },
            )
            .map_err(AppError::from)
    }

    pub fn delete_group(&self, id: &str) -> AppResult<()> {
        let affected = self
            .conn
            .execute("DELETE FROM groups WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Group {id} not found")));
        }
        Ok(())
    }

    fn fetch_tags_for(&self, connection_id: &str) -> AppResult<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT t.name FROM tags t INNER JOIN connection_tags ct ON ct.tag_id = t.id WHERE ct.connection_id = ?1 ORDER BY t.name ASC",
        )?;
        let rows = stmt.query_map([connection_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn list_connections(&self) -> AppResult<Vec<ConnectionProfile>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, host, port, username, auth_method, secret_ref, ssh_key_id, identity_file,
                    group_id, is_favorite, connect_timeout_secs, keep_alive_interval_secs, ssh_options,
                    notes, last_status, last_connected_at, created_at, updated_at
             FROM connections ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let id: String = row.get(0)?;
            Ok(ConnectionProfile {
                id,
                name: row.get(1)?,
                host: row.get(2)?,
                port: row.get(3)?,
                username: row.get(4)?,
                auth_method: row.get(5)?,
                secret_ref: row.get(6)?,
                ssh_key_id: row.get(7)?,
                identity_file: row.get(8)?,
                group_id: row.get(9)?,
                tags: Vec::new(),
                is_favorite: row.get::<_, i64>(10)? != 0,
                connect_timeout_secs: row.get(11)?,
                keep_alive_interval_secs: row.get(12)?,
                ssh_options: row.get(13)?,
                notes: row.get(14)?,
                last_status: row.get(15)?,
                last_connected_at: row.get(16)?,
                created_at: row.get(17)?,
                updated_at: row.get(18)?,
            })
        })?;
        let mut out = rows.collect::<Result<Vec<_>, _>>()?;
        for item in &mut out {
            item.tags = self.fetch_tags_for(&item.id)?;
        }
        Ok(out)
    }

    pub fn get_connection(&self, id: &str) -> AppResult<ConnectionProfile> {
        let list = self.list_connections()?;
        list.into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| AppError::NotFound(format!("Connection {id} not found")))
    }

    pub fn save_connection(
        &mut self,
        payload: &UpsertConnectionPayload,
        secret_ref: Option<String>,
    ) -> AppResult<ConnectionProfile> {
        validate_connection_input(
            &payload.name,
            &payload.host,
            payload.port,
            &payload.username,
            &payload.auth_method,
        )?;

        let now = Utc::now().to_rfc3339();
        let id = payload
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let tx = self.conn.transaction()?;
        let existing_created: Option<String> = tx
            .query_row(
                "SELECT created_at FROM connections WHERE id = ?1",
                [&id],
                |r| r.get(0),
            )
            .optional()?;

        let created_at = existing_created.unwrap_or_else(|| now.clone());

        tx.execute(
            "INSERT INTO connections (
                id, name, host, port, username, auth_method, secret_ref, ssh_key_id, identity_file,
                group_id, is_favorite, connect_timeout_secs, keep_alive_interval_secs, ssh_options,
                notes, last_status, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'unknown', ?16, ?17)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                host = excluded.host,
                port = excluded.port,
                username = excluded.username,
                auth_method = excluded.auth_method,
                secret_ref = COALESCE(excluded.secret_ref, connections.secret_ref),
                ssh_key_id = excluded.ssh_key_id,
                identity_file = excluded.identity_file,
                group_id = excluded.group_id,
                is_favorite = excluded.is_favorite,
                connect_timeout_secs = excluded.connect_timeout_secs,
                keep_alive_interval_secs = excluded.keep_alive_interval_secs,
                ssh_options = excluded.ssh_options,
                notes = excluded.notes,
                updated_at = excluded.updated_at",
            params![
                id,
                payload.name.trim(),
                payload.host.trim(),
                payload.port,
                payload.username.trim(),
                payload.auth_method,
                secret_ref,
                payload.ssh_key_id,
                payload.identity_file,
                payload.group_id,
                if payload.is_favorite { 1 } else { 0 },
                payload.connect_timeout_secs,
                payload.keep_alive_interval_secs,
                payload.ssh_options,
                payload.notes,
                created_at,
                now
            ],
        )?;

        tx.execute(
            "DELETE FROM connection_tags WHERE connection_id = ?1",
            [&id],
        )?;
        for tag_name in &payload.tags {
            let trimmed = tag_name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let tag_id: String = match tx
                .query_row("SELECT id FROM tags WHERE name = ?1", [trimmed], |r| {
                    r.get(0)
                })
                .optional()?
            {
                Some(existing) => existing,
                None => {
                    let tid = Uuid::new_v4().to_string();
                    tx.execute(
                        "INSERT INTO tags (id, name) VALUES (?1, ?2)",
                        params![tid, trimmed],
                    )?;
                    tid
                }
            };
            tx.execute(
                "INSERT OR IGNORE INTO connection_tags (connection_id, tag_id) VALUES (?1, ?2)",
                params![id, tag_id],
            )?;
        }
        tx.commit()?;
        self.get_connection(&id)
    }

    pub fn delete_connection(&self, id: &str) -> AppResult<Option<String>> {
        let secret_ref: Option<String> = self
            .conn
            .query_row(
                "SELECT secret_ref FROM connections WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        let affected = self
            .conn
            .execute("DELETE FROM connections WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Connection {id} not found")));
        }
        Ok(secret_ref)
    }

    pub fn toggle_favorite(&self, id: &str) -> AppResult<ConnectionProfile> {
        let affected = self.conn.execute(
            "UPDATE connections SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END, updated_at = ?2 WHERE id = ?1",
            params![id, Utc::now().to_rfc3339()],
        )?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Connection {id} not found")));
        }
        self.get_connection(id)
    }

    pub fn get_connection_secret_ref(&self, id: &str) -> AppResult<Option<String>> {
        self.conn
            .query_row(
                "SELECT secret_ref FROM connections WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .optional()
            .map(Option::flatten)
            .map_err(AppError::from)
    }

    pub fn update_connection_status(&self, id: &str, status: &str) -> AppResult<()> {
        if status == "online" {
            self.conn.execute(
                "UPDATE connections SET last_status = ?2, last_connected_at = ?3 WHERE id = ?1",
                params![id, status, Utc::now().to_rfc3339()],
            )?;
        } else {
            self.conn.execute(
                "UPDATE connections SET last_status = ?2 WHERE id = ?1",
                params![id, status],
            )?;
        }
        Ok(())
    }

    pub fn list_commands(&self) -> AppResult<Vec<CommandItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, category, command, description, is_mutating, is_favorite FROM commands ORDER BY category ASC, name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(CommandItem {
                id: row.get(0)?,
                name: row.get(1)?,
                category: row.get(2)?,
                command: row.get(3)?,
                description: row.get(4)?,
                is_mutating: row.get::<_, i64>(5)? != 0,
                is_favorite: row.get::<_, i64>(6)? != 0,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn save_command(&self, payload: &UpsertCommandPayload) -> AppResult<CommandItem> {
        if payload.name.trim().is_empty() || payload.command.trim().is_empty() {
            return Err(AppError::Validation(
                "Command name and command body are required".into(),
            ));
        }
        let id = payload
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let category = if payload.category.trim().is_empty() {
            "CUSTOM".to_string()
        } else {
            payload.category.trim().to_uppercase()
        };
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO commands (id, name, category, command, description, is_mutating, is_favorite, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                category = excluded.category,
                command = excluded.command,
                description = excluded.description,
                is_mutating = excluded.is_mutating,
                is_favorite = excluded.is_favorite",
            params![
                id,
                payload.name.trim(),
                category,
                payload.command.trim(),
                payload.description.trim(),
                if payload.is_mutating { 1 } else { 0 },
                if payload.is_favorite { 1 } else { 0 },
                now
            ],
        )?;
        Ok(CommandItem {
            id,
            name: payload.name.trim().to_string(),
            category,
            command: payload.command.trim().to_string(),
            description: payload.description.trim().to_string(),
            is_mutating: payload.is_mutating,
            is_favorite: payload.is_favorite,
        })
    }

    pub fn toggle_command_favorite(&self, id: &str) -> AppResult<CommandItem> {
        let affected = self.conn.execute(
            "UPDATE commands SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END WHERE id = ?1",
            [id],
        )?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Command {id} not found")));
        }
        self.conn
            .query_row(
                "SELECT id, name, category, command, description, is_mutating, is_favorite FROM commands WHERE id = ?1",
                [id],
                |row| {
                    Ok(CommandItem {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        category: row.get(2)?,
                        command: row.get(3)?,
                        description: row.get(4)?,
                        is_mutating: row.get::<_, i64>(5)? != 0,
                        is_favorite: row.get::<_, i64>(6)? != 0,
                    })
                },
            )
            .map_err(AppError::from)
    }

    pub fn delete_command(&self, id: &str) -> AppResult<()> {
        let affected = self
            .conn
            .execute("DELETE FROM commands WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Command {id} not found")));
        }
        Ok(())
    }

    pub fn list_snippets(&self) -> AppResult<Vec<SnippetItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, content, category, created_at FROM snippets ORDER BY category ASC, title ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SnippetItem {
                id: row.get(0)?,
                title: row.get(1)?,
                content: row.get(2)?,
                category: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn save_snippet(&self, payload: &UpsertSnippetPayload) -> AppResult<SnippetItem> {
        if payload.title.trim().is_empty() || payload.content.trim().is_empty() {
            return Err(AppError::Validation(
                "Snippet title and content are required".into(),
            ));
        }
        let id = payload
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let category = if payload.category.trim().is_empty() {
            "GENERAL".to_string()
        } else {
            payload.category.trim().to_uppercase()
        };
        let created_at = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO snippets (id, title, content, category, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                content = excluded.content,
                category = excluded.category",
            params![
                id,
                payload.title.trim(),
                payload.content,
                category,
                created_at
            ],
        )?;
        self.conn
            .query_row(
                "SELECT id, title, content, category, created_at FROM snippets WHERE id = ?1",
                [&id],
                |row| {
                    Ok(SnippetItem {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        content: row.get(2)?,
                        category: row.get(3)?,
                        created_at: row.get(4)?,
                    })
                },
            )
            .map_err(AppError::from)
    }

    pub fn delete_snippet(&self, id: &str) -> AppResult<()> {
        let affected = self
            .conn
            .execute("DELETE FROM snippets WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Snippet {id} not found")));
        }
        Ok(())
    }

    pub fn list_ssh_keys(&self) -> AppResult<Vec<SshKeyRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, algorithm, fingerprint, public_key, description, has_passphrase, created_at FROM ssh_keys ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SshKeyRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                algorithm: row.get(2)?,
                fingerprint: row.get(3)?,
                public_key: row.get(4)?,
                description: row.get(5)?,
                has_passphrase: row.get::<_, i64>(6)? != 0,
                created_at: row.get(7)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn get_ssh_key_with_ref(&self, id: &str) -> AppResult<SshKeyWithRef> {
        self.conn
            .query_row(
                "SELECT id, name, algorithm, fingerprint, public_key, description, has_passphrase, created_at, private_key_ref
                 FROM ssh_keys WHERE id = ?1",
                [id],
                |row| {
                    Ok(SshKeyWithRef {
                        record: SshKeyRecord {
                            id: row.get(0)?,
                            name: row.get(1)?,
                            algorithm: row.get(2)?,
                            fingerprint: row.get(3)?,
                            public_key: row.get(4)?,
                            description: row.get(5)?,
                            has_passphrase: row.get::<_, i64>(6)? != 0,
                            created_at: row.get(7)?,
                        },
                        private_key_ref: row.get(8)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("SSH key {id} not found")))
    }

    pub fn save_ssh_key(
        &self,
        payload: &UpsertSshKeyPayload,
        private_key_ref: &str,
    ) -> AppResult<SshKeyRecord> {
        if payload.name.trim().is_empty() {
            return Err(AppError::Validation("SSH key name cannot be empty".into()));
        }
        if !matches!(payload.algorithm.as_str(), "ed25519" | "rsa") {
            return Err(AppError::Validation(format!(
                "Unsupported SSH key algorithm: {}",
                payload.algorithm
            )));
        }
        if payload.fingerprint.trim().is_empty() || payload.public_key.trim().is_empty() {
            return Err(AppError::Validation(
                "SSH key fingerprint and public key are required".into(),
            ));
        }

        let id = payload
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let created_at = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO ssh_keys (id, name, algorithm, fingerprint, public_key, private_key_ref, description, has_passphrase, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                algorithm = excluded.algorithm,
                fingerprint = excluded.fingerprint,
                public_key = excluded.public_key,
                private_key_ref = excluded.private_key_ref,
                description = excluded.description,
                has_passphrase = excluded.has_passphrase",
            params![
                id,
                payload.name.trim(),
                payload.algorithm,
                payload.fingerprint.trim(),
                payload.public_key.trim(),
                private_key_ref,
                payload.description.trim(),
                if payload.has_passphrase { 1 } else { 0 },
                created_at
            ],
        )?;
        Ok(self.get_ssh_key_with_ref(&id)?.record)
    }

    /// Make a saved session log in with a managed key.
    pub fn use_ssh_key(&self, connection_id: &str, key_id: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE connections SET auth_method = 'private_key', ssh_key_id = ?2, identity_file = NULL, updated_at = ?3
             WHERE id = ?1",
            params![connection_id, key_id, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn delete_ssh_key(&self, id: &str) -> AppResult<String> {
        let key = self.get_ssh_key_with_ref(id)?;
        self.conn
            .execute("DELETE FROM ssh_keys WHERE id = ?1", [id])?;
        Ok(key.private_key_ref)
    }

    pub fn list_tunnels(&self) -> AppResult<Vec<TunnelProfile>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, connection_id, name, forwarding_type, local_host, local_port, remote_host, remote_port, auto_start FROM tunnels ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TunnelProfile {
                id: row.get(0)?,
                connection_id: row.get(1)?,
                name: row.get(2)?,
                forwarding_type: row.get(3)?,
                local_host: row.get(4)?,
                local_port: row.get(5)?,
                remote_host: row.get(6)?,
                remote_port: row.get(7)?,
                auto_start: row.get::<_, i64>(8)? != 0,
                is_active: false,
                status: "stopped".into(),
                message: None,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn save_tunnel(&self, payload: &UpsertTunnelPayload) -> AppResult<TunnelProfile> {
        validate_tunnel_input(
            &payload.name,
            &payload.forwarding_type,
            &payload.local_host,
            payload.local_port,
            &payload.remote_host,
            payload.remote_port,
        )?;
        let id = payload
            .id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let created_at = Utc::now().to_rfc3339();
        let remote_host =
            if payload.forwarding_type == "dynamic" && payload.remote_host.trim().is_empty() {
                "127.0.0.1".to_string()
            } else {
                payload.remote_host.trim().to_string()
            };
        self.conn.execute(
            "INSERT INTO tunnels (id, connection_id, name, forwarding_type, local_host, local_port, remote_host, remote_port, created_at, auto_start)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                connection_id = excluded.connection_id,
                name = excluded.name,
                forwarding_type = excluded.forwarding_type,
                local_host = excluded.local_host,
                local_port = excluded.local_port,
                remote_host = excluded.remote_host,
                remote_port = excluded.remote_port,
                auto_start = excluded.auto_start",
            params![
                id,
                payload.connection_id,
                payload.name.trim(),
                payload.forwarding_type,
                payload.local_host.trim(),
                payload.local_port,
                remote_host,
                payload.remote_port,
                created_at,
                payload.auto_start
            ],
        )?;
        Ok(TunnelProfile {
            id,
            connection_id: payload.connection_id.clone(),
            name: payload.name.trim().to_string(),
            forwarding_type: payload.forwarding_type.clone(),
            local_host: payload.local_host.trim().to_string(),
            local_port: payload.local_port,
            remote_host,
            remote_port: payload.remote_port,
            auto_start: payload.auto_start,
            is_active: false,
            status: "stopped".into(),
            message: None,
        })
    }

    pub fn delete_tunnel(&self, id: &str) -> AppResult<()> {
        let affected = self
            .conn
            .execute("DELETE FROM tunnels WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Tunnel {id} not found")));
        }
        Ok(())
    }

    pub fn list_known_hosts(&self) -> AppResult<Vec<KnownHostRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, host, port, key_type, fingerprint, public_key_b64, trusted_at
             FROM known_hosts ORDER BY host ASC, port ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(KnownHostRecord {
                id: row.get(0)?,
                host: row.get(1)?,
                port: row.get(2)?,
                key_type: row.get(3)?,
                fingerprint: row.get(4)?,
                public_key_b64: row.get(5)?,
                trusted_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn get_known_host(&self, host: &str, port: u16) -> AppResult<Option<KnownHostRecord>> {
        self.conn
            .query_row(
                "SELECT id, host, port, key_type, fingerprint, public_key_b64, trusted_at
                 FROM known_hosts WHERE host = ?1 AND port = ?2",
                params![host, port],
                |row| {
                    Ok(KnownHostRecord {
                        id: row.get(0)?,
                        host: row.get(1)?,
                        port: row.get(2)?,
                        key_type: row.get(3)?,
                        fingerprint: row.get(4)?,
                        public_key_b64: row.get(5)?,
                        trusted_at: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(AppError::from)
    }

    pub fn upsert_known_host(
        &self,
        host: &str,
        port: u16,
        key_type: &str,
        fingerprint: &str,
        public_key_b64: &str,
    ) -> AppResult<KnownHostRecord> {
        let id = Uuid::new_v4().to_string();
        let trusted_at = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO known_hosts (id, host, port, key_type, fingerprint, public_key_b64, trusted_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(host, port) DO UPDATE SET
                key_type = excluded.key_type,
                fingerprint = excluded.fingerprint,
                public_key_b64 = excluded.public_key_b64,
                trusted_at = excluded.trusted_at",
            params![id, host, port, key_type, fingerprint, public_key_b64, trusted_at],
        )?;
        self.get_known_host(host, port)?
            .ok_or_else(|| AppError::Validation("Failed to read upserted known host".into()))
    }

    pub fn delete_known_host(&self, id: &str) -> AppResult<()> {
        let affected = self
            .conn
            .execute("DELETE FROM known_hosts WHERE id = ?1", [id])?;
        if affected == 0 {
            return Err(AppError::NotFound(format!("Known host {id} not found")));
        }
        Ok(())
    }

    pub fn create_session_record(
        &self,
        session_id: &str,
        connection_id: Option<&str>,
        connection_name: &str,
        host: &str,
        username: &str,
        status: &str,
    ) -> AppResult<()> {
        let started_at = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO sessions (id, connection_id, connection_name, host, username, started_at, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![session_id, connection_id, connection_name, host, username, started_at, status],
        )?;
        Ok(())
    }

    pub fn finish_session_record(&self, session_id: &str, status: &str) -> AppResult<()> {
        let started_raw: Option<String> = self
            .conn
            .query_row(
                "SELECT started_at FROM sessions WHERE id = ?1",
                [session_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(started_raw) = started_raw else {
            return Ok(());
        };
        let ended = Utc::now();
        let duration_secs = chrono::DateTime::parse_from_rfc3339(&started_raw)
            .ok()
            .map(|start| (ended - start.with_timezone(&Utc)).num_seconds().max(0));
        self.conn.execute(
            "UPDATE sessions SET ended_at = ?2, duration_secs = ?3, status = ?4 WHERE id = ?1",
            params![session_id, ended.to_rfc3339(), duration_secs, status],
        )?;
        Ok(())
    }

    pub fn list_history(&self) -> AppResult<Vec<SessionHistoryRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, connection_name, host, username, started_at, ended_at, duration_secs, status
             FROM sessions ORDER BY started_at DESC LIMIT 200",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(SessionHistoryRecord {
                id: row.get(0)?,
                connection_name: row.get(1)?,
                host: row.get(2)?,
                username: row.get(3)?,
                started_at: row.get(4)?,
                ended_at: row.get(5)?,
                duration_secs: row.get(6)?,
                status: row.get(7)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn clear_history(&self) -> AppResult<()> {
        self.conn.execute("DELETE FROM sessions", [])?;
        Ok(())
    }

    pub fn list_transfers(&self) -> AppResult<Vec<TransferRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, connection_id, direction, local_path, remote_path, bytes_transferred, status, started_at, finished_at
             FROM transfer_history ORDER BY started_at DESC LIMIT 200",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(TransferRecord {
                id: row.get(0)?,
                connection_id: row.get(1)?,
                direction: row.get(2)?,
                local_path: row.get(3)?,
                remote_path: row.get(4)?,
                bytes_transferred: row.get(5)?,
                status: row.get(6)?,
                started_at: row.get(7)?,
                finished_at: row.get(8)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn create_transfer(
        &self,
        connection_id: Option<&str>,
        direction: &str,
        local_path: &str,
        remote_path: &str,
    ) -> AppResult<TransferRecord> {
        if !matches!(direction, "upload" | "download") {
            return Err(AppError::Validation(format!(
                "Invalid transfer direction: {direction}"
            )));
        }
        let id = Uuid::new_v4().to_string();
        let started_at = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO transfer_history (id, connection_id, direction, local_path, remote_path, bytes_transferred, status, started_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, 'in_progress', ?6)",
            params![id, connection_id, direction, local_path, remote_path, started_at],
        )?;
        Ok(TransferRecord {
            id,
            connection_id: connection_id.map(str::to_string),
            direction: direction.to_string(),
            local_path: local_path.to_string(),
            remote_path: remote_path.to_string(),
            bytes_transferred: 0,
            status: "in_progress".to_string(),
            started_at,
            finished_at: None,
        })
    }

    pub fn finish_transfer(&self, id: &str, bytes_transferred: i64, status: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE transfer_history SET bytes_transferred = ?2, status = ?3, finished_at = ?4 WHERE id = ?1",
            params![id, bytes_transferred, status, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn get_settings(&self) -> AppResult<AppSettings> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'app_settings'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json)?),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn update_settings(&self, settings: &AppSettings) -> AppResult<AppSettings> {
        let json = serde_json::to_string(settings)?;
        self.conn.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES ('app_settings', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![json, Utc::now().to_rfc3339()],
        )?;
        Ok(settings.clone())
    }

    pub fn export_backup_data(&self) -> AppResult<BackupData> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, algorithm, fingerprint, public_key, description, has_passphrase, created_at, private_key_ref
             FROM ssh_keys ORDER BY name ASC",
        )?;
        let ssh_keys = stmt
            .query_map([], |row| {
                Ok(SshKeyWithRef {
                    record: SshKeyRecord {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        algorithm: row.get(2)?,
                        fingerprint: row.get(3)?,
                        public_key: row.get(4)?,
                        description: row.get(5)?,
                        has_passphrase: row.get::<_, i64>(6)? != 0,
                        created_at: row.get(7)?,
                    },
                    private_key_ref: row.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(BackupData {
            groups: self.list_groups()?,
            connections: self.list_connections()?,
            ssh_keys,
            tunnels: self.list_tunnels()?,
            commands: self.list_commands()?,
            snippets: self.list_snippets()?,
            known_hosts: self.list_known_hosts()?,
            settings: self.get_settings()?,
        })
    }

    pub fn import_backup_data(&mut self, data: &BackupData) -> AppResult<()> {
        let settings_json = serde_json::to_string(&data.settings)?;
        let now = Utc::now().to_rfc3339();
        let tx = self.conn.transaction()?;

        for g in &data.groups {
            tx.execute(
                "INSERT INTO groups (id, name, parent_id, color, icon, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id, color = excluded.color",
                params![g.id, g.name, g.parent_id, g.color, g.icon, g.created_at],
            )?;
        }

        for k in &data.ssh_keys {
            tx.execute(
                "INSERT INTO ssh_keys (id, name, algorithm, fingerprint, public_key, private_key_ref, description, has_passphrase, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, private_key_ref = excluded.private_key_ref",
                params![
                    k.record.id,
                    k.record.name,
                    k.record.algorithm,
                    k.record.fingerprint,
                    k.record.public_key,
                    k.private_key_ref,
                    k.record.description,
                    if k.record.has_passphrase { 1 } else { 0 },
                    k.record.created_at
                ],
            )?;
        }

        for c in &data.connections {
            tx.execute(
                "INSERT INTO connections (
                    id, name, host, port, username, auth_method, secret_ref, ssh_key_id, identity_file,
                    group_id, is_favorite, connect_timeout_secs, keep_alive_interval_secs, ssh_options,
                    notes, last_status, last_connected_at, created_at, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
                 ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    host = excluded.host,
                    port = excluded.port,
                    username = excluded.username,
                    auth_method = excluded.auth_method,
                    secret_ref = COALESCE(excluded.secret_ref, connections.secret_ref),
                    ssh_key_id = excluded.ssh_key_id,
                    identity_file = excluded.identity_file,
                    group_id = excluded.group_id,
                    is_favorite = excluded.is_favorite,
                    connect_timeout_secs = excluded.connect_timeout_secs,
                    keep_alive_interval_secs = excluded.keep_alive_interval_secs,
                    ssh_options = excluded.ssh_options,
                    notes = excluded.notes,
                    updated_at = excluded.updated_at",
                params![
                    c.id,
                    c.name,
                    c.host,
                    c.port,
                    c.username,
                    c.auth_method,
                    c.secret_ref,
                    c.ssh_key_id,
                    c.identity_file,
                    c.group_id,
                    if c.is_favorite { 1 } else { 0 },
                    c.connect_timeout_secs,
                    c.keep_alive_interval_secs,
                    c.ssh_options,
                    c.notes,
                    c.last_status,
                    c.last_connected_at,
                    c.created_at,
                    c.updated_at
                ],
            )?;

            tx.execute(
                "DELETE FROM connection_tags WHERE connection_id = ?1",
                [&c.id],
            )?;
            for tag_name in &c.tags {
                let trimmed = tag_name.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let tag_id: String = match tx
                    .query_row("SELECT id FROM tags WHERE name = ?1", [trimmed], |r| {
                        r.get(0)
                    })
                    .optional()?
                {
                    Some(existing) => existing,
                    None => {
                        let tid = Uuid::new_v4().to_string();
                        tx.execute(
                            "INSERT INTO tags (id, name) VALUES (?1, ?2)",
                            params![tid, trimmed],
                        )?;
                        tid
                    }
                };
                tx.execute(
                    "INSERT OR IGNORE INTO connection_tags (connection_id, tag_id) VALUES (?1, ?2)",
                    params![c.id, tag_id],
                )?;
            }
        }

        for t in &data.tunnels {
            tx.execute(
                "INSERT INTO tunnels (id, connection_id, name, forwarding_type, local_host, local_port, remote_host, remote_port, created_at, auto_start)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, local_port = excluded.local_port, remote_port = excluded.remote_port, auto_start = excluded.auto_start",
                params![
                    t.id,
                    t.connection_id,
                    t.name,
                    t.forwarding_type,
                    t.local_host,
                    t.local_port,
                    t.remote_host,
                    t.remote_port,
                    now,
                    t.auto_start
                ],
            )?;
        }

        for cmd in &data.commands {
            tx.execute(
                "INSERT INTO commands (id, name, category, command, description, is_mutating, is_favorite, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, command = excluded.command, is_favorite = excluded.is_favorite",
                params![
                    cmd.id,
                    cmd.name,
                    cmd.category,
                    cmd.command,
                    cmd.description,
                    if cmd.is_mutating { 1 } else { 0 },
                    if cmd.is_favorite { 1 } else { 0 },
                    now
                ],
            )?;
        }

        for snip in &data.snippets {
            tx.execute(
                "INSERT INTO snippets (id, title, content, category, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content, category = excluded.category",
                params![snip.id, snip.title, snip.content, snip.category, snip.created_at],
            )?;
        }

        for kh in &data.known_hosts {
            tx.execute(
                "INSERT INTO known_hosts (id, host, port, key_type, fingerprint, public_key_b64, trusted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(host, port) DO UPDATE SET fingerprint = excluded.fingerprint, public_key_b64 = excluded.public_key_b64",
                params![kh.id, kh.host, kh.port, kh.key_type, kh.fingerprint, kh.public_key_b64, kh.trusted_at],
            )?;
        }

        tx.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES ('app_settings', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![settings_json, now],
        )?;

        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crud_connections_tags_and_settings() {
        let mut db = Database::open_in_memory().unwrap();
        let grp = db.create_group("Production", None, "#5865F2").unwrap();

        let saved = db
            .save_connection(
                &UpsertConnectionPayload {
                    id: None,
                    name: "Prod Web 01".into(),
                    host: "10.0.1.10".into(),
                    port: 22,
                    username: "ubuntu".into(),
                    auth_method: "private_key".into(),
                    password_or_passphrase: None,
                    ssh_key_id: None,
                    identity_file: Some("~/.ssh/id_ed25519".into()),
                    group_id: Some(grp.id.clone()),
                    tags: vec!["prod".into(), "nginx".into()],
                    is_favorite: true,
                    connect_timeout_secs: 15,
                    keep_alive_interval_secs: 30,
                    ssh_options: String::new(),
                    notes: "Primary gateway".into(),
                },
                Some("secret-ref-uuid".into()),
            )
            .unwrap();

        assert_eq!(saved.tags, vec!["nginx", "prod"]);
        assert_eq!(saved.secret_ref.as_deref(), Some("secret-ref-uuid"));

        let toggled = db.toggle_favorite(&saved.id).unwrap();
        assert!(!toggled.is_favorite);

        let custom_settings = AppSettings {
            terminal_font_size: 16,
            ..AppSettings::default()
        };
        db.update_settings(&custom_settings).unwrap();
        assert_eq!(db.get_settings().unwrap().terminal_font_size, 16);
    }

    #[test]
    fn crud_known_hosts_tunnels_commands_snippets_and_backup() {
        let mut db = Database::open_in_memory().unwrap();
        let grp = db.create_group("Staging", None, "#00C2FF").unwrap();
        let conn = db
            .save_connection(
                &UpsertConnectionPayload {
                    id: None,
                    name: "Stage API".into(),
                    host: "10.0.2.20".into(),
                    port: 22,
                    username: "deploy".into(),
                    auth_method: "agent".into(),
                    password_or_passphrase: None,
                    ssh_key_id: None,
                    identity_file: None,
                    group_id: Some(grp.id.clone()),
                    tags: vec!["api".into()],
                    is_favorite: false,
                    connect_timeout_secs: 15,
                    keep_alive_interval_secs: 30,
                    ssh_options: String::new(),
                    notes: String::new(),
                },
                None,
            )
            .unwrap();

        let kh = db
            .upsert_known_host("10.0.2.20", 22, "ssh-ed25519", "SHA256:testfp", "AAAAC3Nza")
            .unwrap();
        assert_eq!(kh.fingerprint, "SHA256:testfp");
        assert!(db.get_known_host("10.0.2.20", 22).unwrap().is_some());

        let tunnel = db
            .save_tunnel(&UpsertTunnelPayload {
                id: None,
                connection_id: conn.id.clone(),
                name: "Stage DB".into(),
                forwarding_type: "local".into(),
                local_host: "127.0.0.1".into(),
                local_port: 15432,
                remote_host: "127.0.0.1".into(),
                remote_port: 5432,
                auto_start: true,
            })
            .unwrap();
        assert_eq!(db.list_tunnels().unwrap().len(), 1);

        let cmd = db
            .save_command(&UpsertCommandPayload {
                id: None,
                name: "Nginx Reload".into(),
                category: "SERVICES".into(),
                command: "sudo systemctl reload nginx".into(),
                description: "Reload nginx config".into(),
                is_mutating: true,
                is_favorite: false,
            })
            .unwrap();
        assert!(cmd.is_mutating);

        let snip = db
            .save_snippet(&UpsertSnippetPayload {
                id: None,
                title: "Tail syslog".into(),
                content: "journalctl -f -n 100".into(),
                category: "LOGS".into(),
            })
            .unwrap();
        assert_eq!(snip.category, "LOGS");

        let backup = db.export_backup_data().unwrap();
        assert_eq!(backup.connections.len(), 1);
        assert_eq!(backup.tunnels.len(), 1);

        let mut restored_db = Database::open_in_memory().unwrap();
        restored_db.import_backup_data(&backup).unwrap();
        assert_eq!(restored_db.list_connections().unwrap().len(), 1);
        assert_eq!(restored_db.list_tunnels().unwrap().len(), 1);
        assert_eq!(restored_db.list_snippets().unwrap().len(), 1);
        assert_eq!(restored_db.list_known_hosts().unwrap().len(), 1);

        db.delete_tunnel(&tunnel.id).unwrap();
        assert_eq!(db.list_tunnels().unwrap().len(), 0);
    }
}
