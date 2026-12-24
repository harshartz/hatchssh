import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  QuickConnectPayload,
  DashboardStats,
  ImportHost,
  KnownHostRecord,
  LocalDirectoryListing,
  LocalFileEntry,
  ServerGroup,
  ServerInfo,
  ServerStats,
  SessionHistoryRecord,
  SnippetItem,
  SshKeyRecord,
  TransferRecord,
  RemoteDirectoryListing,
  TunnelProfile,
  UpsertCommandPayload,
  UpsertConnectionPayload,
  UpsertSnippetPayload,
  UpsertSshKeyPayload,
  UpsertTunnelPayload,
  VaultStatus,
} from "@/types/nexssh";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function safeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      `Tauri backend unavailable (command "${command}"). Launch Hatch via "npx tauri dev" or the installed desktop binary.`
    );
  }
  return invoke<T>(command, args);
}

export const api = {
  getDashboardStats: () => safeInvoke<DashboardStats>("get_dashboard_stats"),
  listConnections: () => safeInvoke<ConnectionProfile[]>("list_connections"),
  saveConnection: (payload: UpsertConnectionPayload) =>
    safeInvoke<ConnectionProfile>("save_connection", { payload }),
  getConnectionSecret: (id: string) => safeInvoke<string | null>("get_connection_secret", { id }),
  deleteConnection: (id: string) => safeInvoke<void>("delete_connection", { id }),
  duplicateConnection: (id: string) =>
    safeInvoke<ConnectionProfile>("duplicate_connection", { id }),
  toggleFavorite: (id: string) => safeInvoke<ConnectionProfile>("toggle_favorite", { id }),

  listGroups: () => safeInvoke<ServerGroup[]>("list_groups"),
  createGroup: (name: string, parentId: string | null, color: string) =>
    safeInvoke<ServerGroup>("create_group", { name, parentId, color }),
  updateGroup: (id: string, name: string, parentId: string | null, color: string) =>
    safeInvoke<ServerGroup>("update_group", { id, name, parentId, color }),
  deleteGroup: (id: string) => safeInvoke<void>("delete_group", { id }),

  listSshKeys: () => safeInvoke<SshKeyRecord[]>("list_ssh_keys"),
  saveSshKey: (payload: UpsertSshKeyPayload) =>
    safeInvoke<SshKeyRecord>("save_ssh_key", { payload }),
  generateSshKey: (name: string, algorithm: string, passphrase: string, description: string) =>
    safeInvoke<SshKeyRecord>("generate_ssh_key", { name, algorithm, passphrase, description }),
  /** Resolves to false if the server already had the key. */
  installSshKey: (keyId: string, connectionId: string, useForLogin: boolean) =>
    safeInvoke<boolean>("install_ssh_key", { keyId, connectionId, useForLogin }),
  deleteSshKey: (id: string) => safeInvoke<void>("delete_ssh_key", { id }),

  listTunnels: () => safeInvoke<TunnelProfile[]>("list_tunnels"),
  saveTunnel: (payload: UpsertTunnelPayload) =>
    safeInvoke<TunnelProfile>("save_tunnel", { payload }),
  deleteTunnel: (id: string) => safeInvoke<void>("delete_tunnel", { id }),
  startTunnel: (id: string) => safeInvoke<void>("start_tunnel", { id }),
  stopTunnel: (id: string) => safeInvoke<void>("stop_tunnel", { id }),

  loadLearnedCommands: () => safeInvoke<string | null>("load_learned_commands"),
  saveLearnedCommands: (data: string) => safeInvoke<void>("save_learned_commands", { data }),
  clearLearnedCommands: () => safeInvoke<void>("clear_learned_commands"),

  listCommands: () => safeInvoke<CommandItem[]>("list_commands"),
  saveCommand: (payload: UpsertCommandPayload) =>
    safeInvoke<CommandItem>("save_command", { payload }),
  toggleCommandFavorite: (id: string) =>
    safeInvoke<CommandItem>("toggle_command_favorite", { id }),
  deleteCommand: (id: string) => safeInvoke<void>("delete_command", { id }),

  listSnippets: () => safeInvoke<SnippetItem[]>("list_snippets"),
  saveSnippet: (payload: UpsertSnippetPayload) =>
    safeInvoke<SnippetItem>("save_snippet", { payload }),
  deleteSnippet: (id: string) => safeInvoke<void>("delete_snippet", { id }),

  listKnownHosts: () => safeInvoke<KnownHostRecord[]>("list_known_hosts"),
  deleteKnownHost: (id: string) => safeInvoke<void>("delete_known_host", { id }),

  listHistory: () => safeInvoke<SessionHistoryRecord[]>("list_history"),
  clearHistory: () => safeInvoke<void>("clear_history"),

  listTransfers: () => safeInvoke<TransferRecord[]>("list_transfers"),
  getLocalHomeDir: () => safeInvoke<string>("get_local_home_dir"),
  listLocalDirectory: (path: string, includeHidden: boolean) =>
    safeInvoke<LocalDirectoryListing>("list_local_directory", { path, includeHidden }),
  createLocalDirectory: (parentPath: string, folderName: string) =>
    safeInvoke<LocalFileEntry>("create_local_directory", { parentPath, folderName }),
  renameLocalEntry: (oldPath: string, newName: string) =>
    safeInvoke<string>("rename_local_entry", { oldPath, newName }),
  deleteLocalEntry: (path: string) => safeInvoke<void>("delete_local_entry", { path }),

  sftpListDirectory: (connectionId: string, path: string, includeHidden: boolean) =>
    safeInvoke<RemoteDirectoryListing>("sftp_list_directory", { connectionId, path, includeHidden }),
  sftpCreateDirectory: (connectionId: string, parentPath: string, name: string) =>
    safeInvoke<string>("sftp_create_directory", { connectionId, parentPath, name }),
  sftpRename: (connectionId: string, oldPath: string, newName: string) =>
    safeInvoke<string>("sftp_rename", { connectionId, oldPath, newName }),
  sftpDelete: (connectionId: string, path: string) =>
    safeInvoke<void>("sftp_delete", { connectionId, path }),
  sftpUpload: (connectionId: string, localPath: string, remoteDir: string) =>
    safeInvoke<TransferRecord>("sftp_upload", { connectionId, localPath, remoteDir }),
  sftpDownload: (connectionId: string, remotePath: string, localDir: string) =>
    safeInvoke<TransferRecord>("sftp_download", { connectionId, remotePath, localDir }),
  sftpDisconnect: (connectionId: string) => safeInvoke<void>("sftp_disconnect", { connectionId }),

  getSettings: () => safeInvoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    safeInvoke<AppSettings>("update_settings", { settings }),

  getVaultStatus: () => safeInvoke<VaultStatus>("get_vault_status"),
  unlockVault: (masterPassword: string) =>
    safeInvoke<VaultStatus>("unlock_vault", { masterPassword }),
  lockVault: () => safeInvoke<VaultStatus>("lock_vault_cmd"),
  exportEncryptedBackup: (filePath: string, backupPassword: string, clientState: unknown) =>
    safeInvoke<number>("export_encrypted_backup", { filePath, backupPassword, clientState }),
  importEncryptedBackup: (filePath: string, backupPassword: string) =>
    safeInvoke<{ count: number; clientState: unknown }>("import_encrypted_backup", { filePath, backupPassword }),

  testSshConnection: (id: string) =>
    safeInvoke<{ reachable: boolean; latencyMs: number; message: string }>("test_ssh_connection", {
      id,
    }),
  openSshSession: (connectionId: string) =>
    safeInvoke<{ sessionId: string }>("open_ssh_session", { connectionId }),
  openQuickSession: (payload: QuickConnectPayload) =>
    safeInvoke<{ sessionId: string }>("open_quick_session", { payload }),
  sendTerminalInput: (sessionId: string, data: string) =>
    safeInvoke<void>("send_terminal_input", { sessionId, data }),
  resizeTerminal: (sessionId: string, cols: number, rows: number) =>
    safeInvoke<void>("resize_terminal", { sessionId, cols, rows }),
  closeSshSession: (sessionId: string) =>
    safeInvoke<void>("close_ssh_session", { sessionId }),
  getServerStats: (sessionId: string) => safeInvoke<ServerStats>("get_server_stats", { sessionId }),
  detectServer: (sessionId: string) => safeInvoke<ServerInfo>("detect_server", { sessionId }),
  readSshConfig: () => safeInvoke<ImportHost[]>("read_ssh_config"),
  showNotification: (title: string, body: string) => safeInvoke<void>("show_notification", { title, body }),
  resolveHostKeyPrompt: (requestId: string, trust: boolean) =>
    safeInvoke<void>("resolve_host_key_prompt", { requestId, trust }),
};
