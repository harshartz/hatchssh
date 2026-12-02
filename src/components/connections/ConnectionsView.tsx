import { Play, Star, Edit2, Copy, Trash2, Plus, Server } from "lucide-react";
import type { ConnectionProfile, ServerGroup } from "@/types/nexssh";

interface ConnectionsViewProps {
  title: string;
  connections: ConnectionProfile[];
  groups: ServerGroup[];
  onConnect: (profile: ConnectionProfile) => void;
  onEdit: (profile: ConnectionProfile) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onNewConnection: () => void;
}

export function ConnectionsView({
  title,
  connections,
  groups,
  onConnect,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleFavorite,
  onNewConnection,
}: ConnectionsViewProps) {
  const groupName = (id: string | null) =>
    groups.find((g) => g.id === id)?.name ?? "Ungrouped";

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-nex-text">{title}</h1>
          <p className="text-xs text-nex-muted">
            {connections.length} {connections.length === 1 ? "profile" : "profiles"}
          </p>
        </div>
        <button
          type="button"
          onClick={onNewConnection}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
        >
          <Plus className="h-4 w-4" />
          New Connection
        </button>
      </div>

      {connections.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-nex-border bg-nex-card/40 py-16 text-center">
          <Server className="mb-3 h-10 w-10 text-nex-muted" />
          <div className="text-sm font-semibold text-nex-text">No SSH profiles match this view</div>
          <p className="mt-1 max-w-sm text-xs text-nex-muted">
            Create an SSH connection profile with password, private key, or SSH agent authentication.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {connections.map((conn) => (
            <div
              key={conn.id}
              className="flex flex-col justify-between rounded-xl border border-nex-border bg-nex-card p-4 transition hover:border-nex-primary/50"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-nex-text">{conn.name}</h3>
                    <p className="mt-0.5 font-mono text-xs text-nex-muted">
                      {conn.username}@{conn.host}:{conn.port}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(conn.id)}
                    title="Toggle Favorite"
                    className="rounded p-1 hover:bg-nex-bg"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        conn.isFavorite ? "fill-nex-warning text-nex-warning" : "text-nex-muted"
                      }`}
                    />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-nex-bg px-2 py-0.5 text-nex-accent">
                    {groupName(conn.groupId)}
                  </span>
                  <span className="rounded bg-nex-bg px-2 py-0.5 text-nex-muted">
                    {conn.authMethod}
                  </span>
                  {conn.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-nex-primary/15 px-2 py-0.5 text-nex-primary"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-nex-border pt-3">
                <button
                  type="button"
                  onClick={() => onConnect(conn)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-nex-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-nex-primary/90"
                >
                  <Play className="h-3.5 w-3.5" />
                  Connect
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEdit(conn)}
                    title="Edit"
                    className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(conn.id)}
                    title="Duplicate"
                    className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(conn.id)}
                    title="Delete"
                    className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
