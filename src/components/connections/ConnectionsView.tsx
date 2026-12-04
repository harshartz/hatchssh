import { useMemo, useState } from "react";
import {
  Copy,
  Edit2,
  FolderPlus,
  Play,
  PlugZap,
  Plus,
  Server,
  Star,
  Trash2,
} from "lucide-react";
import type { ConnectionProfile, ServerGroup } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface ConnectionsViewProps {
  title: string;
  connections: ConnectionProfile[];
  groups: ServerGroup[];
  showGroupsPanel?: boolean;
  onConnect: (profile: ConnectionProfile) => void;
  onTestConnection?: (id: string) => Promise<void>;
  onEdit: (profile: ConnectionProfile) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onNewConnection: () => void;
  onCreateGroup?: (name: string, color: string) => Promise<void>;
  onDeleteGroup?: (id: string) => Promise<void>;
}

const GROUP_COLORS = ["#5865F2", "#7C3AED", "#00C2FF", "#22C55E", "#F59E0B", "#EF4444"];

export function ConnectionsView({
  title,
  connections,
  groups,
  showGroupsPanel = false,
  onConnect,
  onTestConnection,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleFavorite,
  onNewConnection,
  onCreateGroup,
  onDeleteGroup,
}: ConnectionsViewProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string>("ALL");
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState("");
  const [groupColor, setGroupColor] = useState(GROUP_COLORS[0]);
  const [groupError, setGroupError] = useState<string | null>(null);

  const visibleConnections = useMemo(() => {
    if (!showGroupsPanel || selectedGroupId === "ALL") return connections;
    if (selectedGroupId === "UNGROUPED") {
      return connections.filter((c) => !c.groupId);
    }
    return connections.filter((c) => c.groupId === selectedGroupId);
  }, [connections, selectedGroupId, showGroupsPanel]);

  const groupName = (id: string | null) =>
    groups.find((g) => g.id === id)?.name ?? "Ungrouped";

  const handleCreateGroup = async () => {
    if (!onCreateGroup) return;
    if (!groupNameInput.trim()) {
      setGroupError("Group name is required.");
      return;
    }
    try {
      setGroupError(null);
      await onCreateGroup(groupNameInput.trim(), groupColor);
      setGroupNameInput("");
      setAddingGroup(false);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-nex-text">{title}</h1>
          <p className="text-xs text-nex-muted">
            {visibleConnections.length}{" "}
            {visibleConnections.length === 1 ? "profile" : "profiles"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {showGroupsPanel && onCreateGroup && (
            <button
              type="button"
              onClick={() => setAddingGroup((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-nex-border bg-nex-card px-3.5 py-2 text-xs font-semibold text-nex-text hover:border-nex-accent"
            >
              <FolderPlus className="h-4 w-4 text-nex-accent" />
              New Group
            </button>
          )}
          <button
            type="button"
            onClick={onNewConnection}
            className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
          >
            <Plus className="h-4 w-4" />
            New Connection
          </button>
        </div>
      </div>

      {showGroupsPanel && (
        <div className="space-y-3">
          {addingGroup && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-nex-border bg-nex-card p-3.5 text-xs">
              <input
                type="text"
                value={groupNameInput}
                onChange={(e) => setGroupNameInput(e.target.value)}
                placeholder="Group name (e.g., Production)..."
                className="flex-1 min-w-[200px] rounded-lg border border-nex-border bg-nex-bg px-3 py-1.5 text-nex-text"
              />
              <div className="flex items-center gap-1.5">
                {GROUP_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setGroupColor(color)}
                    className={`h-5 w-5 rounded-full ${
                      groupColor === color ? "ring-2 ring-white ring-offset-2 ring-offset-nex-card" : ""
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Select color ${color}`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleCreateGroup()}
                className="rounded-lg bg-nex-primary px-3 py-1.5 font-semibold text-white"
              >
                Create Group
              </button>
              {groupError && <span className="text-nex-error">{groupError}</span>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setSelectedGroupId("ALL")}
              className={`rounded-lg px-3 py-1.5 font-semibold ${
                selectedGroupId === "ALL"
                  ? "bg-nex-primary text-white"
                  : "border border-nex-border bg-nex-card text-nex-muted hover:text-nex-text"
              }`}
            >
              All ({connections.length})
            </button>
            {groups.map((grp) => (
              <div
                key={grp.id}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 font-semibold ${
                  selectedGroupId === grp.id
                    ? "bg-nex-primary/20 text-nex-text ring-1 ring-nex-primary"
                    : "border border-nex-border bg-nex-card text-nex-muted hover:text-nex-text"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedGroupId(grp.id)}
                  className="inline-flex items-center gap-2"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: grp.color }}
                  />
                  {grp.name} ({connections.filter((c) => c.groupId === grp.id).length})
                </button>
                {onDeleteGroup && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirmDialog({ title: "Delete group?", message: `"${grp.name}" will be deleted. Its sessions are kept but become ungrouped.`, confirmLabel: "Delete group", danger: true })) {
                        if (selectedGroupId === grp.id) setSelectedGroupId("ALL");
                        void onDeleteGroup(grp.id);
                      }
                    }}
                    title="Delete group"
                    className="text-nex-muted hover:text-nex-error"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSelectedGroupId("UNGROUPED")}
              className={`rounded-lg px-3 py-1.5 font-semibold ${
                selectedGroupId === "UNGROUPED"
                  ? "bg-nex-primary text-white"
                  : "border border-nex-border bg-nex-card text-nex-muted hover:text-nex-text"
              }`}
            >
              Ungrouped ({connections.filter((c) => !c.groupId).length})
            </button>
          </div>
        </div>
      )}

      {visibleConnections.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-nex-border bg-nex-card/40 py-16 text-center">
          <Server className="mb-3 h-10 w-10 text-nex-muted" />
          <div className="text-sm font-semibold text-nex-text">No SSH profiles match this view</div>
          <p className="mt-1 max-w-sm text-xs text-nex-muted">
            Create an SSH connection profile with password, private key, or SSH agent authentication.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleConnections.map((conn) => (
            <div
              key={conn.id}
              className="flex flex-col justify-between rounded-xl border border-nex-border bg-nex-card p-4 transition hover:border-nex-primary/50"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          conn.lastStatus === "online"
                            ? "bg-nex-success"
                            : conn.lastStatus === "offline"
                              ? "bg-nex-error"
                              : "bg-nex-muted"
                        }`}
                        title={`Status: ${conn.lastStatus}`}
                      />
                      <h3 className="text-sm font-semibold text-nex-text">{conn.name}</h3>
                    </div>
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
                  {onTestConnection && (
                    <button
                      type="button"
                      onClick={() => void onTestConnection(conn.id)}
                      title="Test TCP Reachability"
                      className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-bg hover:text-nex-accent"
                    >
                      <PlugZap className="h-3.5 w-3.5" />
                    </button>
                  )}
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
