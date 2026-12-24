import { lazy, Suspense } from "react";
import { Clock, FileDown, LayoutGrid, X } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { QuickConnectForm, type QuickConnectSaveOptions } from "@/components/connections/QuickConnectForm";
import type { ConnectionProfile, QuickConnectPayload } from "@/types/nexssh";
import { useHomeBackground } from "@/lib/preferences";
import type { Workspace } from "@/lib/smart/workspaces";

// Three.js loads only when the home screen first shows the background.
const NetworkBackground = lazy(() => import("./NetworkBackground"));

interface HomeViewProps {
  connections: ConnectionProfile[];
  defaultPort: number;
  onConnect: (profile: ConnectionProfile) => void;
  onQuickConnect: (payload: QuickConnectPayload, save: QuickConnectSaveOptions | null) => Promise<void>;
  workspaces: Workspace[];
  onOpenWorkspace: (workspace: Workspace) => void;
  onRemoveWorkspace: (id: string) => void;
  onImportSshConfig: () => void;
}

export function HomeView({
  connections,
  defaultPort,
  onConnect,
  onQuickConnect,
  workspaces,
  onOpenWorkspace,
  onRemoveWorkspace,
  onImportSshConfig,
}: HomeViewProps) {
  const recent = connections
    .filter((c) => c.lastConnectedAt)
    .sort((a, b) => (b.lastConnectedAt ?? "").localeCompare(a.lastConnectedAt ?? ""))
    .slice(0, 4);
  const [showBackground] = useHomeBackground();

  return (
    <div className="relative flex h-full overflow-y-auto">
      {showBackground && (
        <Suspense fallback={null}>
          <NetworkBackground />
        </Suspense>
      )}
      <div className="relative z-10 m-auto w-full max-w-md px-6 py-10">
        <div className="mb-7 flex flex-col items-center text-center">
          <Logo className="mb-3 h-11 w-11" motion="open" />
          <h1 className="text-xl font-semibold text-nex-text">Connect to a server</h1>
          <p className="mt-1 text-sm text-nex-muted">
            Pick a saved session from the sidebar, or enter details below.
          </p>
        </div>

        <div className="rounded-2xl border border-nex-border bg-nex-card/85 p-6 shadow-sm backdrop-blur-md">
          <QuickConnectForm defaultPort={defaultPort} onConnect={onQuickConnect} />
        </div>

        {connections.length === 0 && (
          <button
            type="button"
            onClick={onImportSshConfig}
            className="mx-auto mt-4 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-nex-muted transition hover:bg-nex-card hover:text-nex-text"
          >
            <FileDown className="h-3.5 w-3.5" /> Import servers from ~/.ssh/config
          </button>
        )}

        {workspaces.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-nex-muted">
              <LayoutGrid className="h-3.5 w-3.5" /> Workspaces
            </div>
            <div className="flex flex-wrap gap-2">
              {workspaces.map((w) => (
                <span
                  key={w.id}
                  className="flex max-w-full items-center rounded-lg border border-nex-border bg-nex-bg/60 text-sm text-nex-text backdrop-blur-sm transition hover:border-nex-primary/50 hover:bg-nex-card"
                >
                  <button type="button" onClick={() => onOpenWorkspace(w)} className="truncate py-1.5 pl-3 pr-1 font-medium">
                    {w.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveWorkspace(w.id)}
                    aria-label={`Remove workspace ${w.name}`}
                    title="Remove workspace (the servers stay saved)"
                    className="rounded p-1.5 text-nex-muted hover:text-nex-error"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {recent.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-nex-muted">
              <Clock className="h-3.5 w-3.5" /> Recent
            </div>
            <div className="grid grid-cols-2 gap-2">
              {recent.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  data-session-card
                  onClick={() => onConnect(c)}
                  className="rounded-lg border border-nex-border bg-nex-bg/60 px-3 py-2 text-left backdrop-blur-sm transition hover:-translate-y-0.5 hover:border-nex-primary/50 hover:bg-nex-card"
                >
                  <span className="block truncate text-sm font-medium text-nex-text">{c.name}</span>
                  <span className="block truncate font-mono text-[12px] text-nex-muted">
                    {c.username}@{c.host}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="mt-8 text-center text-[12px] text-nex-muted/80">
          <kbd className="font-mono">Ctrl+K</kbd> search everything ·{" "}
          <kbd className="font-mono">Ctrl+Shift+T</kbd> quick connect ·{" "}
          <kbd className="font-mono">F11</kbd> or{" "}
          <kbd className="font-mono">Ctrl+Shift+Enter</kbd> full screen
        </p>
      </div>
    </div>
  );
}
