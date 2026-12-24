import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogOut } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { SidebarFrame } from "@/components/layout/SidebarFrame";
import { Header } from "@/components/layout/Header";
import { HomeView } from "@/components/home/HomeView";
import { ConnectionModal } from "@/components/connections/ConnectionModal";
import { GroupModal } from "@/components/connections/GroupModal";
import { QuickConnectModal } from "@/components/connections/QuickConnectModal";
import { SessionSearch } from "@/components/connections/SessionSearch";
import type { QuickConnectSaveOptions } from "@/components/connections/QuickConnectForm";
import { TerminalWorkspace } from "@/components/terminal/TerminalWorkspace";
import { MonitorPanel } from "@/components/terminal/MonitorPanel";
import { DragGhost, useSessionDrag } from "@/components/terminal/SessionDrag";
import { ConfirmHost, confirmDialog } from "@/components/common/ConfirmDialog";
import { HostKeyModal } from "@/components/security/HostKeyModal";
import { MasterPasswordModal } from "@/components/security/MasterPasswordModal";
import { SftpView } from "@/components/views/SftpView";
import { SshKeysView } from "@/components/views/SshKeysView";
import { TunnelsView } from "@/components/views/TunnelsView";
import { CommandsView } from "@/components/views/CommandsView";
import { SnippetsView } from "@/components/views/SnippetsView";
import { HistoryView } from "@/components/views/HistoryView";
import { SettingsView } from "@/components/views/SettingsView";
import { api, isTauriRuntime } from "@/lib/tauri";
import { themeTransition, trackSessionCardClicks, viewTransition } from "@/lib/motion";
import { useSidebarOpen } from "@/lib/preferences";
import { toast } from "@/lib/toast";
import { forgetServerFeed } from "@/components/terminal/useServerFeeds";
import { AnimatePresence, motion } from "motion/react";
import { FadePresence } from "@/components/common/Motion";
import { Toaster } from "@/components/common/Toaster";
import { LaunchSplash } from "@/components/common/LaunchSplash";
import {
  INITIAL_PANES,
  activeSession,
  addSession,
  focusPane,
  moveItem,
  moveSessionToPane,
  placeSession,
  removeSession,
  replaceSession,
  setLayout,
  showSession,
  type PaneLayout,
  type PaneState,
} from "@/lib/paneLayout";
import { useServerAlerts } from "@/components/terminal/useServerAlerts";
import { CommandPalette } from "@/components/smart/CommandPalette";
import { ImportSshConfigModal } from "@/components/smart/ImportSshConfigModal";
import { SaveWorkspaceModal } from "@/components/smart/SaveWorkspaceModal";
import { buildPalette } from "@/components/smart/paletteItems";
import { isProduction } from "@/lib/smart/commandGuard";
import { loadCommandHistory, looksSecret } from "@/lib/smart/commandHistory";
import { collectClientState, restoreClientState } from "@/lib/smart/clientState";
import { formatDuration, notify } from "@/lib/smart/notify";
import { isSmartOn, useSmart } from "@/lib/smart/prefs";
import { describeServer } from "@/lib/smart/serverCommands";
import { REPORT_RESULTS_COMMAND, type FinishedCommand } from "@/lib/smart/shellTracker";
import { insertIntoTerminal } from "@/lib/smart/terminals";
import { useAutoReconnect } from "@/lib/smart/useAutoReconnect";
import { captureWorkspace, useWorkspaces, type Workspace } from "@/lib/smart/workspaces";
import { tabKey } from "@/types/nexssh";
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  HostKeyPrompt,
  ImportHost,
  KnownHostRecord,
  NavSection,
  QuickConnectPayload,
  ServerGroup,
  ServerInfo,
  SessionHistoryRecord,
  SessionStatus,
  SnippetItem,
  SshKeyRecord,
  TerminalTab,
  TransferRecord,
  TunnelProfile,
  TunnelStatusEvent,
  UpsertConnectionPayload,
  VaultStatus,
} from "@/types/nexssh";

const THEME_STORAGE_KEY = "nexssh.theme";
const MONITOR_STORAGE_KEY = "nexssh.monitorOpen";

/** Commands shorter than this finish without a notification. */
const LONG_COMMAND_MS = 15_000;

/** Add a tab, numbering repeated titles so they stay distinguishable: "web", "web (2)". */
function withTab(tabs: TerminalTab[], tab: TerminalTab): TerminalTab[] {
  const titles = new Set(tabs.map((t) => t.title));
  let title = tab.title;
  for (let n = 2; titles.has(title); n++) title = `${tab.title} (${n})`;
  return [...tabs, { ...tab, title }];
}

