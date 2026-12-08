import { useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowDown, ArrowUp, X } from "lucide-react";
import { api } from "@/lib/tauri";
import {
  computeRates,
  formatBytes,
  formatUptime,
  memoryPercent,
  percentOf,
  pushHistory,
  usageLevel,
  type Level,
  type StatsRates,
} from "@/lib/monitor";
import type { ServerStats, TerminalTab } from "@/types/nexssh";

const POLL_MS = 2000;
const RETRY_MS = 5000;
/** Two minutes of history at the poll interval. */
const HISTORY = 60;

interface History {
  cpu: number[];
  mem: number[];
  rx: number[];
  tx: number[];
}

const EMPTY_HISTORY: History = { cpu: [], mem: [], rx: [], tx: [] };

interface MonitorPanelProps {
  /** The session shown in the focused pane. */
  tab: TerminalTab | null;
  onClose: () => void;
}

export function MonitorPanel({ tab, onClose }: MonitorPanelProps) {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [rates, setRates] = useState<StatsRates | null>(null);
  const [history, setHistory] = useState<History>(EMPTY_HISTORY);
  const [error, setError] = useState<string | null>(null);
  const prevRef = useRef<ServerStats | null>(null);

  const sessionId = tab?.sessionId ?? null;
  const connected = tab?.status === "connected";

  useEffect(() => {
    // New session: start fresh so charts never mix two servers.
    prevRef.current = null;
    setStats(null);
    setRates(null);
    setHistory(EMPTY_HISTORY);
    setError(null);
    if (!sessionId || !connected) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Chain timeouts (not setInterval) so a slow server never gets overlapping probes.
    const poll = async () => {
      let delay = POLL_MS;
      try {
        const next = await api.getServerStats(sessionId);
        if (cancelled) return;
        const r = computeRates(prevRef.current, next);
        prevRef.current = next;
        setStats(next);
        setRates(r);
        setError(null);
        setHistory((h) => ({
          cpu: r.cpuPercent === null ? h.cpu : pushHistory(h.cpu, r.cpuPercent, HISTORY),
          mem: pushHistory(h.mem, memoryPercent(next), HISTORY),
          rx: r.rxBytesPerSec === null ? h.rx : pushHistory(h.rx, r.rxBytesPerSec, HISTORY),
          tx: r.txBytesPerSec === null ? h.tx : pushHistory(h.tx, r.txBytesPerSec, HISTORY),
        }));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        delay = RETRY_MS;
      }
      if (!cancelled) timer = setTimeout(() => void poll(), delay);
    };
    void poll();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId, connected]);

  return (
    <aside
      className="flex w-80 shrink-0 animate-fade-in flex-col border-l border-nex-border bg-nex-sidebar"
      aria-label="Server monitor"
    >
      <div className="flex items-start gap-2 border-b border-nex-border px-3 py-2.5">
        <Activity className="mt-0.5 h-4 w-4 shrink-0 text-nex-primary" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">
            {stats?.hostname || tab?.host || "Server monitor"}
          </div>
          {stats && (
            <div className="truncate text-xs text-nex-muted" title={`${stats.os} · ${stats.kernel}`}>
              {stats.os || stats.kernel} · up {formatUptime(stats.uptimeSecs)}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close monitor"
          title="Close monitor (Ctrl+Shift+M)"
          className="rounded-md p-1 text-nex-muted transition hover:bg-nex-card hover:text-nex-text"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!tab && <Notice>Focus a terminal pane to monitor its server.</Notice>}
        {tab && !connected && <Notice>Waiting for the session to connect…</Notice>}
        {error && (
          <div className="flex gap-2 rounded-md bg-nex-error/10 p-2.5 text-xs text-nex-error ring-1 ring-nex-error/30">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {connected && !stats && !error && <Notice>Collecting first sample…</Notice>}

        {stats && rates && (
          <>
            <Card
              title="CPU"
              value={rates.cpuPercent === null ? "—" : `${rates.cpuPercent.toFixed(0)}%`}
              level={rates.cpuPercent === null ? "ok" : usageLevel(rates.cpuPercent)}
              detail={`${stats.cpuCount} ${stats.cpuCount === 1 ? "core" : "cores"} · load ${stats.load
                .map((l) => l.toFixed(2))
                .join(" ")}`}
            >
              <Sparkline values={history.cpu} max={100} label="CPU" format={(v) => `${v.toFixed(0)}%`} />
            </Card>

            <Card
              title="Memory"
              value={`${memoryPercent(stats).toFixed(0)}%`}
              level={usageLevel(memoryPercent(stats))}
              detail={`${formatBytes((stats.memTotalKb - stats.memAvailableKb) * 1024)} of ${formatBytes(
                stats.memTotalKb * 1024
              )}`}
            >
              <Sparkline values={history.mem} max={100} label="Memory" format={(v) => `${v.toFixed(0)}%`} />
              {stats.swapTotalKb > 0 && (
                <Meter
                  label="Swap"
                  used={(stats.swapTotalKb - stats.swapFreeKb) * 1024}
                  total={stats.swapTotalKb * 1024}
                />
              )}
            </Card>

            <Card title="Network" detail="All interfaces except loopback">
              <RateRow
                icon={<ArrowDown className="h-3 w-3" />}
                label="Download"
                rate={rates.rxBytesPerSec}
                values={history.rx}
              />
              <RateRow
                icon={<ArrowUp className="h-3 w-3" />}
                label="Upload"
                rate={rates.txBytesPerSec}
                values={history.tx}
              />
            </Card>

            {stats.disks.length > 0 && (
              <Card title="Disks">
                <div className="space-y-2.5">
                  {stats.disks.map((d) => (
                    <Meter
                      key={d.filesystem}
                      label={d.mount}
                      title={d.filesystem}
                      used={d.usedKb * 1024}
                      total={d.totalKb * 1024}
                    />
                  ))}
                </div>
              </Card>
            )}

            {stats.processes.length > 0 && (
              <Card title="Top processes" detail="CPU averaged over each process's lifetime">
                <table className="w-full table-fixed text-xs">
                  <thead className="text-left text-nex-muted">
                    <tr>
                      <th className="pb-1 font-medium">Command</th>
                      <th className="w-12 pb-1 text-right font-medium">CPU</th>
                      <th className="w-12 pb-1 text-right font-medium">Mem</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {stats.processes.map((p) => (
                      <tr key={p.pid} title={`PID ${p.pid} · ${p.user}`}>
                        <td className="truncate py-0.5 pr-2">{p.command}</td>
                        <td className="py-0.5 text-right tabular-nums">{p.cpu.toFixed(1)}</td>
                        <td className="py-0.5 text-right tabular-nums">{p.mem.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="px-1 py-6 text-center text-xs text-nex-muted">{children}</p>;
}

const LEVEL_TEXT: Record<Level, string> = { ok: "", high: "High", critical: "Critical" };
const LEVEL_FILL: Record<Level, string> = {
  ok: "bg-nex-primary",
  high: "bg-nex-warning",
  critical: "bg-nex-error",
};

function LevelBadge({ level }: { level: Level }) {
  if (level === "ok") return null;
  const tone = level === "critical" ? "text-nex-error" : "text-nex-warning";
  return (
    <span className={`flex items-center gap-1 text-[11px] font-semibold ${tone}`}>
      <AlertTriangle className="h-3 w-3" />
      {LEVEL_TEXT[level]}
    </span>
  );
}

function Card({
  title,
  value,
  level = "ok",
  detail,
  children,
}: {
  title: string;
  value?: string;
  level?: Level;
  detail?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg bg-nex-card p-3 ring-1 ring-nex-border">
      <div className="flex items-baseline gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-nex-muted">{title}</h3>
        <LevelBadge level={level} />
        {value && <span className="ml-auto text-lg font-semibold tabular-nums">{value}</span>}
      </div>
      {detail && <p className="mb-2 truncate text-[11px] text-nex-muted">{detail}</p>}
      <div className={detail ? "space-y-2" : "mt-2 space-y-2"}>{children}</div>
    </section>
  );
}

function Meter({
  label,
  title,
  used,
  total,
}: {
  label: string;
  title?: string;
  used: number;
  total: number;
}) {
  const pct = percentOf(used, total);
  const level = usageLevel(pct);
  return (
    <div title={title}>
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span className="truncate font-mono">{label}</span>
        <LevelBadge level={level} />
        <span className="ml-auto shrink-0 tabular-nums text-nex-muted">
          {formatBytes(used)} / {formatBytes(total)}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-nex-bg"
        role="meter"
        aria-label={`${label} usage`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${LEVEL_FILL[level]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function RateRow({
  icon,
  label,
  rate,
  values,
}: {
  icon: React.ReactNode;
  label: string;
  rate: number | null;
  values: number[];
}) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-xs">
        <span className="text-nex-muted">{icon}</span>
        <span>{label}</span>
        <span className="ml-auto font-semibold tabular-nums">
          {rate === null ? "—" : `${formatBytes(rate)}/s`}
        </span>
      </div>
      <Sparkline values={values} label={label} format={(v) => `${formatBytes(v)}/s`} height={28} />
    </div>
  );
}

/** Single-series line over the recent samples, with a hover crosshair and value readout. */
function Sparkline({
  values,
  max,
  label,
  format,
  height = 36,
}: {
  values: number[];
  /** Fixed y maximum (e.g. 100 for percentages); defaults to the series peak. */
  max?: number;
  label: string;
  format: (v: number) => string;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 100;
  const slots = HISTORY - 1;
  const peak = max ?? Math.max(1, ...values);
  // Newest sample sits at the right edge; older ones extend left.
  const offset = slots - (values.length - 1);
  const x = (i: number) => ((offset + i) / slots) * width;
  const y = (v: number) => height - 1 - (Math.min(v, peak) / peak) * (height - 2);
  const points = values.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const shown = hover !== null && hover < values.length ? hover : null;

  return (
    <div
      className="relative"
      onMouseMove={(e) => {
        if (values.length === 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const slot = Math.round(((e.clientX - rect.left) / rect.width) * slots);
        setHover(Math.max(0, Math.min(values.length - 1, slot - offset)));
      }}
      onMouseLeave={() => setHover(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="block w-full text-nex-primary"
        style={{ height }}
        role="img"
        aria-label={`${label} over the last two minutes${
          values.length ? `, now ${format(values[values.length - 1])}` : ""
        }`}
      >
        <line
          x1={0}
          x2={width}
          y1={height - 0.5}
          y2={height - 0.5}
          className="stroke-nex-border"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        {values.length > 1 && (
          <>
            <polygon
              points={`${x(0)},${height} ${points} ${x(values.length - 1)},${height}`}
              fill="currentColor"
              opacity={0.12}
            />
            <polyline
              points={points}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
        {shown !== null && (
          <line
            x1={x(shown)}
            x2={x(shown)}
            y1={0}
            y2={height}
            className="stroke-nex-muted"
            strokeWidth={1}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {shown !== null && (
        <div
          className="pointer-events-none absolute -top-6 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-nex-bg px-1.5 py-0.5 text-[11px] tabular-nums text-nex-text shadow ring-1 ring-nex-border"
          style={{ left: `${Math.min(88, Math.max(12, x(shown)))}%` }}
        >
          {format(values[shown])} · {Math.round(((values.length - 1 - shown) * POLL_MS) / 1000)}s ago
        </div>
      )}
    </div>
  );
}
