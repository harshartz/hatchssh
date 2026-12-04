import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { ConnectionsView } from "@/components/connections/ConnectionsView";
import { ConnectionModal } from "@/components/connections/ConnectionModal";
import { TerminalWorkspace } from "@/components/terminal/TerminalWorkspace";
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
import type {
  AppSettings,
  CommandItem,
  ConnectionProfile,
  DashboardStats,
  HostKeyPrompt,
  KnownHostRecord,
  NavSection,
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

const DEFAULT_VAULT_STATUS: VaultStatus = {
  initialized: false,
  unlocked: false,
  secretCount: 0,
};

export function App() {
  const [section, setSection] = useState<NavSection>("dashboard");
  const [searchQuery, setSearchQuery] = useState("");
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

  const filteredCommands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.command.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
    );
  }, [commands, searchQuery]);

  const filteredSnippets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [snippets, searchQuery]);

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

  const handleTabStatusChange = useCallback(
    (sessionId: string, status: SessionStatus, errorMessage?: string) => {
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

  const handleTestConnectionById = async (id: string) => {
    try {
      const res = await api.testSshConnection(id);
      setBannerNotice(`${res.message} (${res.latencyMs} ms)`);
      await loadWorkspace();
    } catch (err) {
      setBannerNotice(err instanceof Error ? err.message : String(err));
    }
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

  const showVaultLockScreen =
    isTauriRuntime() &&
    settings.requireMasterPassword &&
    vaultStatus.initialized &&
    !vaultStatus.unlocked;

  return (
    <div
      className={`flex h-screen w-screen bg-nex-bg text-nex-text ${
        settings.theme === "light" ? "brightness-110" : ""
      }`}
    >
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
              showGroupsPanel={section === "groups"}
              onConnect={handleConnect}
              onTestConnection={handleTestConnectionById}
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
              onCreateGroup={async (name, color) => {
                await api.createGroup(name, null, color);
                await loadWorkspace();
              }}
              onDeleteGroup={async (id) => {
                await api.deleteGroup(id);
                await loadWorkspace();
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
              onTabStatusChange={handleTabStatusChange}
              onNewTabPrompt={() => setSection("connections")}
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
              }}
              onDeleteTunnel={async (id) => {
                await api.deleteTunnel(id);
                await loadWorkspace();
              }}
            />
          )}

          {section === "commands" && (
            <CommandsView
              commands={filteredCommands}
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
              snippets={filteredSnippets}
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
            await loadWorkspace();
          }}
        />
      )}

      {showVaultLockScreen && (
        <MasterPasswordModal
          onUnlock={async (password) => {
            const status = await api.unlockVault(password);
            setVaultStatus(status);
          }}
        />
      )}
    </div>
  );
}

export default App;
