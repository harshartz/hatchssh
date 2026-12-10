import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  Eye,
  EyeOff,
  File,
  Folder,
  FolderPlus,
  FolderSync,
  HardDrive,
  Home,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Server,
  Trash2,
  Unplug,
  X,
} from "lucide-react";
import { api, isTauriRuntime } from "@/lib/tauri";
import type {
  ConnectionProfile,
  LocalDirectoryListing,
  LocalFileEntry,
  RemoteDirectoryListing,
  TransferProgressEvent,
  TransferRecord,
} from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";
import { toast } from "@/lib/toast";

interface SftpViewProps {
  connections: ConnectionProfile[];
  transfers: TransferRecord[];
}

type Entry = LocalFileEntry;
type Listing = LocalDirectoryListing | RemoteDirectoryListing;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const toolBtn =
  "rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text disabled:pointer-events-none disabled:opacity-40";

// ---------------------------------------------------------------------------
// One file browser pane (used for both the local and the remote side).

interface FilePaneProps {
  title: string;
  icon: LucideIcon;
  iconClass: string;
  headerRight?: ReactNode;
  listing: Listing | null;
  loading: boolean;
  error: string | null;
  includeHidden: boolean;
  /** Shown instead of the file list when there is nothing to browse yet. */
  placeholder?: ReactNode;
  onNavigate: (path: string) => void;
  onHome: () => void;
  onRefresh: () => void;
  onToggleHidden: () => void;
  onCreateFolder: (name: string) => Promise<void>;
  onRename: (entry: Entry, newName: string) => Promise<void>;
  onDelete: (entry: Entry) => void;
  /** Moves entries to the other pane. Disabled (with a hint) until both sides are open. */
  transfer: {
    label: string;
    icon: LucideIcon;
    enabled: boolean;
    disabledHint: string;
    onTransfer: (entries: Entry[]) => void;
  };
  extraTools?: ReactNode;
}

