import { TerminalSquare, ShieldAlert } from "lucide-react";
import type { CommandItem } from "@/types/nexssh";

interface CommandsViewProps {
  title: string;
  commands: CommandItem[];
}

export function CommandsView({ title, commands }: CommandsViewProps) {
  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div>
        <h1 className="text-xl font-bold text-nex-text">{title}</h1>
        <p className="text-xs text-nex-muted">
          Reusable operational commands. Mutating commands always require explicit confirmation before remote execution.
        </p>
      </div>

      {commands.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <TerminalSquare className="mx-auto mb-3 h-9 w-9 text-nex-accent" />
          <p className="text-sm font-semibold text-nex-text">No Saved Commands</p>
          <p className="mt-1 text-xs text-nex-muted">
            Seeded SYSTEM, NETWORK, DOCKER, and SERVICES templates load from SQLite when running via Tauri.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {commands.map((cmd) => (
            <div key={cmd.id} className="rounded-xl border border-nex-border bg-nex-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-nex-text">{cmd.name}</span>
                <span className="rounded bg-nex-bg px-2 py-0.5 text-[11px] font-semibold text-nex-accent">
                  {cmd.category}
                </span>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-lg bg-nex-bg p-2.5 font-mono text-xs text-nex-text">
                {cmd.command}
              </pre>
              <div className="mt-2 flex items-center justify-between text-xs text-nex-muted">
                <span>{cmd.description}</span>
                {cmd.isMutating && (
                  <span className="inline-flex items-center gap-1 text-nex-warning">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Modifies System
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
