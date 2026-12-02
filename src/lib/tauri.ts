import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  DashboardStats,
  ServerGroup,
  SessionHistoryRecord,
  SshKeyRecord,
  TunnelProfile,
  UpsertConnectionPayload,
} from "@/types/nexssh";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function safeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      `Tauri backend unavailable (command "${command}"). Launch NEXSSH via "npx tauri dev" or the installed desktop binary.`
    );
  }
  return invoke<T>(command, args);
}

export const api = {
  getDashboardStats: () => safeInvoke<DashboardStats>("get_dashboard_stats"),
  listConnections: () => safeInvoke<ConnectionProfile[]>("list_connections"),
  saveConnection: (payload: UpsertConnectionPayload) =>
    safeInvoke<ConnectionProfile>("save_connection", { payload }),
  deleteConnection: (id: string) => safeInvoke<void>("delete_connection", { id }),
  duplicateConnection: (id: string) =>
    safeInvoke<ConnectionProfile>("duplicate_connection", { id }),
  toggleFavorite: (id: string) => safeInvoke<ConnectionProfile>("toggle_favorite", { id }),

  listGroups: () => safeInvoke<ServerGroup[]>("list_groups"),
  createGroup: (name: string, parentId: string | null, color: string) =>
    safeInvoke<ServerGroup>("create_group", { name, parentId, color }),

  listSshKeys: () => safeInvoke<SshKeyRecord[]>("list_ssh_keys"),
  listTunnels: () => safeInvoke<TunnelProfile[]>("list_tunnels"),
  listCommands: () => safeInvoke<CommandItem[]>("list_commands"),
  listHistory: () => safeInvoke<SessionHistoryRecord[]>("list_history"),
  clearHistory: () => safeInvoke<void>("clear_history"),

  getSettings: () => safeInvoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    safeInvoke<AppSettings>("update_settings", { settings }),

  testSshConnection: (id: string) =>
    safeInvoke<{ reachable: boolean; latencyMs: number; message: string }>("test_ssh_connection", {
      id,
    }),
  openSshSession: (connectionId: string) =>
    safeInvoke<{ sessionId: string }>("open_ssh_session", { connectionId }),
  sendTerminalInput: (sessionId: string, data: string) =>
    safeInvoke<void>("send_terminal_input", { sessionId, data }),
  resizeTerminal: (sessionId: string, cols: number, rows: number) =>
    safeInvoke<void>("resize_terminal", { sessionId, cols, rows }),
  closeSshSession: (sessionId: string) =>
    safeInvoke<void>("close_ssh_session", { sessionId }),
  resolveHostKeyPrompt: (requestId: string, trust: boolean) =>
    safeInvoke<void>("resolve_host_key_prompt", { requestId, trust }),
};
