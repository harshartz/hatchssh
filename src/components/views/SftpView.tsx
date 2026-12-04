import { useCallback, useEffect, useState } from "react";
import {
  ArrowUp,
  Eye,
  EyeOff,
  File,
  Folder,
  FolderPlus,
  FolderSync,
  HardDrive,
  Home,
  Pencil,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import { api, isTauriRuntime } from "@/lib/tauri";
import type {
  ConnectionProfile,
  LocalDirectoryListing,
  TransferRecord,
} from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface SftpViewProps {
  connections: ConnectionProfile[];
  transfers: TransferRecord[];
}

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

export function SftpView({ connections, transfers }: SftpViewProps) {
  const [selectedConnId, setSelectedConnId] = useState("");
  const [localListing, setLocalListing] = useState<LocalDirectoryListing | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);

  const loadLocalDir = useCallback(
    async (targetPath: string, hidden = includeHidden) => {
      if (!isTauriRuntime()) return;
      setLoadingLocal(true);
      setLocalError(null);
      try {
        const listing = await api.listLocalDirectory(targetPath, hidden);
        setLocalListing(listing);
        setPathInput(listing.currentPath);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingLocal(false);
      }
    },
    [includeHidden]
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void api
      .getLocalHomeDir()
      .then((home) => loadLocalDir(home, false))
      .catch((err) => setLocalError(err instanceof Error ? err.message : String(err)));
  }, [loadLocalDir]);

  const handleCreateFolder = async () => {
    if (!localListing || !newFolderName.trim()) return;
    try {
      await api.createLocalDirectory(localListing.currentPath, newFolderName.trim());
      setNewFolderName("");
      setCreatingFolder(false);
      await loadLocalDir(localListing.currentPath);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameEntry = async (oldPath: string, currentName: string) => {
    const nextName = window.prompt(`Rename "${currentName}" to:`, currentName);
    if (!nextName || nextName.trim() === currentName) return;
    try {
      await api.renameLocalEntry(oldPath, nextName.trim());
      if (localListing) await loadLocalDir(localListing.currentPath);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteEntry = async (entryPath: string, name: string) => {
    if (!(await confirmDialog({ title: "Delete from disk?", message: `"${name}" will be permanently deleted from your computer. This cannot be undone.`, confirmLabel: "Delete", danger: true }))) return;
    try {
      await api.deleteLocalEntry(entryPath);
      if (localListing) await loadLocalDir(localListing.currentPath);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const selectedConn = connections.find((c) => c.id === selectedConnId);

  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">SFTP File Manager</h1>
          <p className="text-xs text-nex-muted">
            Dual-pane local filesystem & remote SFTP browser with audited transfer history.
          </p>
        </div>
        <select
          value={selectedConnId}
          onChange={(e) => setSelectedConnId(e.target.value)}
          className="rounded-lg border border-nex-border bg-nex-card px-3 py-2 text-xs text-nex-text focus:border-nex-primary focus:outline-none"
        >
          <option value="">Select target SSH server...</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.username}@{c.host})
            </option>
          ))}
        </select>
      </div>

      <div className="grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Local Filesystem Pane */}
        <div className="flex min-h-0 flex-col rounded-xl border border-nex-border bg-nex-card">
          <div className="flex items-center justify-between border-b border-nex-border px-4 py-2.5 text-xs font-semibold text-nex-text">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-nex-accent" />
              Local Filesystem
            </div>
            {isTauriRuntime() && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title="Home directory"
                  onClick={async () => {
                    const home = await api.getLocalHomeDir();
                    await loadLocalDir(home);
                  }}
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  <Home className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Parent directory"
                  disabled={!localListing?.parentPath}
                  onClick={() => localListing?.parentPath && void loadLocalDir(localListing.parentPath)}
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Toggle hidden files"
                  onClick={() => {
                    const next = !includeHidden;
                    setIncludeHidden(next);
                    if (localListing) void loadLocalDir(localListing.currentPath, next);
                  }}
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  {includeHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  title="New folder"
                  onClick={() => setCreatingFolder((v) => !v)}
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Refresh"
                  onClick={() => localListing && void loadLocalDir(localListing.currentPath)}
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingLocal ? "animate-spin" : ""}`} />
                </button>
              </div>
            )}
          </div>

          {isTauriRuntime() ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadLocalDir(pathInput);
                }}
                className="border-b border-nex-border bg-nex-bg/60 px-3 py-2"
              >
                <input
                  type="text"
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  className="w-full rounded border border-nex-border bg-nex-card px-2.5 py-1 font-mono text-xs text-nex-text focus:border-nex-primary focus:outline-none"
                />
              </form>

              {creatingFolder && (
                <div className="flex items-center gap-2 border-b border-nex-border bg-nex-bg/80 px-3 py-2 text-xs">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="New folder name..."
                    className="flex-1 rounded border border-nex-border bg-nex-card px-2.5 py-1 text-nex-text"
                  />
                  <button
                    type="button"
                    onClick={handleCreateFolder}
                    className="rounded bg-nex-primary px-2.5 py-1 font-semibold text-white"
                  >
                    Create
                  </button>
                </div>
              )}

              {localError && (
                <div className="border-b border-nex-error/40 bg-nex-error/10 px-3 py-2 text-xs text-nex-error">
                  {localError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto divide-y divide-nex-border/60 text-xs">
                {localListing?.entries.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center justify-between px-3 py-2 hover:bg-nex-bg/50"
                  >
                    <button
                      type="button"
                      onClick={() => entry.isDir && void loadLocalDir(entry.path)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      {entry.isDir ? (
                        <Folder className="h-4 w-4 shrink-0 text-nex-accent" />
                      ) : (
                        <File className="h-4 w-4 shrink-0 text-nex-muted" />
                      )}
                      <span className="truncate font-medium text-nex-text">{entry.name}</span>
                    </button>
                    <div className="flex items-center gap-3 pl-2 text-[11px] text-nex-muted">
                      <span className="font-mono">{entry.permissions}</span>
                      <span className="w-16 text-right font-mono">
                        {entry.isDir ? "DIR" : formatBytes(entry.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRenameEntry(entry.path, entry.name)}
                        title="Rename"
                        className="hover:text-nex-text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(entry.path, entry.name)}
                        title="Delete"
                        className="hover:text-nex-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {localListing && localListing.entries.length === 0 && (
                  <div className="p-6 text-center text-nex-muted">Directory is empty.</div>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nex-muted">
              Local filesystem browsing runs via Tauri IPC when launched with{" "}
              <code className="mt-1 rounded bg-nex-bg px-2 py-0.5 font-mono text-nex-accent">
                npx tauri dev
              </code>
              .
            </div>
          )}
        </div>

        {/* Remote Server Filesystem Pane */}
        <div className="flex min-h-0 flex-col rounded-xl border border-nex-border bg-nex-card">
          <div className="flex items-center justify-between border-b border-nex-border px-4 py-2.5 text-xs font-semibold text-nex-text">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-nex-primary" />
              Remote Server Filesystem
            </div>
            {selectedConn && (
              <span className="font-mono text-[11px] text-nex-accent">
                {selectedConn.username}@{selectedConn.host}:{selectedConn.port}
              </span>
            )}
          </div>
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nex-muted">
            <FolderSync className="mb-2 h-8 w-8 text-nex-muted" />
            {selectedConn ? (
              <>
                <p className="font-semibold text-nex-text">
                  Target selected: {selectedConn.name}
                </p>
                <p className="mt-1 max-w-sm">
                  Remote directory browsing, upload, and download via{" "}
                  <code className="font-mono text-nex-accent">russh-sftp</code> activates once
                  host Rust SSH crates are compiled (Phase 4).
                </p>
              </>
            ) : (
              "Select an authenticated SSH connection above to browse remote files over SFTP."
            )}
          </div>

          {transfers.length > 0 && (
            <div className="border-t border-nex-border bg-nex-bg/50 px-4 py-2.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-nex-muted">
                Recent Transfers ({transfers.length})
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto text-[11px]">
                {transfers.slice(0, 5).map((t) => (
                  <div key={t.id} className="flex items-center justify-between text-nex-muted">
                    <span className="truncate font-mono">
                      {t.direction.toUpperCase()} {t.remotePath}
                    </span>
                    <span className="ml-2 shrink-0 text-nex-accent">{t.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
