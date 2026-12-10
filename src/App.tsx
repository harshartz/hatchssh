import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogOut } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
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
  setLayout,
  showSession,
  type PaneLayout,
  type PaneState,
} from "@/lib/paneLayout";
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  HostKeyPrompt,
  KnownHostRecord,
  NavSection,
  QuickConnectPayload,
  ServerGroup,
  SessionHistoryRecord,
  SessionStatus,
  SnippetItem,
  SshKeyRecord,
  TerminalTab,
  TransferRecord,
  TunnelProfile,
  UpsertConnectionPayload,
  VaultStatus,
} from "@/types/nexssh";

const THEME_STORAGE_KEY = "nexssh.theme";
const MONITOR_STORAGE_KEY = "nexssh.monitorOpen";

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
  const [hostKeyPrompt, setHostKeyPrompt] = useState<HostKeyPrompt | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [quickConnectOpen, setQuickConnectOpen] = useState(false);
  // Pane a Quick Connect opened from an empty pane should land in.
  const [quickConnectPane, setQuickConnectPane] = useState<number | undefined>(undefined);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [monitorOpen, setMonitorOpen] = useState(initialMonitorOpen);
  // MultiExec: keystrokes in the focused pane also go to the other visible panes.
  const [broadcast, setBroadcast] = useState(false);
  const paneLayoutRef = useRef<PaneLayout>(INITIAL_PANES.layout);
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false);
  // Quick-connect credentials stay in memory only, so an unsaved tab can reconnect.
  const quickPayloads = useRef(new Map<string, QuickConnectPayload>());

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
  }, [loadWorkspace]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    void listen<HostKeyPrompt>("ssh://host-key-verify", (event) => {
      setHostKeyPrompt(event.payload);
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
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "T") {
        e.preventDefault();
        openQuickConnect();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFullscreen, isFullscreen]);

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
        setTabs((prev) => {
          // Number repeated titles (duplicates) so tabs stay distinguishable: "web", "web (2)".
          const titles = new Set(prev.map((t) => t.title));
          let title = tab.title;
          for (let n = 2; titles.has(title); n++) title = `${tab.title} (${n})`;
          return [...prev, { ...tab, title }];
        });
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

    const base = {
      connectionId: profile.id,
      title: profile.name,
      host: profile.host,
      username: profile.username,
    };
    if (!isTauriRuntime()) {
      addTab(
        {
          ...base,
          sessionId: crypto.randomUUID(),
          status: "error",
          errorMessage: "Cannot establish SSH connection outside the Tauri desktop runtime.",
        },
        opts.pane
      );
      return;
    }
    try {
      const { sessionId } = await api.openSshSession(profile.id);
      addTab({ ...base, sessionId, status: "connecting" }, opts.pane);
    } catch (err) {
      addTab(
        {
          ...base,
          sessionId: crypto.randomUUID(),
          status: "error",
          errorMessage: err instanceof Error ? err.message : String(err),
        },
        opts.pane
      );
    }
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

  const handleTabStatusChange = useCallback(
    (sessionId: string, status: SessionStatus, errorMessage?: string) => {
      if (status === "disconnected" || status === "error") forgetServerFeed(sessionId);
      setTabs((prev) =>
        prev.map((t) =>
          t.sessionId === sessionId ? { ...t, status, errorMessage: errorMessage ?? t.errorMessage } : t
        )
      );
    },
    []
  );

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
      if (isTauriRuntime()) {
        await api.closeSshSession(sessionId).catch(() => undefined);
      }
      quickPayloads.current.delete(sessionId);
      forgetServerFeed(sessionId);
      const next = tabs.filter((t) => t.sessionId !== sessionId);
      setTabs(next);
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
    [tabs, section]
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

  const handleReconnectTab = async (sessionId: string) => {
    const existing = tabs.find((t) => t.sessionId === sessionId);
    const quick = quickPayloads.current.get(sessionId);
    const profile = connections.find((c) => c.id === existing?.connectionId);
    if (!quick && !profile) return;
    // Reconnect into the same pane the failed session occupied.
    const slot = paneState.panes.indexOf(sessionId);
    const pane = slot === -1 ? undefined : slot;
    await handleCloseTab(sessionId);
    try {
      if (quick) await handleQuickConnect(quick, null, pane);
      else if (profile) await handleConnect(profile, { forceNew: true, pane });
    } catch (err) {
      setBannerNotice(err instanceof Error ? err.message : String(err));
    }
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
      {/* Full screen: the sidebar slides away instead of snapping. It keeps its space until it has left,
          so the terminal resizes once instead of on every frame. */}
      <AnimatePresence initial={false}>
        {!isFullscreen && (
          <motion.div
            key="sidebar"
            className="flex shrink-0"
            initial={{ x: "-100%", opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "-100%", opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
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
          </motion.div>
        )}
      </AnimatePresence>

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
                  onReconnectTab={(id) => void handleReconnectTab(id)}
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
                  />
                )}

                {section === "keys" && (
                  <SshKeysView
                    keys={sshKeys}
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
                    }}
                    onLockVault={async () => {
                      const status = await api.lockVault();
                      setVaultStatus(status);
                    }}
                    onExportBackup={async (path, pw) => api.exportEncryptedBackup(path, pw)}
                    onImportBackup={async (path, pw) => {
                      const count = await api.importEncryptedBackup(path, pw);
                      await loadWorkspace();
                      return count;
                    }}
                    onDeleteKnownHost={async (id) => {
                      await api.deleteKnownHost(id);
                      await loadWorkspace();
                    }}
                  />
                )}
              </div>
            )}
          </main>
          {/* The monitor slides in from the right (transform only, so the terminal resizes once). */}
          <AnimatePresence initial={false}>
            {terminalVisible && monitorOpen && (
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
          prompt={hostKeyPrompt}
          onDecision={async (trust) => {
            await api.resolveHostKeyPrompt(hostKeyPrompt.requestId, trust);
            setHostKeyPrompt(null);
            await loadWorkspace();
          }}
        />
        )}
      </FadePresence>

      <FadePresence show={showVaultLockScreen}>
        <MasterPasswordModal
          onUnlock={async (password) => {
            const status = await api.unlockVault(password);
            setVaultStatus(status);
          }}
        />
      </FadePresence>
    </div>
  );
}

export default App;