function FilePane({
  title,
  icon: Icon,
  iconClass,
  headerRight,
  listing,
  loading,
  error,
  includeHidden,
  placeholder,
  onNavigate,
  onHome,
  onRefresh,
  onToggleHidden,
  onCreateFolder,
  onRename,
  onDelete,
  transfer,
  extraTools,
}: FilePaneProps) {
  const [pathInput, setPathInput] = useState("");
  const [creating, setCreating] = useState(false);
  const [newFolder, setNewFolder] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchorRef = useRef<string | null>(null);

  useEffect(() => {
    if (listing) setPathInput(listing.currentPath);
    setRenaming(null);
    // Keep selections that still exist (e.g. after a refresh), drop the rest.
    setSelected((prev) => {
      const paths = new Set(listing?.entries.map((e) => e.path));
      return new Set([...prev].filter((p) => paths.has(p)));
    });
  }, [listing]);

  const entries = listing?.entries ?? [];
  const selectedEntries = entries.filter((e) => selected.has(e.path));

  /** Click = select one, Ctrl/Cmd+click = toggle, Shift+click = range. */
  const handleSelect = (entry: Entry, e: React.MouseEvent) => {
    if (e.shiftKey && anchorRef.current) {
      const a = entries.findIndex((x) => x.path === anchorRef.current);
      const b = entries.findIndex((x) => x.path === entry.path);
      if (a !== -1 && b !== -1) {
        const [from, to] = a < b ? [a, b] : [b, a];
        setSelected(new Set(entries.slice(from, to + 1).map((x) => x.path)));
        return;
      }
    }
    anchorRef.current = entry.path;
    if (e.ctrlKey || e.metaKey) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(entry.path)) next.delete(entry.path);
        else next.add(entry.path);
        return next;
      });
    } else {
      setSelected(new Set([entry.path]));
    }
  };

  const canTransfer = transfer.enabled && selectedEntries.length > 0;

  const browsing = !placeholder;

  const submitFolder = async () => {
    const name = newFolder.trim();
    if (!name) return;
    await onCreateFolder(name);
    setNewFolder("");
    setCreating(false);
  };

  const submitRename = async (entry: Entry) => {
    const name = renameValue.trim();
    setRenaming(null);
    if (name && name !== entry.name) await onRename(entry, name);
  };

  return (
    <div className="flex min-h-0 flex-col rounded-xl border border-nex-border bg-nex-card">
      <div className="flex items-center justify-between gap-2 border-b border-nex-border px-4 py-2.5 text-xs font-semibold text-nex-text">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} />
          <span className="truncate">{title}</span>
          {headerRight}
        </div>
        {browsing && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!canTransfer}
              onClick={() => transfer.onTransfer(selectedEntries)}
              title={
                !transfer.enabled
                  ? transfer.disabledHint
                  : selectedEntries.length === 0
                    ? `Select files or folders, then click to ${transfer.label.toLowerCase()} (or double-click a file)`
                    : `${transfer.label} ${selectedEntries.length} selected item(s)`
              }
              className="mr-1 inline-flex items-center gap-1.5 rounded-md bg-nex-primary px-2.5 py-1 font-semibold text-white shadow-sm hover:bg-nex-primary/90 disabled:bg-nex-bg disabled:text-nex-muted disabled:shadow-none"
            >
              <transfer.icon className="h-3.5 w-3.5" />
              {transfer.label}
              {selectedEntries.length > 0 && ` (${selectedEntries.length})`}
            </button>
            <button type="button" title="Home directory" onClick={onHome} className={toolBtn}>
              <Home className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Parent directory"
              disabled={!listing?.parentPath}
              onClick={() => listing?.parentPath && onNavigate(listing.parentPath)}
              className={toolBtn}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={includeHidden ? "Hide hidden files" : "Show hidden files"}
              onClick={onToggleHidden}
              className={toolBtn}
            >
              {includeHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title="New folder"
              disabled={!listing}
              onClick={() => setCreating((v) => !v)}
              className={toolBtn}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button type="button" title="Refresh" onClick={onRefresh} className={toolBtn}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            {extraTools}
          </div>
        )}
      </div>

      {!browsing ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nex-muted">
          {placeholder}
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onNavigate(pathInput);
            }}
            className="border-b border-nex-border bg-nex-bg/60 px-3 py-2"
          >
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              spellCheck={false}
              className="w-full rounded border border-nex-border bg-nex-card px-2.5 py-1 font-mono text-xs text-nex-text focus:border-nex-primary focus:outline-none"
            />
          </form>

          {creating && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitFolder();
              }}
              className="flex animate-slide-down items-center gap-2 border-b border-nex-border bg-nex-bg/80 px-3 py-2 text-xs"
            >
              <input
                type="text"
                autoFocus
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setCreating(false)}
                placeholder="New folder name..."
                className="flex-1 rounded border border-nex-border bg-nex-card px-2.5 py-1 text-nex-text focus:border-nex-primary focus:outline-none"
              />
              <button type="submit" className="rounded bg-nex-primary px-2.5 py-1 font-semibold text-white">
                Create
              </button>
            </form>
          )}

          {error && (
            <div className="flex items-start gap-2 border-b border-nex-error/40 bg-nex-error/10 px-3 py-2 text-xs text-nex-error">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <div className="relative flex-1 divide-y divide-nex-border/60 overflow-y-auto text-xs">
            {!listing && loading && (
              <div className="flex items-center justify-center gap-2 p-8 text-nex-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading…
              </div>
            )}
            {entries.map((entry, i) => (
              <div
                key={entry.path}
                // Opening a folder cascades its rows in; only the first screenful waits its turn.
                style={{ animationDelay: `${Math.min(i, 16) * 12}ms` }}
                onDoubleClick={() => {
                  if (entry.isDir) onNavigate(entry.path);
                  else if (transfer.enabled) transfer.onTransfer([entry]);
                }}
                className={`group flex animate-row-in select-none items-center justify-between px-3 py-1.5 ${
                  selected.has(entry.path) ? "bg-nex-primary/15" : "hover:bg-nex-bg/50"
                }`}
              >
                {renaming === entry.path ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitRename(entry);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    {entry.isDir ? (
                      <Folder className="h-4 w-4 shrink-0 text-nex-accent" />
                    ) : (
                      <File className="h-4 w-4 shrink-0 text-nex-muted" />
                    )}
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                      onBlur={() => setRenaming(null)}
                      onFocus={(e) => {
                        const dot = entry.isDir ? -1 : renameValue.lastIndexOf(".");
                        e.target.setSelectionRange(0, dot > 0 ? dot : renameValue.length);
                      }}
                      className="min-w-0 flex-1 rounded border border-nex-primary bg-nex-bg px-1.5 py-0.5 text-nex-text focus:outline-none"
                    />
                    <button
                      type="submit"
                      onMouseDown={(e) => e.preventDefault()}
                      title="Save name"
                      className="text-nex-success"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => handleSelect(entry, e)}
                    className="flex min-w-0 flex-1 cursor-default items-center gap-2.5 py-0.5 text-left active:!scale-100"
                    title={entry.isSymlink ? `${entry.name} (link)` : entry.name}
                  >
                    {entry.isDir ? (
                      <Folder className="h-4 w-4 shrink-0 text-nex-accent" />
                    ) : (
                      <File className="h-4 w-4 shrink-0 text-nex-muted" />
                    )}
                    <span className="truncate font-medium text-nex-text">{entry.name}</span>
                    {entry.isSymlink && <Link2 className="h-3 w-3 shrink-0 text-nex-muted" />}
                  </button>
                )}
                <div className="flex shrink-0 items-center gap-3 pl-2 text-[12px] text-nex-muted">
                  <span className="font-mono">{entry.permissions}</span>
                  <span className="w-16 text-right font-mono">{entry.isDir ? "DIR" : formatBytes(entry.size)}</span>
                  {transfer.enabled && (
                    <button
                      type="button"
                      onClick={() => transfer.onTransfer([entry])}
                      title={`${transfer.label} ${entry.name}`}
                      aria-label={`${transfer.label} ${entry.name}`}
                      className="text-nex-primary hover:text-nex-accent"
                    >
                      <transfer.icon className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRenameValue(entry.name);
                      setRenaming(entry.path);
                    }}
                    title="Rename"
                    className="hover:text-nex-text"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => onDelete(entry)} title="Delete" className="hover:text-nex-error">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {listing && listing.entries.length === 0 && (
              <div className="p-6 text-center text-nex-muted">Folder is empty.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Load listings for one side, tracking loading/error state. */
function useListing<T extends Listing>(load: (path: string, hidden: boolean) => Promise<T>) {
  const [listing, setListing] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includeHidden, setIncludeHidden] = useState(false);
  const seq = useRef(0);

  const open = useCallback(
    async (path: string, hidden = includeHidden) => {
      const ticket = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const next = await load(path, hidden);
        if (ticket === seq.current) setListing(next);
      } catch (err) {
        if (ticket === seq.current) setError(errText(err));
      } finally {
        if (ticket === seq.current) setLoading(false);
      }
    },
    [load, includeHidden]
  );

  const refresh = useCallback(() => open(listing?.currentPath ?? ""), [open, listing]);

  const toggleHidden = useCallback(() => {
    const next = !includeHidden;
    setIncludeHidden(next);
    void open(listing?.currentPath ?? "", next);
  }, [includeHidden, open, listing]);

  const reset = useCallback(() => {
    seq.current += 1;
    setListing(null);
    setError(null);
    setLoading(false);
  }, []);

  return { listing, loading, error, setError, includeHidden, open, refresh, toggleHidden, reset };
}

interface ActiveTransfer extends TransferProgressEvent {
  status: "running" | "failed";
  error?: string;
}

export function SftpView({ connections, transfers: initialTransfers }: SftpViewProps) {
  const desktop = isTauriRuntime();
  const [selectedConnId, setSelectedConnId] = useState("");
  const [history, setHistory] = useState<TransferRecord[]>(initialTransfers);
  const [active, setActive] = useState<Record<string, ActiveTransfer>>({});
  const selectedConn = connections.find((c) => c.id === selectedConnId);

  const local = useListing<LocalDirectoryListing>(
    useCallback((path, hidden) => api.listLocalDirectory(path, hidden), [])
  );
  const remote = useListing<RemoteDirectoryListing>(
    useCallback(
      (path, hidden) => api.sftpListDirectory(selectedConnId, path, hidden),
      [selectedConnId]
    )
  );

  // Local side starts in the home folder.
  const { open: openLocal } = local;
  useEffect(() => {
    if (!desktop) return;
    void api
      .getLocalHomeDir()
      .then((home) => openLocal(home))
      .catch((err) => local.setError(errText(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  // Connecting = listing the remote home folder of the selected server.
  const { open: openRemote, reset: resetRemote } = remote;
  useEffect(() => {
    resetRemote();
    if (desktop && selectedConnId) void openRemote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConnId, desktop]);

  // Live progress for running transfers.
  useEffect(() => {
    if (!desktop) return;
    let off: (() => void) | undefined;
    let disposed = false;
    void listen<TransferProgressEvent>("sftp://progress", (event) => {
      const p = event.payload;
      setActive((prev) => {
        if (prev[p.transferId]?.status === "failed") return prev;
        // The first real progress event replaces the "preparing…" placeholder row.
        const next = Object.fromEntries(
          Object.entries(prev).filter(
            ([id, t]) => !(id.startsWith("pending-") && t.status === "running" && t.name === p.name && t.direction === p.direction)
          )
        );
        return { ...next, [p.transferId]: { ...p, status: "running" } };
      });
    }).then((unlisten) => {
      if (disposed) unlisten();
      else off = unlisten;
    });
    return () => {
      disposed = true;
      off?.();
    };
  }, [desktop]);

  const refreshHistory = useCallback(() => {
    void api.listTransfers().then(setHistory).catch(() => undefined);
  }, []);

  /** Transfer one item; resolves to whether it succeeded. */
  const transferOne = async (direction: "upload" | "download", entry: Entry, destination: Listing): Promise<boolean> => {
    const tempId = `pending-${crypto.randomUUID()}`;
    const clear = (id: string) =>
      setActive((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    setActive((prev) => ({
      ...prev,
      [tempId]: {
        transferId: tempId,
        connectionId: selectedConnId,
        direction,
        name: entry.name,
        currentFile: entry.name,
        bytesDone: 0,
        bytesTotal: entry.isDir ? 0 : entry.size,
        status: "running",
      },
    }));
    try {
      const record =
        direction === "upload"
          ? await api.sftpUpload(selectedConnId, entry.path, destination.currentPath)
          : await api.sftpDownload(selectedConnId, entry.path, destination.currentPath);
      clear(tempId);
      clear(record.id);
      return true;
    } catch (err) {
      // Replace this item's running row with a failed row that stays until dismissed.
      setActive((prev) => {
        const next = Object.fromEntries(
          Object.entries(prev).filter(
            ([id, t]) => id !== tempId && !(t.status === "running" && t.name === entry.name && t.direction === direction)
          )
        );
        return {
          ...next,
          [tempId]: {
            transferId: tempId,
            connectionId: selectedConnId,
            direction,
            name: entry.name,
            currentFile: entry.name,
            bytesDone: 0,
            bytesTotal: 0,
            status: "failed",
            error: errText(err),
          },
        };
      });
      return false;
    }
  };

  const runTransfer = async (direction: "upload" | "download", items: Entry[], destination: Listing | null) => {
    if (!selectedConnId || !destination || items.length === 0) return;
    const existing = new Set(destination.entries.map((e) => e.name));
    const clashes = items.filter((e) => existing.has(e.name));
    if (
      clashes.length > 0 &&
      !(await confirmDialog({
        title: "Replace existing items?",
        message:
          clashes.length === 1
            ? `"${clashes[0].name}" already exists in ${destination.currentPath} and will be overwritten.`
            : `${clashes.length} items already exist in ${destination.currentPath} and will be overwritten: ${clashes
                .slice(0, 5)
                .map((e) => e.name)
                .join(", ")}${clashes.length > 5 ? ", …" : ""}`,
        confirmLabel: "Replace",
        danger: true,
      }))
    )
      return;

    let done = 0;
    for (const entry of items) {
      if (await transferOne(direction, entry, destination)) done++;
    }
    if (done > 0) {
      const what = done === 1 && items.length === 1 ? items[0].name : `${done} of ${items.length} items`;
      toast(direction === "upload" ? "Upload complete" : "Download complete", {
        detail: `${what} → ${destination.currentPath}`,
      });
    }
    if (direction === "upload") void remote.refresh();
    else void local.refresh();
    refreshHistory();
  };

  const confirmDelete = (where: string, entry: Entry) =>
    confirmDialog({
      title: `Delete from ${where}?`,
      message: `"${entry.name}"${entry.isDir ? " and everything inside it" : ""} will be permanently deleted. This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
    });

  const activeList = Object.values(active);

  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">SFTP File Manager</h1>
          <p className="text-xs text-nex-muted">
            Select files on one side, then click Upload or Download, or double-click a file to send it to the other side.
          </p>
        </div>
        <select
          value={selectedConnId}
          onChange={(e) => setSelectedConnId(e.target.value)}
          className="rounded-lg border border-nex-border bg-nex-card px-3 py-2 text-xs text-nex-text focus:border-nex-primary focus:outline-none"
        >
          <option value="">Select a server...</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.username}@{c.host})
            </option>
          ))}
        </select>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
        <FilePane
          title="This Computer"
          icon={HardDrive}
          iconClass="text-nex-accent"
          listing={local.listing}
          loading={local.loading}
          error={local.error}
          includeHidden={local.includeHidden}
          placeholder={
            desktop ? undefined : (
              <>
                Local browsing runs in the desktop app (
                <code className="font-mono text-nex-accent">npx tauri dev</code>).
              </>
            )
          }
          onNavigate={(p) => void local.open(p)}
          onHome={() => void api.getLocalHomeDir().then((h) => local.open(h))}
          onRefresh={() => void local.refresh()}
          onToggleHidden={local.toggleHidden}
          onCreateFolder={async (name) => {
            if (!local.listing) return;
            try {
              await api.createLocalDirectory(local.listing.currentPath, name);
              await local.refresh();
            } catch (err) {
              local.setError(errText(err));
            }
          }}
          onRename={async (entry, name) => {
            try {
              await api.renameLocalEntry(entry.path, name);
              await local.refresh();
            } catch (err) {
              local.setError(errText(err));
            }
          }}
          onDelete={async (entry) => {
            if (!(await confirmDelete("your computer", entry))) return;
            try {
              await api.deleteLocalEntry(entry.path);
              await local.refresh();
            } catch (err) {
              local.setError(errText(err));
            }
          }}
          transfer={{
            label: "Upload",
            icon: ArrowUpFromLine,
            enabled: !!remote.listing,
            disabledHint: "Select a server on the right first",
            onTransfer: (items) => void runTransfer("upload", items, remote.listing),
          }}
        />

        <FilePane
          title={selectedConn ? selectedConn.name : "Remote Server"}
          icon={Server}
          iconClass="text-nex-primary"
          headerRight={
            selectedConn && (
              <span className="truncate font-mono text-[12px] font-normal text-nex-accent">
                {selectedConn.username}@{selectedConn.host}:{selectedConn.port}
              </span>
            )
          }
          listing={remote.listing}
          loading={remote.loading}
          error={remote.error}
          includeHidden={remote.includeHidden}
          placeholder={
            !desktop ? (
              "Remote browsing runs in the desktop app."
            ) : !selectedConn ? (
              <>
                <FolderSync className="mb-2 h-8 w-8" />
                Select a server above to browse its files over SFTP.
              </>
            ) : remote.loading && !remote.listing ? (
              <>
                <Loader2 className="mb-2 h-6 w-6 animate-spin text-nex-primary" />
                Connecting to {selectedConn.name}…
              </>
            ) : !remote.listing && remote.error ? (
              <>
                <AlertTriangle className="mb-2 h-7 w-7 text-nex-error" />
                <p className="font-semibold text-nex-text">Could not open SFTP on {selectedConn.name}</p>
                <p className="mt-1 max-w-sm break-words text-nex-error">{remote.error}</p>
                <button
                  type="button"
                  onClick={() => void remote.open("")}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-nex-primary px-3 py-1.5 font-semibold text-white hover:bg-nex-primary/90"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </>
            ) : undefined
          }
          onNavigate={(p) => void remote.open(p)}
          onHome={() => void remote.open("")}
          onRefresh={() => void remote.refresh()}
          onToggleHidden={remote.toggleHidden}
          onCreateFolder={async (name) => {
            if (!remote.listing) return;
            try {
              await api.sftpCreateDirectory(selectedConnId, remote.listing.currentPath, name);
              await remote.refresh();
            } catch (err) {
              remote.setError(errText(err));
            }
          }}
          onRename={async (entry, name) => {
            try {
              await api.sftpRename(selectedConnId, entry.path, name);
              await remote.refresh();
            } catch (err) {
              remote.setError(errText(err));
            }
          }}
          onDelete={async (entry) => {
            if (!(await confirmDelete(selectedConn?.name ?? "the server", entry))) return;
            try {
              await api.sftpDelete(selectedConnId, entry.path);
              await remote.refresh();
            } catch (err) {
              remote.setError(errText(err));
            }
          }}
          transfer={{
            label: "Download",
            icon: ArrowDownToLine,
            enabled: !!local.listing,
            disabledHint: "Open a local folder on the left first",
            onTransfer: (items) => void runTransfer("download", items, local.listing),
          }}
          extraTools={
            <button
              type="button"
              title="Disconnect SFTP"
              onClick={() => {
                void api.sftpDisconnect(selectedConnId);
                setSelectedConnId("");
              }}
              className={toolBtn}
            >
              <Unplug className="h-3.5 w-3.5" />
            </button>
          }
        />
      </div>

      {(activeList.length > 0 || history.length > 0) && (
        <div className="rounded-xl border border-nex-border bg-nex-card px-4 py-3">
          <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-nex-muted">Transfers</div>
          <div className="max-h-40 space-y-1.5 overflow-y-auto text-[12px]">
            {activeList.map((t) => {
              const pct = t.bytesTotal > 0 ? Math.min(100, (t.bytesDone / t.bytesTotal) * 100) : null;
              const DirIcon = t.direction === "upload" ? ArrowUpFromLine : ArrowDownToLine;
              return (
                // A row that turns into a failure shakes once.
                <div key={t.transferId} className={t.status === "failed" ? "animate-shake" : "animate-fade-in"}>
                  <div className="flex items-center gap-2">
                    <DirIcon className={`h-3.5 w-3.5 shrink-0 ${t.status === "failed" ? "text-nex-error" : "text-nex-primary"}`} />
                    <span className="truncate font-mono text-nex-text">{t.name}</span>
                    {t.status === "running" && t.currentFile && t.currentFile !== t.name && (
                      <span className="truncate text-nex-muted">· {t.currentFile}</span>
                    )}
                    <span className="ml-auto shrink-0 font-mono text-nex-muted">
                      {t.status === "failed"
                        ? "failed"
                        : pct === null
                          ? "preparing…"
                          : `${formatBytes(t.bytesDone)} / ${formatBytes(t.bytesTotal)}`}
                    </span>
                    {t.status === "failed" && (
                      <button
                        type="button"
                        title="Dismiss"
                        onClick={() =>
                          setActive((prev) => {
                            const next = { ...prev };
                            delete next[t.transferId];
                            return next;
                          })
                        }
                        className="shrink-0 text-nex-muted hover:text-nex-text"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {t.status === "failed" ? (
                    <div className="mt-0.5 break-words pl-5 text-nex-error">{t.error}</div>
                  ) : (
                    <div className="mt-1 ml-5 h-1 overflow-hidden rounded-full bg-nex-bg">
                      <div
                        className={`h-full rounded-full bg-nex-primary transition-[width] duration-200 ${pct === null ? "w-1/3 animate-pulse" : "progress-shimmer"}`}
                        style={pct === null ? undefined : { width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {history.slice(0, 8).map((t) => (
              <div key={t.id} className="flex items-center gap-2 text-nex-muted">
                {t.direction === "upload" ? (
                  <ArrowUpFromLine className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ArrowDownToLine className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate font-mono" title={`${t.localPath} ⇄ ${t.remotePath}`}>
                  {t.direction === "upload" ? t.remotePath : t.localPath}
                </span>
                <span className="ml-auto shrink-0 font-mono">{formatBytes(t.bytesTransferred)}</span>
                <span
                  className={`w-16 shrink-0 text-right ${
                    t.status === "completed" ? "text-nex-success" : t.status === "failed" ? "text-nex-error" : "text-nex-accent"
                  }`}
                >
                  {t.status === "completed" ? (
                    <span className="inline-flex items-center gap-1">
                      {/* Finished transfers draw their checkmark. */}
                      <svg viewBox="0 0 24 24" className="check-draw h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="4 12 10 18 20 6" />
                      </svg>
                      done
                    </span>
                  ) : (
                    t.status
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
