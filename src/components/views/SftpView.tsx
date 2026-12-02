import { FolderSync, HardDrive, Server } from "lucide-react";
import type { ConnectionProfile } from "@/types/nexssh";

interface SftpViewProps {
  connections: ConnectionProfile[];
}

export function SftpView({ connections }: SftpViewProps) {
  return (
    <div className="flex h-full flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">SFTP File Manager</h1>
          <p className="text-xs text-nex-muted">
            Dual-pane local & remote SFTP browser (Phase 4 backend russh-sftp integration pending).
          </p>
        </div>
        <select className="rounded-lg border border-nex-border bg-nex-card px-3 py-2 text-xs text-nex-text">
          <option value="">Select target SSH server...</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.username}@{c.host})
            </option>
          ))}
        </select>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-nex-border bg-nex-card">
          <div className="flex items-center gap-2 border-b border-nex-border px-4 py-3 text-xs font-semibold text-nex-text">
            <HardDrive className="h-4 w-4 text-nex-accent" />
            Local Filesystem
          </div>
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nex-muted">
            Local filesystem IPC commands will list `/home` directories here once Phase 4 is wired.
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-nex-border bg-nex-card">
          <div className="flex items-center gap-2 border-b border-nex-border px-4 py-3 text-xs font-semibold text-nex-text">
            <Server className="h-4 w-4 text-nex-primary" />
            Remote Server Filesystem
          </div>
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-nex-muted">
            <FolderSync className="mb-2 h-8 w-8 text-nex-muted" />
            Select an authenticated SSH connection to browse remote files over SFTP.
          </div>
        </div>
      </div>
    </div>
  );
}
