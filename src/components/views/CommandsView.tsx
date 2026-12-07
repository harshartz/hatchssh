import { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Edit2,
  Plus,
  ShieldAlert,
  Star,
  TerminalSquare,
  Trash2,
  X,
} from "lucide-react";
import type { CommandItem, UpsertCommandPayload } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface CommandsViewProps {
  commands: CommandItem[];
  onSaveCommand: (payload: UpsertCommandPayload) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onDeleteCommand: (id: string) => Promise<void>;
}

const CATEGORIES = ["ALL", "SYSTEM", "NETWORK", "DOCKER", "SERVICES", "CUSTOM"];

export function CommandsView({
  commands,
  onSaveCommand,
  onToggleFavorite,
  onDeleteCommand,
}: CommandsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("CUSTOM");
  const [commandBody, setCommandBody] = useState("");
  const [description, setDescription] = useState("");
  const [isMutating, setIsMutating] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleCommands = useMemo(() => {
    if (categoryFilter === "ALL") return commands;
    return commands.filter((c) => c.category.toUpperCase() === categoryFilter);
  }, [commands, categoryFilter]);

  const openCreate = () => {
    setEditingId(undefined);
    setName("");
    setCategory("CUSTOM");
    setCommandBody("");
    setDescription("");
    setIsMutating(false);
    setIsFavorite(false);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (cmd: CommandItem) => {
    setEditingId(cmd.id);
    setName(cmd.name);
    setCategory(cmd.category);
    setCommandBody(cmd.command);
    setDescription(cmd.description);
    setIsMutating(cmd.isMutating);
    setIsFavorite(cmd.isFavorite);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !commandBody.trim()) {
      setError("Command name and command body are required.");
      return;
    }
    try {
      await onSaveCommand({
        id: editingId,
        name: name.trim(),
        category,
        command: commandBody.trim(),
        description: description.trim(),
        isMutating,
        isFavorite,
      });
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyCommand = async (cmd: CommandItem) => {
    await navigator.clipboard?.writeText(cmd.command).catch(() => undefined);
    setCopiedId(cmd.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">Command Library</h1>
          <p className="text-xs text-nex-muted">
            Reusable operational commands. Mutating commands always require explicit confirmation before remote execution.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
        >
          <Plus className="h-4 w-4" />
          New Command
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              categoryFilter === cat
                ? "bg-nex-primary text-white"
                : "border border-nex-border bg-nex-card text-nex-muted hover:text-nex-text"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {visibleCommands.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <TerminalSquare className="mx-auto mb-3 h-9 w-9 text-nex-accent" />
          <p className="text-sm font-semibold text-nex-text">No Saved Commands</p>
          <p className="mt-1 text-xs text-nex-muted">
            Seeded SYSTEM, NETWORK, DOCKER, and SERVICES templates load from SQLite when running via Tauri, or add custom commands above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {visibleCommands.map((cmd) => (
            <div key={cmd.id} className="rounded-xl border border-nex-border bg-nex-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-nex-text">{cmd.name}</span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-nex-bg px-2 py-0.5 text-[12px] font-semibold text-nex-accent">
                    {cmd.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => void onToggleFavorite(cmd.id)}
                    title="Toggle Favorite"
                    className="rounded p-1 hover:bg-nex-bg"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        cmd.isFavorite ? "fill-nex-warning text-nex-warning" : "text-nex-muted"
                      }`}
                    />
                  </button>
                </div>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-nex-bg p-2.5 font-mono text-xs text-nex-text">
                {cmd.command}
              </pre>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-nex-muted">
                <div className="flex items-center gap-2">
                  <span>{cmd.description}</span>
                  {cmd.isMutating && (
                    <span className="inline-flex items-center gap-1 text-nex-warning">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Modifies System
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyCommand(cmd)}
                    title="Copy command"
                    className="inline-flex items-center gap-1 rounded border border-nex-border px-2 py-1 text-[12px] text-nex-text hover:border-nex-accent"
                  >
                    {copiedId === cmd.id ? (
                      <Check className="h-3 w-3 text-nex-success" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedId === cmd.id ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(cmd)}
                    title="Edit command"
                    className="rounded p-1 hover:bg-nex-bg hover:text-nex-text"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirmDialog({ title: "Delete command?", message: `"${cmd.name}" will be removed from your library.`, confirmLabel: "Delete", danger: true })) {
                        void onDeleteCommand(cmd.id);
                      }
                    }}
                    title="Delete command"
                    className="rounded p-1 hover:bg-nex-error/15 hover:text-nex-error"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-nex-border bg-nex-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-nex-border px-6 py-4">
              <h2 className="text-base font-bold text-nex-text">
                {editingId ? "Edit Command" : "New Operational Command"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-nex-muted hover:text-nex-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-6 text-xs">
              {error && (
                <div className="rounded-lg border border-nex-error/40 bg-nex-error/10 px-3 py-2 text-nex-error">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Check Nginx Status"
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  >
                    {CATEGORIES.filter((c) => c !== "ALL").map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">Shell Command</label>
                <textarea
                  rows={3}
                  value={commandBody}
                  onChange={(e) => setCommandBody(e.target.value)}
                  placeholder="systemctl status nginx --no-pager"
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                />
              </div>
              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-nex-text">
                  <input
                    type="checkbox"
                    checked={isMutating}
                    onChange={(e) => setIsMutating(e.target.checked)}
                    className="h-4 w-4 rounded border-nex-border bg-nex-bg"
                  />
                  Modifies system state (require confirmation)
                </label>
                <label className="inline-flex items-center gap-2 text-nex-text">
                  <input
                    type="checkbox"
                    checked={isFavorite}
                    onChange={(e) => setIsFavorite(e.target.checked)}
                    className="h-4 w-4 rounded border-nex-border bg-nex-bg"
                  />
                  Favorite
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-nex-border px-6 py-4 text-xs">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-nex-border px-4 py-2 text-nex-muted hover:text-nex-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="rounded-lg bg-nex-primary px-4 py-2 font-semibold text-white hover:bg-nex-primary/90"
              >
                Save Command
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
