export type NavSection =
  | "home"
  | "dashboard"
  | "connections"
  | "favorites"
  | "groups"
  | "terminal"
  | "keys"
  | "sftp"
  | "tunnels"
  | "commands"
  | "snippets"
  | "history"
  | "settings";

export type AuthMethod = "password" | "private_key" | "agent";

export type SessionStatus = "connecting" | "connected" | "disconnected" | "error";

export interface ServerGroup {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  icon: string;
  createdAt: string;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  secretRef: string | null;
  sshKeyId: string | null;
  identityFile: string | null;
  groupId: string | null;
  tags: string[];
  isFavorite: boolean;
  connectTimeoutSecs: number;
  keepAliveIntervalSecs: number;
  sshOptions: string;
  notes: string;
  lastStatus: "online" | "offline" | "unknown";
  lastConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertConnectionPayload {
  id?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  passwordOrPassphrase?: string;
  sshKeyId?: string | null;
  identityFile?: string | null;
  groupId?: string | null;
  tags: string[];
  isFavorite: boolean;
  connectTimeoutSecs: number;
  keepAliveIntervalSecs: number;
  sshOptions: string;
  notes: string;
}

export interface QuickConnectPayload {
  host: string;
  port: number;
  username: string;
  authMethod: AuthMethod;
  passwordOrPassphrase?: string;
  identityFile?: string | null;
}

export interface TerminalTab {
  sessionId: string;
  connectionId: string;
  title: string;
  host: string;
  username: string;
  status: SessionStatus;
  errorMessage?: string;
  /** Stays the same when the tab reconnects and gets a new session id; the first session id if unset. */
  key?: string;
  /** Still connected, but the server has stopped answering (for example, the network is down). */
  unresponsive?: boolean;
  /** Set while waiting to reconnect on its own. */
  retry?: { attempt: number; at: number };
}

export function tabKey(tab: TerminalTab): string {
  return tab.key ?? tab.sessionId;
}

/** What a server runs, found out after connecting. */
export interface ServerInfo {
  osId: string;
  osName: string;
  tools: string[];
}

/** A server found in `~/.ssh/config`. */
export interface ImportHost {
  alias: string;
  host: string;
  port: number;
  username: string;
  authMethod: "private_key" | "agent";
  identityFile: string | null;
  proxyJump: string | null;
  proxyCommand: string | null;
  unsupported: string | null;
}

export interface HostKeyPrompt {
  requestId: string;
  host: string;
  port: number;
  algorithm: string;
  fingerprint: string;
  status: "unknown" | "changed";
  previousFingerprint?: string;
}

export interface SshKeyRecord {
  id: string;
  name: string;
  algorithm: "ed25519" | "rsa";
  fingerprint: string;
  publicKey: string;
  description: string;
  hasPassphrase: boolean;
  createdAt: string;
}

export interface UpsertSshKeyPayload {
  id?: string;
  name: string;
  algorithm: "ed25519" | "rsa";
  fingerprint: string;
  publicKey: string;
  privateKeyPem?: string;
  passphrase?: string;
  description: string;
  hasPassphrase: boolean;
}

export interface TunnelProfile {
  id: string;
  connectionId: string;
  name: string;
  forwardingType: "local" | "remote" | "dynamic";
  localHost: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  /** Start together with a session to its server. */
  autoStart: boolean;
  isActive: boolean;
  status: TunnelState;
  message: string | null;
}

export type TunnelState = "stopped" | "starting" | "running" | "reconnecting" | "error";

/** Payload of `tunnel://status`. */
export interface TunnelStatusEvent {
  id: string;
  status: TunnelState;
  message: string | null;
}

export interface UpsertTunnelPayload {
  id?: string;
  connectionId: string;
  name: string;
  forwardingType: "local" | "remote" | "dynamic";
  localHost: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  autoStart: boolean;
}

export interface CommandItem {
  id: string;
  name: string;
  category: string;
  command: string;
  description: string;
  isMutating: boolean;
  isFavorite: boolean;
}

export interface UpsertCommandPayload {
  id?: string;
  name: string;
  category: string;
  command: string;
  description: string;
  isMutating: boolean;
  isFavorite: boolean;
}

export interface SnippetItem {
  id: string;
  title: string;
  content: string;
  category: string;
  createdAt: string;
}

export interface UpsertSnippetPayload {
  id?: string;
  title: string;
  content: string;
  category: string;
}

export interface KnownHostRecord {
  id: string;
  host: string;
  port: number;
  keyType: string;
  fingerprint: string;
  publicKeyB64: string;
  trustedAt: string;
}

export interface TransferRecord {
  id: string;
  connectionId: string | null;
  direction: "upload" | "download";
  localPath: string;
  remotePath: string;
  bytesTransferred: number;
  status: string;
  startedAt: string;
  finishedAt: string | null;
}

export interface LocalFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modifiedAt: string | null;
  permissions: string;
}

export interface LocalDirectoryListing {
  currentPath: string;
  parentPath: string | null;
  entries: LocalFileEntry[];
}

/** Remote SFTP listings share the local listing shape. */
export type RemoteFileEntry = LocalFileEntry;
export type RemoteDirectoryListing = LocalDirectoryListing;

export interface TransferProgressEvent {
  transferId: string;
  connectionId: string;
  direction: "upload" | "download";
  name: string;
  currentFile: string;
  bytesDone: number;
  bytesTotal: number;
}

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  secretCount: number;
}

export interface SessionStatusEvent {
  sessionId: string;
  status: SessionStatus;
  errorMessage?: string;
}

export interface SessionHistoryRecord {
  id: string;
  connectionName: string;
  host: string;
  username: string;
  startedAt: string;
  endedAt: string | null;
  durationSecs: number | null;
  status: string;
}

export interface DashboardStats {
  totalServers: number;
  onlineServers: number;
  offlineServers: number;
  activeSessions: number;
  favoriteCount: number;
  groupCount: number;
}

export interface AppSettings {
  theme: "dark" | "light";
  accentColor: string;
  terminalFontFamily: string;
  terminalFontSize: number;
  terminalScrollback: number;
  defaultSshPort: number;
  defaultTimeoutSecs: number;
  defaultKeepAliveSecs: number;
  requireMasterPassword: boolean;
  /** Selecting terminal text copies it; right-click pastes. */
  terminalCopyOnSelect: boolean;
}

export interface DiskUsage {
  filesystem: string;
  mount: string;
  totalKb: number;
  usedKb: number;
}

export interface ProcessInfo {
  pid: number;
  user: string;
  /** `ps` %CPU: averaged over the process lifetime. */
  cpu: number;
  mem: number;
  command: string;
}

/** One raw sample from `get_server_stats`; counters are cumulative. */
export interface ServerStats {
  hostname: string;
  kernel: string;
  os: string;
  uptimeSecs: number;
  cpuCount: number;
  cpuTotal: number;
  cpuIdle: number;
  load: [number, number, number];
  memTotalKb: number;
  memAvailableKb: number;
  swapTotalKb: number;
  swapFreeKb: number;
  netRxBytes: number;
  netTxBytes: number;
  disks: DiskUsage[];
  processes: ProcessInfo[];
  sampledAtMs: number;
}
