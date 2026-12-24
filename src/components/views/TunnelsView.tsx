import { useState } from "react";
import { Edit2, Loader2, Network, Play, Plus, Square, Trash2, X } from "lucide-react";
import type { ConnectionProfile, TunnelProfile, TunnelState, UpsertTunnelPayload } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface TunnelsViewProps {
  tunnels: TunnelProfile[];
  connections: ConnectionProfile[];
  onSaveTunnel: (payload: UpsertTunnelPayload) => Promise<void>;
  onDeleteTunnel: (id: string) => Promise<void>;
  onStartTunnel: (id: string) => Promise<void>;
  onStopTunnel: (id: string) => Promise<void>;
}

const STATES: Record<TunnelState, { label: string; tone: string }> = {
  stopped: { label: "Stopped", tone: "bg-nex-bg text-nex-muted" },
  starting: { label: "Starting…", tone: "bg-nex-warning/15 text-nex-warning" },
  running: { label: "Running", tone: "bg-nex-success/15 text-nex-success" },
  reconnecting: { label: "Reconnecting…", tone: "bg-nex-warning/15 text-nex-warning" },
  error: { label: "Failed", tone: "bg-nex-error/15 text-nex-error" },
};

export function TunnelsView({
  tunnels,
  connections,
  onSaveTunnel,
  onDeleteTunnel,
  onStartTunnel,
  onStopTunnel,
}: TunnelsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [connectionId, setConnectionId] = useState("");
  const [forwardingType, setForwardingType] = useState<"local" | "remote" | "dynamic">("local");
  const [localHost, setLocalHost] = useState("127.0.0.1");
  const [localPort, setLocalPort] = useState(5432);
  const [remoteHost, setRemoteHost] = useState("127.0.0.1");
  const [remotePort, setRemotePort] = useState(5432);
  const [autoStart, setAutoStart] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditingId(undefined);
    setName("");
    setConnectionId(connections[0]?.id ?? "");
    setForwardingType("local");
    setLocalHost("127.0.0.1");
    setLocalPort(5432);
    setRemoteHost("127.0.0.1");
    setRemotePort(5432);
    setAutoStart(false);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (t: TunnelProfile) => {
    setEditingId(t.id);
    setName(t.name);
    setConnectionId(t.connectionId);
    setForwardingType(t.forwardingType);
    setLocalHost(t.localHost);
    setLocalPort(t.localPort);
    setRemoteHost(t.remoteHost);
    setRemotePort(t.remotePort);
    setAutoStart(t.autoStart);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !connectionId) {
      setError("Tunnel name and target SSH connection are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveTunnel({
        id: editingId,
        connectionId,
        name: name.trim(),
        forwardingType,
        localHost: localHost.trim() || "127.0.0.1",
        localPort: Number(localPort) || 1080,
        remoteHost: forwardingType === "dynamic" ? "127.0.0.1" : remoteHost.trim() || "127.0.0.1",
        remotePort: forwardingType === "dynamic" ? 0 : Number(remotePort) || 80,
        autoStart,
      });
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const connLabel = (id: string) => {
    const c = connections.find((item) => item.id === id);
    return c ? `${c.name} (${c.host})` : id;
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">SSH Port Forwarding & SOCKS Tunnels</h1>
          <p className="text-xs text-nex-muted">
            Local (-L), Remote (-R), and Dynamic SOCKS5 (-D) tunnels. They reconnect on their own and stop when Hatch closes.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
        >
          <Plus className="h-4 w-4" />
          New Tunnel
        </button>
      </div>

      {tunnels.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <Network className="mx-auto mb-3 h-9 w-9 text-nex-secondary" />
          <p className="text-sm font-semibold text-nex-text">No Forwarding Profiles Configured</p>
          <p className="mt-1 text-xs text-nex-muted">
            Create a Local, Remote, or SOCKS5 forwarding rule tied to any saved SSH profile.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tunnels.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-nex-border bg-nex-card p-4 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-nex-text">{t.name}</span>
                  <span className="rounded bg-nex-bg px-2 py-0.5 text-[12px] font-semibold uppercase text-nex-accent">
                    {t.forwardingType}
                  </span>
                </div>
                <TunnelRoute tunnel={t} />
                <div className="mt-1 text-[12px] text-nex-muted">
                  Gateway: {connLabel(t.connectionId)}
                  {t.autoStart && " · starts with its session"}
                </div>
                {t.message && (t.status === "error" || t.status === "reconnecting") && (
                  <div className={`mt-1 text-[12px] ${t.status === "error" ? "text-nex-error" : "text-nex-warning"}`}>
                    {t.message}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 font-semibold ${STATES[t.status].tone}`} role="status">
                  {t.status === "running" && (
                    <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-nex-success align-middle" />
                  )}
                  {(t.status === "starting" || t.status === "reconnecting") && (
                    <Loader2 className="mr-1.5 inline h-3 w-3 animate-spin align-[-2px]" />
                  )}
                  {STATES[t.status].label}
                </span>
                <button
                  type="button"
                  onClick={() => void (t.isActive ? onStopTunnel(t.id) : onStartTunnel(t.id))}
                  aria-label={`${t.isActive ? "Stop" : "Start"} ${t.name}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    t.isActive
                      ? "border border-nex-border text-nex-text hover:border-nex-error hover:text-nex-error"
                      : "bg-nex-primary text-white hover:bg-nex-primary/90"
                  }`}
                >
                  {t.isActive ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {t.isActive ? "Stop" : "Start"}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(t)}
                  title="Edit tunnel"
                  className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await confirmDialog({ title: "Delete tunnel?", message: `"${t.name}" will be permanently removed.`, confirmLabel: "Delete", danger: true })) {
                      void onDeleteTunnel(t.id);
                    }
                  }}
                  title="Delete tunnel"
                  className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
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
                {editingId ? "Edit Port Forwarding Tunnel" : "New Port Forwarding Tunnel"}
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
              <div>
                <label className="mb-1 block text-nex-muted">Tunnel Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Prod Postgres Forward"
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">Target SSH Server</label>
                  <select
                    value={connectionId}
                    onChange={(e) => setConnectionId(e.target.value)}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  >
                    <option value="">Select server...</option>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">Forwarding Mode</label>
                  <select
                    value={forwardingType}
                    onChange={(e) =>
                      setForwardingType(e.target.value as "local" | "remote" | "dynamic")
                    }
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  >
                    <option value="local">Local (-L)</option>
                    <option value="remote">Remote (-R)</option>
                    <option value="dynamic">Dynamic SOCKS5 (-D)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">{forwardingType === "remote" ? "Send To Host" : "Local Bind Host"}</label>
                  <input
                    type="text"
                    value={localHost}
                    onChange={(e) => setLocalHost(e.target.value)}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">{forwardingType === "remote" ? "Send To Port" : "Local Port"}</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={localPort}
                    onChange={(e) => setLocalPort(Number(e.target.value))}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                  />
                </div>
              </div>
              {forwardingType !== "dynamic" && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-nex-muted">{forwardingType === "remote" ? "Listen On (server)" : "Remote Host"}</label>
                    <input
                      type="text"
                      value={remoteHost}
                      onChange={(e) => setRemoteHost(e.target.value)}
                      className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-nex-muted">{forwardingType === "remote" ? "Server Port" : "Remote Port"}</label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={remotePort}
                      onChange={(e) => setRemotePort(Number(e.target.value))}
                      className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                    />
                  </div>
                </div>
              )}
              <label className="flex cursor-pointer items-center gap-2 text-nex-text">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => setAutoStart(e.target.checked)}
                  className="h-4 w-4 accent-nex-primary"
                />
                Start when I connect to this server
              </label>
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
                disabled={saving}
                onClick={() => void handleSave()}
                className="rounded-lg bg-nex-primary px-4 py-2 font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
              >
                Save Tunnel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Where connections come in and where they come out, in the direction they travel. */
function TunnelRoute({ tunnel: t }: { tunnel: TunnelProfile }) {
  const local = `${t.localHost}:${t.localPort}`;
  const remote = `${t.remoteHost}:${t.remotePort}`;
  if (t.forwardingType === "dynamic") {
    return <div className="mt-1 font-mono text-nex-muted">SOCKS5 {local}</div>;
  }
  const fromServer = t.forwardingType === "remote";
  return (
    <div className="mt-1 flex items-center gap-2 font-mono text-nex-muted">
      <span>{fromServer ? `server ${remote}` : local}</span>
      <span
        aria-hidden="true"
        className={`inline-block h-[2px] w-10 shrink-0 rounded-full ${t.status === "running" ? "tunnel-flow" : "bg-nex-border"}`}
      />
      <span className="sr-only">to</span>
      <span>{fromServer ? local : remote}</span>
    </div>
  );
}
