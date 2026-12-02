PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
    color TEXT NOT NULL DEFAULT '#5865F2',
    icon TEXT NOT NULL DEFAULT 'folder',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ssh_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    algorithm TEXT NOT NULL CHECK (algorithm IN ('ed25519', 'rsa')),
    fingerprint TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    private_key_ref TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    has_passphrase INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
    username TEXT NOT NULL,
    auth_method TEXT NOT NULL CHECK (auth_method IN ('password', 'private_key', 'agent')),
    secret_ref TEXT,
    ssh_key_id TEXT REFERENCES ssh_keys(id) ON DELETE SET NULL,
    identity_file TEXT,
    group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    connect_timeout_secs INTEGER NOT NULL DEFAULT 15,
    keep_alive_interval_secs INTEGER NOT NULL DEFAULT 30,
    ssh_options TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    last_status TEXT NOT NULL DEFAULT 'unknown',
    last_connected_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS connection_tags (
    connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (connection_id, tag_id)
);

CREATE TABLE IF NOT EXISTS known_hosts (
    id TEXT PRIMARY KEY,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    key_type TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    public_key_b64 TEXT NOT NULL,
    trusted_at TEXT NOT NULL,
    UNIQUE (host, port)
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    connection_id TEXT REFERENCES connections(id) ON DELETE SET NULL,
    connection_name TEXT NOT NULL,
    host TEXT NOT NULL,
    username TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_secs INTEGER,
    status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tunnels (
    id TEXT PRIMARY KEY,
    connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    forwarding_type TEXT NOT NULL CHECK (forwarding_type IN ('local', 'remote', 'dynamic')),
    local_host TEXT NOT NULL DEFAULT '127.0.0.1',
    local_port INTEGER NOT NULL CHECK (local_port BETWEEN 1 AND 65535),
    remote_host TEXT NOT NULL DEFAULT '127.0.0.1',
    remote_port INTEGER NOT NULL CHECK (remote_port BETWEEN 0 AND 65535),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commands (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    command TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_mutating INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snippets (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'GENERAL',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transfer_history (
    id TEXT PRIMARY KEY,
    connection_id TEXT REFERENCES connections(id) ON DELETE SET NULL,
    direction TEXT NOT NULL CHECK (direction IN ('upload', 'download')),
    local_path TEXT NOT NULL,
    remote_path TEXT NOT NULL,
    bytes_transferred INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_connections_group ON connections(group_id);
CREATE INDEX IF NOT EXISTS idx_connections_fav ON connections(is_favorite);
CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_known_hosts_lookup ON known_hosts(host, port);

-- Seed starter read-only operational commands
INSERT OR IGNORE INTO commands (id, name, category, command, description, is_mutating, is_favorite, created_at) VALUES
  ('cmd-uptime', 'System Uptime & Load', 'SYSTEM', 'uptime && who -b', 'Check server uptime and boot timestamp', 0, 1, '2026-01-01T00:00:00Z'),
  ('cmd-disk', 'Disk Space Usage', 'SYSTEM', 'df -hT --exclude-type=tmpfs', 'Check mounted filesystem capacity', 0, 1, '2026-01-01T00:00:00Z'),
  ('cmd-mem', 'Memory Summary', 'SYSTEM', 'free -h', 'Display RAM and swap utilization', 0, 0, '2026-01-01T00:00:00Z'),
  ('cmd-ports', 'Listening Sockets', 'NETWORK', 'ss -tulnp', 'List listening TCP/UDP ports and processes', 0, 1, '2026-01-01T00:00:00Z'),
  ('cmd-docker-ps', 'Running Containers', 'DOCKER', 'docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"', 'Inspect active Docker containers', 0, 0, '2026-01-01T00:00:00Z');
