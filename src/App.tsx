import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { ConnectionsView } from "@/components/connections/ConnectionsView";
import { ConnectionModal } from "@/components/connections/ConnectionModal";
import { TerminalWorkspace } from "@/components/terminal/TerminalWorkspace";
import { HostKeyModal } from "@/components/security/HostKeyModal";
import { SftpView } from "@/components/views/SftpView";
import { SshKeysView } from "@/components/views/SshKeysView";
import { TunnelsView } from "@/components/views/TunnelsView";
import { CommandsView } from "@/components/views/CommandsView";
import { HistoryView } from "@/components/views/HistoryView";
import { SettingsView } from "@/components/views/SettingsView";
import { api, isTauriRuntime } from "@/lib/tauri";
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  DashboardStats,
  HostKeyPrompt,
  NavSection,
  ServerGroup,
  SessionHistoryRecord,
  SshKeyRecord,
  TerminalTab,
  TunnelProfile,
  UpsertConnectionPayload,
} from "@/types/nexssh";

const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  accentColor: "#5865F2",
  terminalFontFamily: "JetBrains Mono, monospace",
  terminalFontSize: 14,
  terminalScrollback: 10000,
  defaultSshPort: 22,
  defaultTimeoutSecs: 15,
  defaultKeepAliveSecs: 30,
  requireMasterPassword: false,
};

