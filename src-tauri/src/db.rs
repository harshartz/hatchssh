use std::path::Path;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::ssh_config::validate_connection_input;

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
pub struct TunnelProfile {
    pub id: String,
    pub connection_id: String,
    pub name: String,
    pub forwarding_type: String,
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub is_active: bool,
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
        if name.trim().is_empty() {
            return Err(AppError::Validation("Group name cannot be empty".into()));
        }
        let grp = ServerGroup {
            id: Uuid::new_v4().to_string(),
            name: name.trim().to_string(),
            parent_id,
            color: color.to_string(),
            icon: "folder".into(),
            created_at: Utc::now().to_rfc3339(),
        };
        self.conn.execute(
            "INSERT INTO groups (id, name, parent_id, color, icon, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![grp.id, grp.name, grp.parent_id, grp.color, grp.icon, grp.created_at],
        )?;
        Ok(grp)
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

        tx.execute("DELETE FROM connection_tags WHERE connection_id = ?1", [&id])?;
        for tag_name in &payload.tags {
            let trimmed = tag_name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let tag_id: String = match tx
                .query_row("SELECT id FROM tags WHERE name = ?1", [trimmed], |r| r.get(0))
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

    pub fn update_connection_status(&self, id: &str, status: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE connections SET last_status = ?2, last_connected_at = ?3 WHERE id = ?1",
            params![id, status, Utc::now().to_rfc3339()],
        )?;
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

    pub fn list_tunnels(&self) -> AppResult<Vec<TunnelProfile>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, connection_id, name, forwarding_type, local_host, local_port, remote_host, remote_port FROM tunnels ORDER BY name ASC",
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
                is_active: false,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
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
}
