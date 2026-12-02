import {
  Server,
  CheckCircle2,
  XCircle,
  Terminal,
  Star,
  FolderTree,
  Clock,
  Play,
  Plus,
} from "lucide-react";
import type {
  ConnectionProfile,
  DashboardStats,
  ServerGroup,
  SessionHistoryRecord,
} from "@/types/nexssh";

interface DashboardViewProps {
  stats: DashboardStats;
  connections: ConnectionProfile[];
  groups: ServerGroup[];
  history: SessionHistoryRecord[];
  onConnect: (profile: ConnectionProfile) => void;
  onNewConnection: () => void;
  onNavigateConnections: () => void;
}

export function DashboardView({
  stats,
  connections,
  groups,
  history,
  onConnect,
  onNewConnection,
  onNavigateConnections,
}: DashboardViewProps) {
  const favorites = connections.filter((c) => c.isFavorite).slice(0, 6);
  const recent = [...connections]
    .sort((a, b) => (b.lastConnectedAt ?? b.updatedAt).localeCompare(a.lastConnectedAt ?? a.updatedAt))
    .slice(0, 6);

  const metricCards = [
    { label: "Total Servers", value: stats.totalServers, icon: Server, color: "text-nex-accent" },
    { label: "Online", value: stats.onlineServers, icon: CheckCircle2, color: "text-nex-success" },
    { label: "Offline", value: stats.offlineServers, icon: XCircle, color: "text-nex-error" },
    { label: "Active Sessions", value: stats.activeSessions, icon: Terminal, color: "text-nex-primary" },
  ];

  return (
    <div className="space-y-6 p-6 overflow-y-auto h-full">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-nex-text">Infrastructure Overview</h1>
          <p className="text-sm text-nex-muted">
            Manage SSH connections, monitor session activity, and launch workspaces.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateConnections}
            className="rounded-lg border border-nex-border bg-nex-card px-4 py-2 text-xs font-semibold text-nex-text hover:border-nex-primary"
          >
            Browse All Connections
          </button>
          <button
            type="button"
            onClick={onNewConnection}
            className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-4 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
          >
            <Plus className="h-4 w-4" />
            Add Server
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-nex-border bg-nex-card p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-nex-muted">
                  {card.label}
                </span>
                <Icon className={`h-5 w-5 ${card.color}`} />
              </div>
              <div className="mt-3 text-3xl font-bold text-nex-text">{card.value}</div>
            </div>
          );
        })}
      </div>

      {/* Favorites & Server Groups */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-nex-border bg-nex-card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-nex-text">
              <Star className="h-4 w-4 text-nex-warning" />
              Favorite Servers
            </h2>
            <span className="text-xs text-nex-muted">{favorites.length} pinned</span>
          </div>
          {favorites.length === 0 ? (
            <div className="rounded-lg border border-dashed border-nex-border p-8 text-center text-sm text-nex-muted">
              No favorite servers yet. Star any SSH profile to pin it here for one-click access.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {favorites.map((conn) => (
                <div
                  key={conn.id}
                  className="flex items-center justify-between rounded-lg border border-nex-border bg-nex-bg/70 p-3.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-nex-text">{conn.name}</div>
                    <div className="truncate font-mono text-xs text-nex-muted">
                      {conn.username}@{conn.host}:{conn.port}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onConnect(conn)}
                    className="ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-nex-primary/20 px-3 py-1.5 text-xs font-semibold text-nex-accent hover:bg-nex-primary/30"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Connect
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-nex-border bg-nex-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-nex-text">
              <FolderTree className="h-4 w-4 text-nex-secondary" />
              Server Groups
            </h2>
            <span className="text-xs text-nex-muted">{groups.length} groups</span>
          </div>
          {groups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-nex-border p-6 text-center text-xs text-nex-muted">
              Create groups like Production, Staging, and Development to organize infrastructure.
            </div>
          ) : (
            <ul className="space-y-2">
              {groups.map((grp) => (
                <li
                  key={grp.id}
                  className="flex items-center justify-between rounded-lg border border-nex-border bg-nex-bg/60 px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2 text-nex-text">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: grp.color }}
                    />
                    {grp.name}
                  </span>
                  <span className="text-xs text-nex-muted">
                    {connections.filter((c) => c.groupId === grp.id).length}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recently Accessed & Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-nex-border bg-nex-card p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-nex-text">
            <Clock className="h-4 w-4 text-nex-accent" />
            Recently Configured / Accessed Servers
          </h2>
          {recent.length === 0 ? (
            <p className="text-sm text-nex-muted">Add your first SSH connection to get started.</p>
          ) : (
            <div className="space-y-2">
              {recent.map((conn) => (
                <div
                  key={conn.id}
                  className="flex items-center justify-between rounded-lg border border-nex-border bg-nex-bg/50 px-3.5 py-2.5"
                >
                  <div>
                    <div className="text-sm font-medium text-nex-text">{conn.name}</div>
                    <div className="font-mono text-xs text-nex-muted">
                      {conn.username}@{conn.host}:{conn.port}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onConnect(conn)}
                    className="rounded-md border border-nex-border px-2.5 py-1 text-xs font-medium text-nex-text hover:border-nex-accent hover:text-nex-accent"
                  >
                    Open Shell
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-nex-border bg-nex-card p-5">
          <h2 className="mb-4 text-sm font-semibold text-nex-text">Recent Session Activity</h2>
          {history.length === 0 ? (
            <p className="text-sm text-nex-muted">
              No session history recorded yet. Connection timestamps are audited here without logging terminal contents.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {history.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between rounded-lg border border-nex-border bg-nex-bg/50 px-3 py-2"
                >
                  <div>
                    <span className="font-semibold text-nex-text">{item.connectionName}</span>
                    <span className="ml-2 font-mono text-nex-muted">
                      {item.username}@{item.host}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      item.status === "connected"
                        ? "bg-nex-success/15 text-nex-success"
                        : "bg-nex-muted/15 text-nex-muted"
                    }`}
                  >
                    {item.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
