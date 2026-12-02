import { History, Trash2 } from "lucide-react";
import type { SessionHistoryRecord } from "@/types/nexssh";

interface HistoryViewProps {
  history: SessionHistoryRecord[];
  onClearHistory: () => void;
}

export function HistoryView({ history, onClearHistory }: HistoryViewProps) {
  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-nex-text">Session History</h1>
          <p className="text-xs text-nex-muted">
            Tracks connection metadata only. Terminal output and secrets are never persisted here.
          </p>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-nex-error/40 px-3 py-1.5 text-xs font-semibold text-nex-error hover:bg-nex-error/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear History
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <History className="mx-auto mb-3 h-9 w-9 text-nex-muted" />
          <p className="text-sm font-semibold text-nex-text">No Session History</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-nex-border bg-nex-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-nex-border bg-nex-sidebar text-nex-muted">
              <tr>
                <th className="px-4 py-3">Server</th>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nex-border">
              {history.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-medium text-nex-text">{item.connectionName}</td>
                  <td className="px-4 py-3 font-mono text-nex-muted">
                    {item.username}@{item.host}
                  </td>
                  <td className="px-4 py-3 text-nex-muted">{item.startedAt}</td>
                  <td className="px-4 py-3 text-nex-muted">
                    {item.durationSecs !== null ? `${item.durationSecs}s` : "—"}
                  </td>
                  <td className="px-4 py-3 text-nex-accent">{item.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
