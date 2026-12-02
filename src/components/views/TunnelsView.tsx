import { Network } from "lucide-react";
import type { TunnelProfile } from "@/types/nexssh";

interface TunnelsViewProps {
  tunnels: TunnelProfile[];
}

export function TunnelsView({ tunnels }: TunnelsViewProps) {
  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div>
        <h1 className="text-xl font-bold text-nex-text">SSH Port Forwarding & SOCKS Tunnels</h1>
        <p className="text-xs text-nex-muted">
          Local (-L), Remote (-R), and Dynamic SOCKS5 (-D) tunnels with automatic cleanup on exit.
        </p>
      </div>

      {tunnels.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <Network className="mx-auto mb-3 h-9 w-9 text-nex-secondary" />
          <p className="text-sm font-semibold text-nex-text">No Forwarding Profiles Configured</p>
          <p className="mt-1 text-xs text-nex-muted">
            Tunnel lifecycle management will be connected to russh listeners in Phase 5.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tunnels.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between rounded-xl border border-nex-border bg-nex-card p-4 text-xs"
            >
              <div>
                <div className="text-sm font-semibold text-nex-text">{t.name}</div>
                <div className="font-mono text-nex-muted">
                  {t.forwardingType.toUpperCase()} {t.localHost}:{t.localPort} → {t.remoteHost}:
                  {t.remotePort}
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 font-semibold ${
                  t.isActive
                    ? "bg-nex-success/15 text-nex-success"
                    : "bg-nex-bg text-nex-muted"
                }`}
              >
                {t.isActive ? "Listening" : "Stopped"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