function initialMonitorOpen(): boolean {
  try {
    return localStorage.getItem(MONITOR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function initialTheme(): "dark" | "light" {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Storage unavailable; fall back to dark.
  }
  return "dark";
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: initialTheme(),
  accentColor: "#5865F2",
  terminalFontFamily: "JetBrains Mono, monospace",
  terminalFontSize: 14,
  terminalScrollback: 10000,
  defaultSshPort: 22,
  defaultTimeoutSecs: 15,
  defaultKeepAliveSecs: 30,
  requireMasterPassword: false,
  terminalCopyOnSelect: false,
};

const DEFAULT_VAULT_STATUS: VaultStatus = {
  initialized: false,
  unlocked: false,
  secretCount: 0,
};

export function App() {
  const [section, setSectionRaw] = useState<NavSection>("home");
  /** Change screens with an animated view transition; opening the terminal zooms out of the clicked session. */
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const setSection = useCallback((next: NavSection) => {
    // Staying on the same screen (e.g. switching between open tabs) is instant: no transition.
    if (next === sectionRef.current) {
      setSectionRaw(next);
      return;
    }
    viewTransition(() => setSectionRaw(next), next === "terminal" ? { zoomTo: "terminal-stage" } : {});
  }, []);
  useEffect(() => trackSessionCardClicks(), []);
  const [connections, setConnections] = useState<ConnectionProfile[]>([]);
  const [groups, setGroups] = useState<ServerGroup[]>([]);
  const [sshKeys, setSshKeys] = useState<SshKeyRecord[]>([]);
  const [tunnels, setTunnels] = useState<TunnelProfile[]>([]);
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [knownHosts, setKnownHosts] = useState<KnownHostRecord[]>([]);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [history, setHistory] = useState<SessionHistoryRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>(DEFAULT_VAULT_STATUS);
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [paneState, setPaneState] = useState<PaneState>(INITIAL_PANES);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ConnectionProfile | null>(null);
  // undefined = closed, null = creating, a group = editing it.
  const [groupModal, setGroupModal] = useState<ServerGroup | null | undefined>(undefined);
  // Several sessions can ask at once (a workspace, say); they are answered one by one.
  const [hostKeyPrompts, setHostKeyPrompts] = useState<HostKeyPrompt[]>([]);
  const hostKeyPrompt = hostKeyPrompts[0] ?? null;
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [quickConnectOpen, setQuickConnectOpen] = useState(false);
  // Pane a Quick Connect opened from an empty pane should land in.
  const [quickConnectPane, setQuickConnectPane] = useState<number | undefined>(undefined);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();
  const [monitorOpen, setMonitorOpen] = useState(initialMonitorOpen);
  // MultiExec: keystrokes in the focused pane also go to the other visible panes.
  const [broadcast, setBroadcast] = useState(false);
  const paneLayoutRef = useRef<PaneLayout>(INITIAL_PANES.layout);
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false);
  // Quick-connect credentials stay in memory only, so an unsaved tab can reconnect.
  const quickPayloads = useRef(new Map<string, QuickConnectPayload>());

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const tunnelsRef = useRef(tunnels);
  tunnelsRef.current = tunnels;
  /** Tabs (by key) whose tunnels were started, so one stopped by hand stays stopped on a reconnect. */
  const tunnelsStartedFor = useRef(new Set<string>());
  /** Tunnels started with a session; they stop when the last tab for that server closes. */
  const autoTunnels = useRef(new Set<string>());
  /** Tabs with a new session on the way. */
  const reopening = useRef(new Set<string>());
  // undefined = closed; the text is what the search starts with.
  const [palette, setPalette] = useState<string | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const { workspaces, save: saveWorkspace, remove: removeWorkspace, reload: reloadWorkspaces } = useWorkspaces();
  /** What each connected session's server runs. */
  const [serverInfo, setServerInfo] = useState<Record<string, ServerInfo>>({});
  const [alertsOn] = useSmart("serverAlerts");

  const updateTab = useCallback((key: string, change: Partial<TerminalTab>) => {
    setTabs((prev) => prev.map((t) => (tabKey(t) === key ? { ...t, ...change } : t)));
  }, []);

  useServerAlerts(tabs, alertsOn, (tab, alert) => notify(`${tab.title}: ${alert.title}`, alert.detail, "error"));

  const loadWorkspace = useCallback(async () => {
    if (!isTauriRuntime()) {
      setBannerNotice(
        "Frontend preview mode: Tauri Rust backend is not attached. Run 'npx tauri dev' on Ubuntu for SQLite persistence and live SSH."
      );
      return;
    }
    try {
      const [
        conns,
        grps,
        keys,
        tuns,
        cmds,
        snips,
        hosts,
        xfers,
        hist,
        cfg,
        vault,
      ] = await Promise.all([
        api.listConnections(),
        api.listGroups(),
        api.listSshKeys(),
        api.listTunnels(),
        api.listCommands(),
        api.listSnippets(),
        api.listKnownHosts(),
        api.listTransfers(),
        api.listHistory(),
        api.getSettings(),
        api.getVaultStatus(),
      ]);
      setConnections(conns);
      setGroups(grps);
      setSshKeys(keys);
      setTunnels(tuns);
      setCommands(cmds);
      setSnippets(snips);
      setKnownHosts(hosts);
      setTransfers(xfers);
      setHistory(hist);
      setSettings(cfg);
      setVaultStatus(vault);
    } catch (err) {
      setBannerNotice(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
    void loadCommandHistory();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<TunnelStatusEvent>("tunnel://status", ({ payload }) => {
      const { id, status, message } = payload;
      const isActive = status !== "stopped" && status !== "error";
      const tunnel = tunnelsRef.current.find((t) => t.id === id);
      setTunnels((prev) => prev.map((t) => (t.id === id ? { ...t, status, message, isActive } : t)));
      if (status === "error") {
        toast(`Tunnel failed: ${tunnel?.name ?? "unknown"}`, { kind: "error", detail: message ?? undefined });
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  /** Start the tunnels that go with a server, the first time one of its tabs connects. */
  const startTunnelsFor = useCallback((tab: TerminalTab) => {
    if (!tab.connectionId || tunnelsStartedFor.current.has(tabKey(tab))) return;
    tunnelsStartedFor.current.add(tabKey(tab));
    for (const t of tunnelsRef.current) {
      if (!t.autoStart || t.isActive || t.connectionId !== tab.connectionId) continue;
      autoTunnels.current.add(t.id);
      // A failure arrives as a status event.
      void api.startTunnel(t.id).catch(() => undefined);
    }
  }, []);

  const stopTunnelsFor = useCallback((connectionId: string) => {
    for (const t of tunnelsRef.current) {
      if (t.connectionId === connectionId && autoTunnels.current.delete(t.id)) {
        void api.stopTunnel(t.id).catch(() => undefined);
      }
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<HostKeyPrompt>("ssh://host-key-verify", (event) => {
      setHostKeyPrompts((queue) => [...queue, event.payload]);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const theme = settings.theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("light", theme === "light");
    root.classList.toggle("dark", theme !== "light");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures; the setting is also persisted in SQLite.
    }
  }, [theme]);

  const toggleTheme = async () => {
    const next: AppSettings = { ...settings, theme: theme === "dark" ? "light" : "dark" };
    // Colours fade to the new theme. Set the root classes here too, not only in the
    // effect below, so they change in the same frame as everything else.
    themeTransition(() => {
      setSettings(next);
      const root = document.documentElement;
      root.classList.toggle("light", next.theme === "light");
      root.classList.toggle("dark", next.theme !== "light");
    });
    if (isTauriRuntime()) {
      await api.updateSettings(next).catch((err) => setBannerNotice(String(err)));
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(MONITOR_STORAGE_KEY, monitorOpen ? "1" : "0");
    } catch {
      // Storage unavailable; the panel just won't reopen next launch.
    }
  }, [monitorOpen]);

  useEffect(() => {
    if (!isFullscreen) setSessionSearchOpen(false);
  }, [isFullscreen]);

  // Broadcasting needs at least two panes; drop it when going back to one.
  useEffect(() => {
    paneLayoutRef.current = paneState.layout;
    if (paneState.layout === "single") setBroadcast(false);
  }, [paneState.layout]);

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (isTauriRuntime()) {
        await getCurrentWindow().setFullscreen(next);
      } else if (next) {
        await document.documentElement.requestFullscreen?.();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Window manager refused; the sidebar is still hidden for focus mode.
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Shift+Enter is a fallback for keyboards whose F-row sends media keys.
      if (e.key === "F11" || (e.ctrlKey && e.shiftKey && e.key === "Enter")) {
        e.preventDefault();
        void toggleFullscreen();
      } else if (isFullscreen && e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        // Full screen hides the sidebar, so Ctrl+F finds saved sessions instead.
        e.preventDefault();
        setSessionSearchOpen((open) => !open);
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "B") {
        e.preventDefault();
        if (paneLayoutRef.current !== "single") setBroadcast((on) => !on);
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "M") {
        e.preventDefault();
        setMonitorOpen((open) => !open);
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "S") {
        e.preventDefault();
        // Full screen always hides the sidebar, so there is nothing to toggle there.
        if (!isFullscreen) toggleSidebar();
      } else if (e.ctrlKey && !e.altKey && e.key.toUpperCase() === "K") {
        // Plain Ctrl+K belongs to the shell while typing in a terminal (it cuts to the end of the line).
        if (!e.shiftKey && (e.target as Element | null)?.closest?.(".xterm")) return;
        e.preventDefault();
        setPalette((open) => (open === undefined ? "" : undefined));
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "T") {
        e.preventDefault();
        openQuickConnect();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFullscreen, isFullscreen, toggleSidebar]);

  const openConnectionIds = useMemo(
    () => new Set(tabs.filter((t) => t.status !== "error" && t.status !== "disconnected").map((t) => t.connectionId)),
    [tabs]
  );

  const activeTabId = activeSession(paneState);

  /** Register a new tab and show it: in `pane` when given, else the next free pane. */
  const addTab = (tab: TerminalTab, pane?: number) => {
    // One transition for all three updates, so the old screen is captured before any of them render.
    viewTransition(
      () => {
        setTabs((prev) => withTab(prev, tab));
        setPaneState((prev) => addSession(prev, tab.sessionId, pane));
        setSectionRaw("terminal");
      },
      { zoomTo: "terminal-stage" }
    );
  };

  const openQuickConnect = (pane?: number) => {
    setQuickConnectPane(pane);
    setQuickConnectOpen(true);
  };

  const handleQuickConnect = async (
    payload: QuickConnectPayload,
    save: QuickConnectSaveOptions | null,
    pane?: number
  ) => {
    if (save) {
      // Save & Connect: persist the profile (secret goes to keyring/vault), then open it.
      const saved = await api.saveConnection({
        name: save.name,
        host: payload.host,
        port: payload.port,
        username: payload.username,
        authMethod: payload.authMethod,
        passwordOrPassphrase: payload.passwordOrPassphrase,
        sshKeyId: null,
        identityFile: payload.identityFile ?? null,
        groupId: null,
        tags: [],
        isFavorite: false,
        connectTimeoutSecs: settings.defaultTimeoutSecs,
        keepAliveIntervalSecs: settings.defaultKeepAliveSecs,
        sshOptions: "",
        notes: "",
      });
      await loadWorkspace();
      if (save.connect) await handleConnect(saved, { forceNew: true, pane });
      return;
    }

    const { sessionId } = await api.openQuickSession(payload);
    quickPayloads.current.set(sessionId, payload);
    addTab(
      {
        sessionId,
        connectionId: "",
        title: `${payload.username}@${payload.host}`,
        host: payload.host,
        username: payload.username,
        status: "connecting",
      },
      pane
    );
  };

  /** Start a session for a saved server. Failing to start gives a tab that shows the error. */
  const openTab = async (profile: ConnectionProfile): Promise<TerminalTab> => {
    const base = {
      connectionId: profile.id,
      title: profile.name,
      host: profile.host,
      username: profile.username,
    };
    try {
      if (!isTauriRuntime()) throw new Error("Cannot establish SSH connection outside the Tauri desktop runtime.");
      const { sessionId } = await api.openSshSession(profile.id);
      return { ...base, sessionId, status: "connecting" };
    } catch (err) {
      return {
        ...base,
        sessionId: crypto.randomUUID(),
        status: "error",
        errorMessage: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const handleConnect = async (
    profile: ConnectionProfile,
    opts: { forceNew?: boolean; pane?: number } = {}
  ) => {
    // Clicking a session that is already open just brings its tab forward.
    if (!opts.forceNew) {
      const existing = tabs.find(
        (t) => t.connectionId === profile.id && t.status !== "error" && t.status !== "disconnected"
      );
      if (existing) {
        setPaneState((prev) => showSession(prev, existing.sessionId));
        setSection("terminal");
        return;
      }
    }

    addTab(await openTab(profile), opts.pane);
  };

  /** Open another independent SSH session with the same settings as an existing tab. */
  const handleDuplicateTab = async (sessionId: string) => {
    const tab = tabs.find((t) => t.sessionId === sessionId);
    if (!tab) return;
    const quick = quickPayloads.current.get(sessionId);
    const profile = connections.find((c) => c.id === tab.connectionId);
    try {
      if (quick) await handleQuickConnect(quick, null);
      else if (profile) await handleConnect(profile, { forceNew: true });
      else setBannerNotice(`Cannot duplicate "${tab.title}": its connection settings are no longer available.`);
    } catch (err) {
      setBannerNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const reconnect = useAutoReconnect({
    tabs,
    setRetry: (key, retry) => updateTab(key, { retry }),
    // One-off sessions have no saved profile to check with, so they simply try.
    isReachable: async (tab) => !tab.connectionId || (await api.testSshConnection(tab.connectionId)).reachable,
    reopen: (tab) => reopenTab(tab),
    onReconnected: (tab) => toast(`Reconnected to ${tab.title}`),
  });

  const handleTabStatusChange = useCallback(
    (sessionId: string, status: SessionStatus, errorMessage?: string) => {
      if (status === "disconnected" || status === "error") forgetServerFeed(sessionId);
      reconnect.onStatus(sessionId, status, errorMessage);
      const connected = status === "connected" && tabsRef.current.find((t) => t.sessionId === sessionId);
      if (connected) startTunnelsFor(connected);
      if (status === "connected" && isSmartOn("serverDetection")) {
        api
          .detectServer(sessionId)
          .then((info) => setServerInfo((prev) => ({ ...prev, [sessionId]: info })))
          // Only a convenience: some servers allow nothing but the shell itself.
          .catch(() => undefined);
      }
      setTabs((prev) =>
        prev.map((t) =>
          t.sessionId === sessionId
            ? {
                ...t,
                status,
                errorMessage: errorMessage ?? t.errorMessage,
                unresponsive: status === "connected" ? t.unresponsive : undefined,
              }
            : t
        )
      );
    },
    [reconnect.onStatus, startTunnelsFor]
  );

  const handleTabLinkChange = useCallback((sessionId: string, responding: boolean) => {
    setTabs((prev) =>
      prev.map((t) => (t.sessionId === sessionId ? { ...t, unresponsive: responding ? undefined : true } : t))
    );
  }, []);

  const handleSaveConnection = async (
    payload: UpsertConnectionPayload,
    connectAfter: boolean
  ) => {
    const saved = await api.saveConnection(payload);
    await loadWorkspace();
    toast(payload.id ? "Session updated" : "Session saved", { detail: `${saved.username}@${saved.host}` });
    if (connectAfter) {
      await handleConnect(saved);
    }
  };

  const handleDeleteConnection = async (id: string) => {
    const profile = connections.find((c) => c.id === id);
    const ok = await confirmDialog({
      title: "Delete saved session?",
      message: `"${profile?.name ?? "This session"}" and its saved credentials will be removed. Open terminals stay connected.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    await api.deleteConnection(id);
    await loadWorkspace();
  };

  const handleSaveGroup = async (name: string, color: string) => {
    if (groupModal) {
      await api.updateGroup(groupModal.id, name, groupModal.parentId, color);
    } else {
      await api.createGroup(name, null, color);
    }
    await loadWorkspace();
    toast(groupModal ? "Group updated" : "Group created", { detail: name });
  };

  const handleDeleteGroup = async (group: ServerGroup) => {
    const count = connections.filter((c) => c.groupId === group.id).length;
    const ok = await confirmDialog({
      title: `Delete group "${group.name}"?`,
      message:
        count > 0
          ? `Its ${count} ${count === 1 ? "session moves" : "sessions move"} to Ungrouped. No sessions are deleted.`
          : "The group is empty.",
      confirmLabel: "Delete group",
      danger: true,
    });
    if (!ok) return;
    await api.deleteGroup(group.id);
    await loadWorkspace();
  };

  const handleMoveToGroup = async (profile: ConnectionProfile, groupId: string | null) => {
    try {
      // Omitting the password keeps the stored secret (the backend COALESCEs it).
      await api.saveConnection({
        id: profile.id,
        name: profile.name,
        host: profile.host,
        port: profile.port,
        username: profile.username,
        authMethod: profile.authMethod,
        sshKeyId: profile.sshKeyId,
        identityFile: profile.identityFile,
        groupId,
        tags: profile.tags,
        isFavorite: profile.isFavorite,
        connectTimeoutSecs: profile.connectTimeoutSecs,
        keepAliveIntervalSecs: profile.keepAliveIntervalSecs,
        sshOptions: profile.sshOptions,
        notes: profile.notes,
      });
      await loadWorkspace();
    } catch (err) {
      setBannerNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleFavorite = async (id: string) => {
    await api.toggleFavorite(id);
    await loadWorkspace();
  };

  const handleCloseTab = useCallback(
    async (sessionId: string) => {
      const closing = tabs.find((t) => t.sessionId === sessionId);
      if (closing) reconnect.cancel(tabKey(closing));
      if (isTauriRuntime()) {
        await api.closeSshSession(sessionId).catch(() => undefined);
      }
      quickPayloads.current.delete(sessionId);
      forgetServerFeed(sessionId);
      setServerInfo(({ [sessionId]: _closed, ...rest }) => rest);
      const next = tabs.filter((t) => t.sessionId !== sessionId);
      setTabs(next);
      if (closing) {
        tunnelsStartedFor.current.delete(tabKey(closing));
        if (!next.some((t) => t.connectionId === closing.connectionId)) stopTunnelsFor(closing.connectionId);
      }
      setPaneState((prev) =>
        removeSession(
          prev,
          sessionId,
          next.map((t) => t.sessionId)
        )
      );
      if (next.length === 0 && section === "terminal") {
        setSection("home");
      }
    },
    [tabs, section, reconnect.cancel, stopTunnelsFor]
  );

  /** User-initiated close: confirm first if the session is still live. */
  const requestCloseTab = useCallback(
    async (sessionId: string) => {
      const tab = tabs.find((t) => t.sessionId === sessionId);
      if (tab?.status === "connected") {
        const ok = await confirmDialog({
          title: "Close session?",
          message: `"${tab.title}" is still connected to ${tab.username}@${tab.host}. Closing ends the SSH session and anything running in the foreground.`,
          confirmLabel: "Close session",
          danger: true,
          icon: LogOut,
        });
        if (!ok) return;
      }
      await handleCloseTab(sessionId);
    },
    [tabs, handleCloseTab]
  );

  /** Open a new session in an existing tab, which keeps its place, pane and scrollback. */
  const reopenTab = async (tab: TerminalTab) => {
    const key = tabKey(tab);
    const quick = quickPayloads.current.get(tab.sessionId);
    const profile = connections.find((c) => c.id === tab.connectionId);
    if (reopening.current.has(key)) return;
    if (!quick && !profile) {
      reconnect.cancel(key);
      updateTab(key, { status: "error", errorMessage: "This server is no longer saved." });
      return;
    }
    reopening.current.add(key);
    try {
      const { sessionId } = quick ? await api.openQuickSession(quick) : await api.openSshSession(profile!.id);
      if (!tabsRef.current.some((t) => tabKey(t) === key)) {
        // Closed while connecting.
        await api.closeSshSession(sessionId).catch(() => undefined);
        return;
      }
      if (quick) {
        quickPayloads.current.set(sessionId, quick);
        quickPayloads.current.delete(tab.sessionId);
      }
      void api.closeSshSession(tab.sessionId).catch(() => undefined);
      forgetServerFeed(tab.sessionId);
      updateTab(key, {
        sessionId,
        key,
        status: "connecting",
        errorMessage: undefined,
        unresponsive: undefined,
        retry: undefined,
      });
      setPaneState((prev) => replaceSession(prev, tab.sessionId, sessionId));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      updateTab(key, { status: "error", errorMessage: message });
      reconnect.cancel(key);
    } finally {
      reopening.current.delete(key);
    }
  };

  /** Reconnect by hand, now. */
  const handleReconnectTab = async (sessionId: string) => {
    const tab = tabs.find((t) => t.sessionId === sessionId);
    if (!tab) return;
    reconnect.cancel(tabKey(tab));
    await reopenTab(tab);
  };

  const openWorkspace = async (workspace: Workspace) => {
    const reused = new Set<string>();
    const opened: TerminalTab[] = [];
    const missing: string[] = [];
    /** The session for a saved server: one that is already open, else a new one. */
    const sessionFor = async (connectionId: string): Promise<string | null> => {
      const existing = tabs.find(
        (t) => t.connectionId === connectionId && t.status === "connected" && !reused.has(t.sessionId)
      );
      if (existing) {
        reused.add(existing.sessionId);
        return existing.sessionId;
      }
      const profile = connections.find((c) => c.id === connectionId);
      if (!profile) {
        missing.push(connectionId);
        return null;
      }
      const tab = await openTab(profile);
      opened.push(tab);
      return tab.sessionId;
    };
    const panes = await Promise.all(workspace.panes.map((id) => (id ? sessionFor(id) : null)));
    await Promise.all(workspace.others.map(sessionFor));
    if (missing.length > 0) {
      toast(`${missing.length} ${missing.length === 1 ? "server is" : "servers are"} no longer saved`, {
        kind: "error",
        detail: workspace.name,
      });
    }
    if (opened.length === 0 && reused.size === 0) return;
    viewTransition(() => {
      setTabs((prev) => opened.reduce(withTab, prev));
      setPaneState({ layout: workspace.layout, panes, focused: 0 });
      setSectionRaw("terminal");
    });
  };

  const importSshConfig = async (hosts: ImportHost[]) => {
    try {
      for (const h of hosts) {
        await api.saveConnection({
          name: h.alias,
          host: h.host,
          port: h.port,
          username: h.username,
          authMethod: h.authMethod,
          sshKeyId: null,
          identityFile: h.identityFile,
          groupId: null,
          tags: [],
          isFavorite: false,
          connectTimeoutSecs: settings.defaultTimeoutSecs,
          keepAliveIntervalSecs: settings.defaultKeepAliveSecs,
          sshOptions: h.proxyJump
            ? `ProxyJump=${h.proxyJump}`
            : h.proxyCommand
              ? `ProxyCommand=${h.proxyCommand}`
              : "",
          notes: "",
        });
      }
      toast(`${hosts.length} ${hosts.length === 1 ? "server" : "servers"} imported`);
    } finally {
      // Show the ones that were saved even if a later one failed.
      await loadWorkspace();
    }
  };

  /** Type text at the active session's prompt, without running it. */
  const insertInActive = (text: string) => {
    setSection("terminal");
    insertIntoTerminal(activeTabId, text);
  };

  const handleCommandFinished = (sessionId: string, result: FinishedCommand) => {
    if (result.durationMs < LONG_COMMAND_MS || !isSmartOn("commandDone")) return;
    const watching = document.hasFocus() && terminalVisible && paneState.panes.includes(sessionId);
    const tab = tabs.find((t) => t.sessionId === sessionId);
    if (watching || !tab) return;
    const failed = result.exitCode !== null && result.exitCode !== 0;
    const command = looksSecret(result.command) ? "Command" : result.command.slice(0, 80);
    notify(
      failed ? `Failed on ${tab.title}` : `Finished on ${tab.title}`,
      `${command} · ${formatDuration(result.durationMs)}${failed ? ` · exit code ${result.exitCode}` : ""}`,
      failed ? "error" : "success"
    );
  };

  const selectTab = useCallback((sessionId: string) => {
    setPaneState((prev) => showSession(prev, sessionId));
    setSection("terminal");
  }, []);

  const handleFocusPane = useCallback((slot: number) => {
    setPaneState((prev) => focusPane(prev, slot));
  }, []);

  const handleShowInPane = useCallback((sessionId: string, slot: number) => {
    setPaneState((prev) => placeSession(prev, sessionId, slot));
  }, []);

  const { drag, startDrag } = useSessionDrag({
    onReorder: (sessionId, toIndex) =>
      setTabs((prev) =>
        moveItem(
          prev,
          prev.findIndex((t) => t.sessionId === sessionId),
          toIndex
        )
      ),
    onMoveToPane: (sessionId, slot) => {
      setPaneState((prev) => moveSessionToPane(prev, sessionId, slot));
      setSection("terminal");
    },
  });

  /** What dropping the dragged session right now would do, for the drag label. */
  const dragHint = (() => {
    const t = drag?.target;
    if (!t) return "Drop on a tab position or a pane";
    if (t.kind === "tab") return "Move tab here";
    return paneState.panes.length > 1 ? `Move to pane ${t.slot + 1}` : "Show in this pane";
  })();

  const handleLayoutChange = (layout: PaneLayout) => {
    setPaneState((prev) =>
      setLayout(
        prev,
        layout,
        tabs.map((t) => t.sessionId)
      )
    );
    setSection("terminal");
  };

  const openNewSession = () => {
    setEditingProfile(null);
    setModalOpen(true);
  };

  const showVaultLockScreen =
    isTauriRuntime() &&
    settings.requireMasterPassword &&
    vaultStatus.initialized &&
    !vaultStatus.unlocked;

  const terminalVisible = section === "terminal" && tabs.length > 0;
  const activeTab = tabs.find((t) => t.sessionId === activeTabId);
  const serverSummaries = useMemo(
    () => Object.fromEntries(Object.entries(serverInfo).map(([id, info]) => [id, describeServer(info)])),
    [serverInfo]
  );
  // The monitor watches every session in a visible pane (all of them at once in a split view).
  const monitorTabs = useMemo(
    () =>
      paneState.panes.flatMap((id) => {
        const t = id ? tabs.find((x) => x.sessionId === id) : undefined;
        return t ? [t] : [];
      }),
    [paneState.panes, tabs]
  );

  return (
    <div className="flex h-screen w-screen bg-nex-bg text-nex-text">
      <SidebarFrame open={sidebarOpen} hidden={isFullscreen} onToggle={toggleSidebar}>
        <Sidebar
          connections={connections}
          groups={groups}
          openConnectionIds={openConnectionIds}
          activeSection={section}
          onSelectSection={setSection}
          onConnect={(p) => void handleConnect(p)}
          onQuickConnect={() => openQuickConnect()}
          onNewSession={openNewSession}
          onEdit={(p) => {
            setEditingProfile(p);
            setModalOpen(true);
          }}
          onDelete={(id) => void handleDeleteConnection(id)}
          onToggleFavorite={(id) => void handleToggleFavorite(id)}
          onNewGroup={() => setGroupModal(null)}
          onEditGroup={(g) => setGroupModal(g)}
          onDeleteGroup={(g) => void handleDeleteGroup(g)}
          onMoveToGroup={(p, gid) => void handleMoveToGroup(p, gid)}
        />
      </SidebarFrame>

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          tabs={tabs}
          activeTabId={activeTabId}
          panes={paneState.panes}
          terminalVisible={terminalVisible}
          homeActive={section === "home" || (section === "terminal" && tabs.length === 0)}
          layout={paneState.layout}
          theme={theme}
          isFullscreen={isFullscreen}
          monitorOpen={monitorOpen}
          broadcast={broadcast}
          onToggleBroadcast={() => setBroadcast((on) => !on)}
          drag={drag}
          onTabPointerDown={startDrag}
          onToggleMonitor={() => setMonitorOpen((open) => !open)}
          onHome={() => setSection("home")}
          onSelectTab={selectTab}
          onCloseTab={(id) => void requestCloseTab(id)}
          onReconnectTab={(id) => void handleReconnectTab(id)}
          onDuplicateTab={(id) => void handleDuplicateTab(id)}
          onNewTab={() => openQuickConnect()}
          onLayoutChange={handleLayoutChange}
          onToggleTheme={() => void toggleTheme()}
          onOpenPalette={() => setPalette("")}
          onToggleFullscreen={() => void toggleFullscreen()}
        />

        {bannerNotice && (
          <div className="flex animate-slide-down items-center justify-between gap-4 border-b border-nex-warning/30 bg-nex-warning/10 px-4 py-1.5 text-xs text-nex-warning">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="shrink-0 font-semibold hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <main className="vt-main relative min-h-0 min-w-0 flex-1 overflow-hidden">
            {/* Terminals stay mounted underneath other views so sessions keep streaming. */}
            {tabs.length > 0 && (
              <div id="terminal-stage" className={terminalVisible ? "vt-fallback h-full animate-fade-in" : "hidden"}>
                <TerminalWorkspace
                  tabs={tabs}
                  paneState={paneState}
                  connections={connections}
                  theme={theme}
                  visible={terminalVisible}
                  fontFamily={settings.terminalFontFamily}
                  fontSize={settings.terminalFontSize}
                  scrollback={settings.terminalScrollback}
                  copyOnSelect={settings.terminalCopyOnSelect}
                captureCtrlF={isFullscreen}
                  onFocusPane={handleFocusPane}
                  onSelectTab={selectTab}
                  onShowInPane={handleShowInPane}
                  onConnectInPane={(profile, slot) => void handleConnect(profile, { forceNew: true, pane: slot })}
                  onQuickConnectInPane={(slot) => openQuickConnect(slot)}
                  broadcast={broadcast}
                  onToggleBroadcast={() => setBroadcast((on) => !on)}
                  drag={drag}
                  onPanePointerDown={startDrag}
                  onDuplicateTab={(id) => void handleDuplicateTab(id)}
                  onCloseTab={(id) => void requestCloseTab(id)}
                  onTabStatusChange={handleTabStatusChange}
                  onTabLinkChange={handleTabLinkChange}
                  onReconnectTab={(id) => void handleReconnectTab(id)}
                  onStopRetry={(id) => {
                    const tab = tabs.find((t) => t.sessionId === id);
                    if (tab) reconnect.cancel(tabKey(tab));
                  }}
                  onCommandFinished={handleCommandFinished}
                  isProductionTab={(tab) => isProduction(connections.find((c) => c.id === tab.connectionId), groups)}
                  serverSummaries={serverSummaries}
                  onShowServerCommands={(id) => {
                    selectTab(id);
                    setPalette("for this server");
                  }}
                />
              </div>
            )}

            {!terminalVisible && (
              // Keyed by section so each view switch replays the enter animation.
              <div key={section === "terminal" ? "home" : section} className="vt-fallback h-full animate-view-in">
                {(section === "home" || (section === "terminal" && tabs.length === 0)) && (
                  <HomeView
                    connections={connections}
                    defaultPort={settings.defaultSshPort}
                    onConnect={(p) => void handleConnect(p)}
                    onQuickConnect={handleQuickConnect}
                    workspaces={workspaces}
                    onOpenWorkspace={(w) => void openWorkspace(w)}
                    onRemoveWorkspace={removeWorkspace}
                    onImportSshConfig={() => setImportOpen(true)}
                  />
                )}

                {section === "keys" && (
                  <SshKeysView
                    keys={sshKeys}
                    connections={connections}
                    onGenerateKey={async ({ name, algorithm, passphrase, description }) => {
                      await api.generateSshKey(name, algorithm, passphrase, description);
                      await loadWorkspace();
                      toast("SSH key created", { detail: name });
                    }}
                    onInstallKey={async (key, connection, useForLogin) => {
                      const added = await api.installSshKey(key.id, connection.id, useForLogin);
                      await loadWorkspace();
                      toast(added ? `Key added to ${connection.name}` : `${connection.name} already had this key`, {
                        detail: useForLogin ? "The session now logs in with it." : undefined,
                      });
                    }}
                    onSaveKey={async (payload) => {
                      await api.saveSshKey(payload);
                      await loadWorkspace();
                    }}
                    onDeleteKey={async (id) => {
                      await api.deleteSshKey(id);
                      await loadWorkspace();
                    }}
                  />
                )}

                {section === "sftp" && <SftpView connections={connections} transfers={transfers} />}

                {section === "tunnels" && (
                  <TunnelsView
                    tunnels={tunnels}
                    connections={connections}
                    onSaveTunnel={async (payload) => {
                      await api.saveTunnel(payload);
                      await loadWorkspace();
                      toast("Tunnel saved", { detail: payload.name });
                    }}
                    onDeleteTunnel={async (id) => {
                      await api.deleteTunnel(id);
                      await loadWorkspace();
                    }}
                    onStartTunnel={(id) => api.startTunnel(id).catch(() => undefined)}
                    onStopTunnel={(id) => {
                      autoTunnels.current.delete(id);
                      return api.stopTunnel(id).catch((err) => setBannerNotice(String(err)));
                    }}
                  />
                )}

                {section === "commands" && (
                  <CommandsView
                    commands={commands}
                    onSaveCommand={async (payload) => {
                      await api.saveCommand(payload);
                      await loadWorkspace();
                    }}
                    onToggleFavorite={async (id) => {
                      await api.toggleCommandFavorite(id);
                      await loadWorkspace();
                    }}
                    onDeleteCommand={async (id) => {
                      await api.deleteCommand(id);
                      await loadWorkspace();
                    }}
                  />
                )}

                {section === "snippets" && (
                  <SnippetsView
                    snippets={snippets}
                    onSaveSnippet={async (payload) => {
                      await api.saveSnippet(payload);
                      await loadWorkspace();
                    }}
                    onDeleteSnippet={async (id) => {
                      await api.deleteSnippet(id);
                      await loadWorkspace();
                    }}
                  />
                )}

                {section === "history" && (
                  <HistoryView
                    history={history}
                    onClearHistory={async () => {
                      await api.clearHistory();
                      await loadWorkspace();
                    }}
                  />
                )}

                {section === "settings" && (
                  <SettingsView
                    settings={settings}
                    vaultStatus={vaultStatus}
                    knownHosts={knownHosts}
                    onSetTheme={(next) => {
                      if (next !== theme) void toggleTheme();
                    }}
                    onSave={async (next) => {
                      if (isTauriRuntime()) {
                        const saved = await api.updateSettings(next);
                        setSettings(saved);
                      } else {
                        setSettings(next);
                      }
                    }}
                    onUnlockVault={async (pw) => {
                      const status = await api.unlockVault(pw);
                      setVaultStatus(status);
                      void loadCommandHistory();
                    }}
                    onLockVault={async () => {
                      const status = await api.lockVault();
                      setVaultStatus(status);
                    }}
                    onExportBackup={async (path, pw) => api.exportEncryptedBackup(path, pw, collectClientState())}
                    onImportBackup={async (path, pw) => {
                      const { count, clientState } = await api.importEncryptedBackup(path, pw);
                      restoreClientState(clientState);
                      reloadWorkspaces();
                      await loadWorkspace();
                      return count;
                    }}
                    onImportSshConfig={() => setImportOpen(true)}
                    onDeleteKnownHost={async (id) => {
                      await api.deleteKnownHost(id);
                      await loadWorkspace();
                    }}
                  />
                )}
              </div>
            )}
          </main>
          {/* The monitor slides in from the right (transform only, so the terminal resizes once).
              Leaving the terminals removes it at once: while sliding out it still takes up
              space, and the next screen would open off-centre and then jump. */}
          {terminalVisible && (
            <AnimatePresence initial={false}>
              {monitorOpen && (
                <motion.div
                  key="monitor"
                  className="flex shrink-0"
                  initial={{ x: "100%", opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: "100%", opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                >
                  <MonitorPanel
                    tabs={monitorTabs}
                    focusedId={activeTabId}
                    onFocusSession={(id) => {
                      const slot = paneState.panes.indexOf(id);
                      if (slot >= 0) handleFocusPane(slot);
                    }}
                    onClose={() => setMonitorOpen(false)}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>

      <FadePresence show={modalOpen}>
        <ConnectionModal
          initial={editingProfile}
          groups={groups}
          sshKeys={sshKeys}
          onClose={() => setModalOpen(false)}
          onSave={handleSaveConnection}
          onTestConnection={async (payload) => {
            if (!payload.id) {
              return "Save the connection first to run an authenticated SSH reachability check.";
            }
            const res = await api.testSshConnection(payload.id);
            return `${res.message} (${res.latencyMs} ms)`;
          }}
        />
      </FadePresence>

      <FadePresence show={groupModal !== undefined}>
        <GroupModal
          initial={groupModal ?? null}
          onClose={() => setGroupModal(undefined)}
          onSave={handleSaveGroup}
        />
      </FadePresence>

      {drag && <DragGhost drag={drag} hint={dragHint} />}

      <ConfirmHost />
      <Toaster />
      <LaunchSplash />

      <FadePresence show={sessionSearchOpen}>
        <SessionSearch
          connections={connections}
          openConnectionIds={openConnectionIds}
          onConnect={(p, forceNew) => void handleConnect(p, { forceNew })}
          onClose={() => setSessionSearchOpen(false)}
        />
      </FadePresence>

      <FadePresence show={palette !== undefined}>
        <CommandPalette
          initialQuery={palette}
          onClose={() => setPalette(undefined)}
          items={
            palette === undefined
              ? []
              : buildPalette({
                  connections,
                  tabs,
                  activeTab,
                  serverInfo: activeTab && serverInfo[activeTab.sessionId],
                  snippets,
                  commands,
                  workspaces,
                  split: paneState.layout !== "single",
                  connect: (p) => void handleConnect(p),
                  selectTab,
                  insert: insertInActive,
                  openWorkspace: (w) => void openWorkspace(w),
                  saveWorkspace: () => setSavingWorkspace(true),
                  importSshConfig: () => setImportOpen(true),
                  quickConnect: () => openQuickConnect(),
                  newSession: openNewSession,
                  goTo: setSection,
                  toggleSidebar,
                  toggleMonitor: () => setMonitorOpen((open) => !open),
                  toggleBroadcast: () => setBroadcast((on) => !on),
                  toggleTheme: () => void toggleTheme(),
                  toggleFullscreen: () => void toggleFullscreen(),
                  reportResults: () => insertInActive(REPORT_RESULTS_COMMAND),
                })
          }
        />
      </FadePresence>

      <FadePresence show={importOpen}>
        <ImportSshConfigModal connections={connections} onImport={importSshConfig} onClose={() => setImportOpen(false)} />
      </FadePresence>

      <FadePresence show={savingWorkspace}>
        <SaveWorkspaceModal
          savedCount={tabs.filter((t) => t.connectionId).length}
          skippedCount={tabs.filter((t) => !t.connectionId).length}
          existingNames={workspaces.map((w) => w.name)}
          onSave={(name) => {
            saveWorkspace(captureWorkspace(name, tabs, paneState));
            toast("Workspace saved", { detail: name });
          }}
          onClose={() => setSavingWorkspace(false)}
        />
      </FadePresence>

      <FadePresence show={quickConnectOpen}>
        <QuickConnectModal
          defaultPort={settings.defaultSshPort}
          onClose={() => setQuickConnectOpen(false)}
          onConnect={(payload, save) => handleQuickConnect(payload, save, quickConnectPane)}
        />
      </FadePresence>

      <FadePresence show={hostKeyPrompt !== null}>
        {hostKeyPrompt && (
        <HostKeyModal
          key={hostKeyPrompt.requestId}
          prompt={hostKeyPrompt}
          onDecision={async (trust) => {
            try {
              await api.resolveHostKeyPrompt(hostKeyPrompt.requestId, trust);
            } catch (err) {
              setBannerNotice(err instanceof Error ? err.message : String(err));
            }
            setHostKeyPrompts((queue) => queue.filter((p) => p.requestId !== hostKeyPrompt.requestId));
            await loadWorkspace();
          }}
        />
        )}
      </FadePresence>

      <FadePresence show={showVaultLockScreen}>
        <MasterPasswordModal
          onUnlock={async (password) => {
            const status = await api.unlockVault(password);
            void loadCommandHistory();
            setVaultStatus(status);
          }}
        />
      </FadePresence>
    </div>
  );
}

export default App;