export function App() {
  const [section, setSection] = useState<NavSection>("dashboard");
  const [searchQuery, setSearchQuery] = useState("");
  const [connections, setConnections] = useState<ConnectionProfile[]>([]);
  const [groups, setGroups] = useState<ServerGroup[]>([]);
  const [sshKeys, setSshKeys] = useState<SshKeyRecord[]>([]);
  const [tunnels, setTunnels] = useState<TunnelProfile[]>([]);
  const [commands, setCommands] = useState<CommandItem[]>([]);
  const [history, setHistory] = useState<SessionHistoryRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ConnectionProfile | null>(null);
  const [hostKeyPrompt, setHostKeyPrompt] = useState<HostKeyPrompt | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    if (!isTauriRuntime()) {
      setBannerNotice(
        "Frontend preview mode: Tauri Rust backend is not attached. Run 'npx tauri dev' on Ubuntu for SQLite persistence and live SSH."
      );
      return;
    }
    try {
      const [conns, grps, keys, tuns, cmds, hist, cfg] = await Promise.all([
        api.listConnections(),
        api.listGroups(),
        api.listSshKeys(),
        api.listTunnels(),
        api.listCommands(),
        api.listHistory(),
        api.getSettings(),
      ]);
      setConnections(conns);
      setGroups(grps);
      setSshKeys(keys);
      setTunnels(tuns);
      setCommands(cmds);
      setHistory(hist);
      setSettings(cfg);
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

  const filteredConnections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      section === "favorites" ? connections.filter((c) => c.isFavorite) : connections;
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.host.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [connections, searchQuery, section]);

  const stats: DashboardStats = useMemo(
    () => ({
      totalServers: connections.length,
      onlineServers: connections.filter((c) => c.lastStatus === "online").length,
      offlineServers: connections.filter((c) => c.lastStatus === "offline").length,
      activeSessions: tabs.filter((t) => t.status === "connected").length,
      favoriteCount: connections.filter((c) => c.isFavorite).length,
      groupCount: groups.length,
    }),
    [connections, groups, tabs]
  );

  const handleConnect = async (profile: ConnectionProfile) => {
    const tempId = crypto.randomUUID();
    if (!isTauriRuntime()) {
      setTabs((prev) => [
        ...prev,
        {
          sessionId: tempId,
          connectionId: profile.id,
          title: profile.name,
          host: profile.host,
          username: profile.username,
          status: "error",
          errorMessage: "Cannot establish SSH connection outside the Tauri desktop runtime.",
        },
      ]);
      setActiveTabId(tempId);
      setSection("terminal");
      return;
    }

    try {
      const { sessionId } = await api.openSshSession(profile.id);
      setTabs((prev) => [
        ...prev,
        {
          sessionId,
          connectionId: profile.id,
          title: profile.name,
          host: profile.host,
          username: profile.username,
          status: "connecting",
        },
      ]);
      setActiveTabId(sessionId);
      setSection("terminal");
    } catch (err) {
      setTabs((prev) => [
        ...prev,
        {
          sessionId: tempId,
          connectionId: profile.id,
          title: profile.name,
          host: profile.host,
          username: profile.username,
          status: "error",
          errorMessage: err instanceof Error ? err.message : String(err),
        },
      ]);
      setActiveTabId(tempId);
      setSection("terminal");
    }
  };

  const handleSaveConnection = async (
    payload: UpsertConnectionPayload,
    connectAfter: boolean
  ) => {
    const saved = await api.saveConnection(payload);
    await loadWorkspace();
    if (connectAfter) {
      await handleConnect(saved);
    }
  };

  const handleDeleteConnection = async (id: string) => {
    if (!window.confirm("Delete this SSH connection profile?")) return;
    await api.deleteConnection(id);
    await loadWorkspace();
  };

  const handleDuplicateConnection = async (id: string) => {
    await api.duplicateConnection(id);
    await loadWorkspace();
  };

  const handleToggleFavorite = async (id: string) => {
    await api.toggleFavorite(id);
    await loadWorkspace();
  };

  const handleCloseTab = async (sessionId: string) => {
    if (isTauriRuntime()) {
      await api.closeSshSession(sessionId).catch(() => undefined);
    }
    setTabs((prev) => {
      const next = prev.filter((t) => t.sessionId !== sessionId);
      if (activeTabId === sessionId) {
        setActiveTabId(next[0]?.sessionId ?? null);
      }
      return next;
    });
  };

  const handleReconnectTab = async (sessionId: string) => {
    const existing = tabs.find((t) => t.sessionId === sessionId);
    const profile = connections.find((c) => c.id === existing?.connectionId);
    if (profile) {
      await handleCloseTab(sessionId);
      await handleConnect(profile);
    }
  };

  return (
    <div className={`flex h-screen w-screen bg-nex-bg text-nex-text ${settings.theme === "light" ? "brightness-110" : ""}`}>
      <Sidebar
        activeSection={section}
        onSelect={setSection}
        activeSessionCount={tabs.length}
        connectionCount={connections.length}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <Header
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onQuickConnect={() => {
            setEditingProfile(null);
            setModalOpen(true);
          }}
          onNewConnection={() => {
            setEditingProfile(null);
            setModalOpen(true);
          }}
          onOpenSettings={() => setSection("settings")}
          theme={settings.theme}
          onToggleTheme={() =>
            setSettings((s) => ({ ...s, theme: s.theme === "dark" ? "light" : "dark" }))
          }
          activeSessionCount={tabs.length}
          notificationCount={bannerNotice ? 1 : 0}
        />

        {bannerNotice && (
          <div className="flex items-center justify-between border-b border-nex-warning/30 bg-nex-warning/10 px-6 py-2 text-xs text-nex-warning">
            <span>{bannerNotice}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="font-semibold hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
          {section === "dashboard" && (
            <DashboardView
              stats={stats}
              connections={connections}
              groups={groups}
              history={history}
              onConnect={handleConnect}
              onNewConnection={() => {
                setEditingProfile(null);
                setModalOpen(true);
              }}
              onNavigateConnections={() => setSection("connections")}
            />
          )}

          {(section === "connections" || section === "favorites" || section === "groups") && (
            <ConnectionsView
              title={
                section === "favorites"
                  ? "Favorite Connections"
                  : section === "groups"
                    ? "Server Groups"
                    : "All SSH Connections"
              }
              connections={filteredConnections}
              groups={groups}
              onConnect={handleConnect}
              onEdit={(p) => {
                setEditingProfile(p);
                setModalOpen(true);
              }}
              onDuplicate={handleDuplicateConnection}
              onDelete={handleDeleteConnection}
              onToggleFavorite={handleToggleFavorite}
              onNewConnection={() => {
                setEditingProfile(null);
                setModalOpen(true);
              }}
            />
          )}

          {section === "terminal" && (
            <TerminalWorkspace
              tabs={tabs}
              activeTabId={activeTabId}
              fontFamily={settings.terminalFontFamily}
              fontSize={settings.terminalFontSize}
              scrollback={settings.terminalScrollback}
              onSelectTab={setActiveTabId}
              onCloseTab={handleCloseTab}
              onReconnectTab={handleReconnectTab}
              onNewTabPrompt={() => setSection("connections")}
            />
          )}

          {section === "keys" && <SshKeysView keys={sshKeys} />}
          {section === "sftp" && <SftpView connections={connections} />}
          {section === "tunnels" && <TunnelsView tunnels={tunnels} />}
          {(section === "commands" || section === "snippets") && (
            <CommandsView
              title={section === "snippets" ? "Snippets" : "Command Library"}
              commands={commands}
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
              onSave={async (next) => {
                if (isTauriRuntime()) {
                  const saved = await api.updateSettings(next);
                  setSettings(saved);
                } else {
                  setSettings(next);
                }
              }}
            />
          )}
        </main>
      </div>

      {modalOpen && (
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
      )}

      {hostKeyPrompt && (
        <HostKeyModal
          prompt={hostKeyPrompt}
          onDecision={async (trust) => {
            await api.resolveHostKeyPrompt(hostKeyPrompt.requestId, trust);
            setHostKeyPrompt(null);
          }}
        />
      )}
    </div>
  );
}

export default App;
