import { useId, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  HardDrive,
  MemoryStick,
  X,
} from "lucide-react";
import { formatBytes, formatUptime, memoryPercent, percentOf, usageLevel, type Level } from "@/lib/monitor";
import type { ServerStats, TerminalTab } from "@/types/nexssh";
import { AnimatedNumber } from "@/components/common/Motion";
import { EMPTY_FEED, HISTORY, POLL_MS, useServerFeeds, type ServerFeed } from "./useServerFeeds";

interface MonitorPanelProps {
  /** Sessions shown in the visible panes, in pane order. */
  tabs: TerminalTab[];
  /** Session in the focused pane. */
  focusedId: string | null;
  /** Focus the pane showing this session. */
  onFocusSession: (sessionId: string) => void;
  onClose: () => void;
}

/**
 * Server monitor. With one pane it shows that server in detail; with a split
 * layout it shows every visible server at once as compact cards, and any card
 * opens that server's full detail.
 */
export function MonitorPanel({ tabs, focusedId, onFocusSession, onClose }: MonitorPanelProps) {
  const feeds = useServerFeeds(tabs.filter((t) => t.status === "connected").map((t) => t.sessionId));
  const [detailId, setDetailId] = useState<string | null>(null);
  const split = tabs.length > 1;
  const detailTab = split ? (tabs.find((t) => t.sessionId === detailId) ?? null) : (tabs[0] ?? null);
  const overview = split && !detailTab;

  if (overview) {
    const liveCount = tabs.filter((t) => t.status === "connected" && feeds[t.sessionId]?.stats).length;
    return (
      <Shell>
        <PanelHeader
          title="Server monitor"
          subtitle={`${tabs.length} servers in split view`}
          onClose={onClose}
          chips={
            <Chip>
              <LiveDot live={liveCount > 0} error={false} />
              {liveCount > 0 ? `${liveCount} live · every ${POLL_MS / 1000}s` : "Idle"}
            </Chip>
          }
        />
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {tabs.map((t) => (
            <OverviewCard
              key={t.sessionId}
              tab={t}
              feed={feeds[t.sessionId] ?? EMPTY_FEED}
              focused={t.sessionId === focusedId}
              onFocus={() => onFocusSession(t.sessionId)}
              onDetails={() => setDetailId(t.sessionId)}
            />
          ))}
        </div>
      </Shell>
    );
  }

  return (
    <ServerDetail
      tab={detailTab}
      feed={(detailTab && feeds[detailTab.sessionId]) || EMPTY_FEED}
      onBack={split ? () => setDetailId(null) : undefined}
      onClose={onClose}
    />
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <aside
      className="flex w-[340px] shrink-0 flex-col border-l border-nex-border bg-nex-sidebar"
      aria-label="Server monitor"
    >
      {children}
    </aside>
  );
}

function LiveDot({ live, error }: { live: boolean; error: boolean }) {
  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-nex-success opacity-60" />}
      <span
        className={`relative inline-flex h-2 w-2 rounded-full ${
          live ? "bg-nex-success" : error ? "bg-nex-error" : "bg-nex-muted"
        }`}
      />
    </span>
  );
}

function PanelHeader({
  title,
  subtitle,
  subtitleTitle,
  chips,
  onBack,
  onClose,
}: {
  title: string;
  subtitle: string;
  subtitleTitle?: string;
  chips?: React.ReactNode;
  onBack?: () => void;
  onClose: () => void;
}) {
  return (
    <div className="border-b border-nex-border px-3.5 pb-3 pt-3">
      <div className="flex items-start gap-2.5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="All servers"
            title="All servers"
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-nex-primary/15 text-nex-primary transition hover:bg-nex-primary/25"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        ) : (
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-nex-primary/15 text-nex-primary">
            <Activity className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{title}</div>
          <div className="truncate text-xs text-nex-muted" title={subtitleTitle}>
            {subtitle}
          </div>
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
      {chips && <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">{chips}</div>}
    </div>
  );
}

/** One server in the split-view overview: CPU and memory with sparklines, plus network. */
function OverviewCard({
  tab,
  feed,
  focused,
  onFocus,
  onDetails,
}: {
  tab: TerminalTab;
  feed: ServerFeed;
  focused: boolean;
  onFocus: () => void;
  onDetails: () => void;
}) {
  const { stats, rates, history, error } = feed;
  const connected = tab.status === "connected";
  const cpu = rates?.cpuPercent ?? null;
  const mem = stats ? memoryPercent(stats) : null;
  const live = connected && !!stats && !error;
  return (
    <section
      // Clicking a card focuses its pane, so the terminal and the monitor stay in step.
      onClick={onFocus}
      className={`cursor-pointer rounded-xl bg-nex-card p-3 ring-1 transition-shadow ${
        focused ? "ring-nex-primary/70" : "ring-nex-border hover:ring-nex-muted/50"
      }`}
    >
      <div className="flex items-center gap-2">
        <LiveDot live={live} error={!!error} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold">{stats?.hostname || tab.title || tab.host}</div>
          <div className="truncate text-[11px] text-nex-muted">
            {tab.username}@{tab.host}
            {stats && ` · up ${formatUptime(stats.uptimeSecs)}`}
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDetails();
          }}
          aria-label={`Details for ${tab.title || tab.host}`}
          title="Details"
          className="flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[11px] text-nex-muted transition hover:bg-nex-bg hover:text-nex-text"
        >
          Details
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {!connected && <p className="pt-3 text-center text-[11px] text-nex-muted">Waiting for the session to connect…</p>}
      {connected && error && (
        <p className="mt-2 flex gap-1.5 text-[11px] text-nex-error">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
          <span className="line-clamp-2">{error}</span>
        </p>
      )}
      {connected && !stats && !error && (
        <p className="pt-3 text-center text-[11px] text-nex-muted">Collecting first sample…</p>
      )}

      {stats && rates && mem !== null && (
        <>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <MiniMetric label="CPU" percent={cpu} values={history.cpu} />
            <MiniMetric label="Memory" percent={mem} values={history.mem} />
          </div>
          <div className="mt-2 flex items-center gap-3 text-[11px] tabular-nums text-nex-muted">
            <FlowRate flow="down" rate={rates.rxBytesPerSec} />
            <FlowRate flow="up" rate={rates.txBytesPerSec} />
            {stats.load.length > 0 && <span className="ml-auto">load {stats.load[0].toFixed(2)}</span>}
          </div>
        </>
      )}
    </section>
  );
}

function MiniMetric({ label, percent, values }: { label: string; percent: number | null; values: number[] }) {
  const level = percent === null ? "ok" : usageLevel(percent);
  return (
    <div className="rounded-lg bg-nex-bg/60 px-2 pb-1 pt-1.5">
      <div className="flex items-baseline justify-between text-[11px] text-nex-muted">
        {label}
        <span className={`text-sm font-semibold tabular-nums ${level === "ok" ? "text-nex-text" : levelTone(level)}`}>
          {percent === null ? "—" : <AnimatedNumber value={percent} format={(v) => `${v.toFixed(0)}%`} />}
        </span>
      </div>
      <Chart series={[{ label, values, tone: levelTone(level) }]} max={100} format={(v) => `${v.toFixed(0)}%`} height={30} />
    </div>
  );
}

function FlowRate({ flow, rate }: { flow: "up" | "down"; rate: number | null }) {
  const Icon = flow === "down" ? ArrowDown : ArrowUp;
  return (
    <span className="inline-flex items-center gap-1" title={flow === "down" ? "Download" : "Upload"}>
      <span
        className={`inline-flex ${flowDuration(rate) !== null ? `rate-flow-${flow}` : ""}`}
        style={{ animationDuration: `${flowDuration(rate) ?? 1}s` }}
      >
        <Icon className="h-3 w-3" />
      </span>
      {rate === null ? "—" : `${formatBytes(rate)}/s`}
    </span>
  );
}

/** One server in full detail. */
function ServerDetail({
  tab,
  feed,
  onBack,
  onClose,
}: {
  tab: TerminalTab | null;
  feed: ServerFeed;
  onBack?: () => void;
  onClose: () => void;
}) {
  const { stats, rates, history, error } = feed;
  const connected = tab?.status === "connected";
  const cpu = rates?.cpuPercent ?? null;
  const mem = stats ? memoryPercent(stats) : null;
  const live = connected && !!stats && !error;

  return (
    <Shell>
      <PanelHeader
        title={stats?.hostname || tab?.host || "Server monitor"}
        subtitle={stats ? stats.os || stats.kernel : tab ? `${tab.username}@${tab.host}` : "No session"}
        subtitleTitle={stats ? `${stats.os} · ${stats.kernel}` : undefined}
        onBack={onBack}
        onClose={onClose}
        chips={
          <>
            <Chip>
              <LiveDot live={live} error={!!error} />
              {live ? `Live · every ${POLL_MS / 1000}s` : error ? "Retrying" : "Idle"}
            </Chip>
            {stats && (
              <>
                <Chip>
                  <Clock className="h-3 w-3" />
                  up {formatUptime(stats.uptimeSecs)}
                </Chip>
                <Chip>
                  <Cpu className="h-3 w-3" />
                  {stats.cpuCount} {stats.cpuCount === 1 ? "core" : "cores"}
                </Chip>
              </>
            )}
          </>
        }
      />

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

        {stats && rates && mem !== null && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Gauge label="CPU" icon={<Cpu className="h-3 w-3" />} percent={cpu} />
              <Gauge
                label="Memory"
                icon={<MemoryStick className="h-3 w-3" />}
                percent={mem}
                caption={`${formatBytes((stats.memTotalKb - stats.memAvailableKb) * 1024)} / ${formatBytes(
                  stats.memTotalKb * 1024
                )}`}
              />
            </div>

            <Card title="CPU and memory history">
              {/* Each line keeps its own colour; high usage is flagged next to its name instead. */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-nex-muted">
                <span className="inline-flex items-center gap-1.5">
                  <LineKey swatch="bg-nex-primary" />
                  CPU
                  <LoadBadge level={cpu === null ? "ok" : usageLevel(cpu)} />
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <LineKey swatch="border-nex-accent" dashed />
                  Memory
                  <LoadBadge level={usageLevel(mem)} />
                </span>
              </div>
              <Chart
                series={[
                  { label: "CPU", values: history.cpu, tone: "text-nex-primary" },
                  { label: "Memory", values: history.mem, tone: "text-nex-accent", dashed: true },
                ]}
                max={100}
                format={(v) => `${v.toFixed(0)}%`}
                threshold={80}
                height={96}
              />
              <LoadBars load={stats.load} cores={stats.cpuCount} />
              {stats.swapTotalKb > 0 && (
                <Meter
                  label="Swap"
                  used={(stats.swapTotalKb - stats.swapFreeKb) * 1024}
                  total={stats.swapTotalKb * 1024}
                />
              )}
            </Card>

            <Card title="Network" right={<span className="text-[11px] text-nex-muted">excl. loopback</span>}>
              <div className="grid grid-cols-2 gap-2">
                <RateStat
                  icon={<ArrowDown className="h-3 w-3" />}
                  flow="down"
                  label="Download"
                  rate={rates.rxBytesPerSec}
                  swatch="bg-nex-primary"
                />
                <RateStat
                  icon={<ArrowUp className="h-3 w-3" />}
                  flow="up"
                  label="Upload"
                  rate={rates.txBytesPerSec}
                  swatch="border-nex-accent"
                  dashed
                />
              </div>
              <Chart
                series={[
                  { label: "Download", values: history.rx, tone: "text-nex-primary" },
                  { label: "Upload", values: history.tx, tone: "text-nex-accent", dashed: true },
                ]}
                format={(v) => `${formatBytes(v)}/s`}
                height={56}
              />
            </Card>

            {stats.disks.length > 0 && (
              <Card title="Disks" right={<HardDrive className="h-3.5 w-3.5 text-nex-muted" />}>
                <div className="space-y-3">
                  {stats.disks.map((d) => (
                    <Meter
                      key={d.filesystem}
                      label={d.mount}
                      title={d.filesystem}
                      used={d.usedKb * 1024}
                      total={d.totalKb * 1024}
                      showPercent
                    />
                  ))}
                </div>
              </Card>
            )}

            {stats.processes.length > 0 && (
              <Card title="Top processes" right={<span className="text-[11px] text-nex-muted">lifetime CPU avg</span>}>
                <ProcessList processes={stats.processes} />
              </Card>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="px-1 py-6 text-center text-xs text-nex-muted">{children}</p>;
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-nex-card px-2 py-0.5 text-nex-muted ring-1 ring-nex-border">
      {children}
    </span>
  );
}

const LEVEL_TEXT: Record<Level, string> = { ok: "Normal", high: "High", critical: "Critical" };
const LEVEL_FILL: Record<Level, string> = {
  ok: "bg-nex-primary",
  high: "bg-nex-warning",
  critical: "bg-nex-error",
};

function levelTone(level: Level): string {
  return level === "critical" ? "text-nex-error" : level === "high" ? "text-nex-warning" : "text-nex-primary";
}

/** Status pill: always icon + word, never color alone. Hidden when normal. */
function LoadBadge({ level }: { level: Level }) {
  if (level === "ok") return null;
  const tone =
    level === "critical" ? "bg-nex-error/15 text-nex-error" : "bg-nex-warning/15 text-nex-warning";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-semibold ${tone}`}>
      <AlertTriangle className="h-2.5 w-2.5" />
      {LEVEL_TEXT[level]}
    </span>
  );
}

function Card({
  title,
  right,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl bg-nex-card p-3 ring-1 ring-nex-border">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-nex-muted">{title}</h3>
        <span className="ml-auto flex items-center">{right}</span>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** Ring gauge with the value in the middle; ring color follows the usage level. */
function Gauge({
  label,
  icon,
  percent,
  caption,
}: {
  label: string;
  icon: React.ReactNode;
  percent: number | null;
  caption?: string;
}) {
  const level = percent === null ? "ok" : usageLevel(percent);
  const r = 34;
  const circ = 2 * Math.PI * r;
  // 270° arc, open at the bottom.
  const arc = circ * 0.75;
  const filled = percent === null ? 0 : (percent / 100) * arc;
  return (
    <section className="relative flex flex-col items-center rounded-xl bg-nex-card px-2 pb-2.5 pt-3 ring-1 ring-nex-border">
      {/* Mounts when the gauge enters the red, so it pulses once. */}
      {level === "critical" && <span className="gauge-alert pointer-events-none absolute inset-0 rounded-xl" />}
      <div className="relative h-[84px] w-[84px]">
        <svg
          viewBox="0 0 84 84"
          className="h-full w-full"
          role="meter"
          aria-label={`${label} usage`}
          aria-valuenow={percent === null ? undefined : Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <circle
            cx={42}
            cy={42}
            r={r}
            fill="none"
            className="stroke-nex-bg"
            strokeWidth={7}
            strokeLinecap="round"
            strokeDasharray={`${arc} ${circ}`}
            transform="rotate(135 42 42)"
          />
          <circle
            cx={42}
            cy={42}
            r={r}
            fill="none"
            stroke="currentColor"
            className={`${levelTone(level)} transition-[stroke-dasharray] duration-700 ease-out`}
            strokeWidth={7}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${circ}`}
            transform="rotate(135 42 42)"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-bold tabular-nums leading-none">
            {percent === null ? "—" : <AnimatedNumber value={percent} />}
            {percent !== null && <span className="text-xs font-semibold text-nex-muted">%</span>}
          </span>
        </div>
      </div>
      <div className="-mt-2 flex items-center gap-1 text-xs font-medium">
        <span className="text-nex-muted">{icon}</span>
        {label}
      </div>
      <div className="mt-0.5 h-4 text-[11px] tabular-nums text-nex-muted">
        {level !== "ok" ? <LoadBadge level={level} /> : caption}
      </div>
    </section>
  );
}

/** 1/5/15-minute load as bars scaled to the core count (full bar = every core busy). */
function LoadBars({ load, cores }: { load: [number, number, number]; cores: number }) {
  const labels = ["1m", "5m", "15m"];
  const capacity = Math.max(1, cores);
  return (
    <div>
      <div className="mb-1.5 text-[11px] text-nex-muted">Load average · {capacity} = all cores busy</div>
      <div className="grid grid-cols-3 gap-2">
        {load.map((l, i) => {
          const pct = percentOf(l, capacity);
          return (
            <div key={labels[i]} title={`${labels[i]} load ${l.toFixed(2)}`}>
              <div className="mb-1 flex items-baseline justify-between text-[11px]">
                <span className="text-nex-muted">{labels[i]}</span>
                <span className="font-semibold tabular-nums">
                  <AnimatedNumber value={l} format={(v) => v.toFixed(2)} />
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-nex-bg">
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ${LEVEL_FILL[usageLevel(pct)]}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Meter({
  label,
  title,
  used,
  total,
  showPercent = false,
}: {
  label: string;
  title?: string;
  used: number;
  total: number;
  showPercent?: boolean;
}) {
  const pct = percentOf(used, total);
  const level = usageLevel(pct);
  return (
    <div title={title}>
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span className="truncate font-mono">{label}</span>
        <LoadBadge level={level} />
        <span className="ml-auto shrink-0 tabular-nums text-nex-muted">
          {formatBytes(used)} / {formatBytes(total)}
        </span>
        {showPercent && (
          <span className="w-9 shrink-0 text-right font-semibold tabular-nums">
            <AnimatedNumber value={pct} format={(v) => `${v.toFixed(0)}%`} />
          </span>
        )}
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-nex-bg"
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

/** Seconds per arrow nudge: quicker as traffic grows (log scale), none when idle. */
function flowDuration(bytesPerSec: number | null): number | null {
  if (bytesPerSec === null || bytesPerSec < 256) return null;
  return Math.max(0.35, 1.6 - Math.log10(bytesPerSec / 1024 + 1) * 0.35);
}

/** Legend key: matches the line style in the chart. */
function LineKey({ swatch, dashed = false }: { swatch: string; dashed?: boolean }) {
  return <span className={dashed ? `w-3 border-t-2 border-dashed ${swatch}` : `h-0.5 w-3 rounded-full ${swatch}`} />;
}

function RateStat({
  icon,
  flow,
  label,
  rate,
  swatch,
  dashed = false,
}: {
  icon: React.ReactNode;
  flow: "up" | "down";
  label: string;
  rate: number | null;
  swatch: string;
  dashed?: boolean;
}) {
  return (
    <div className="rounded-lg bg-nex-bg/60 px-2.5 py-2">
      <div className="flex items-center gap-1.5 text-[11px] text-nex-muted">
        <LineKey swatch={swatch} dashed={dashed} />
        <span
          className={`inline-flex ${flowDuration(rate) !== null ? `rate-flow-${flow}` : ""}`}
          style={{ animationDuration: `${flowDuration(rate) ?? 1}s` }}
        >
          {icon}
        </span>
        {label}
      </div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{rate === null ? "—" : `${formatBytes(rate)}/s`}</div>
    </div>
  );
}

function ProcessList({ processes }: { processes: ServerStats["processes"] }) {
  const peak = Math.max(1, ...processes.map((p) => p.cpu));
  return (
    <div className="text-xs">
      <div className="mb-1 flex text-[11px] text-nex-muted">
        <span className="flex-1">Command</span>
        <span className="w-24 text-right">CPU %</span>
        <span className="w-11 text-right">Mem %</span>
      </div>
      <ul className="space-y-0.5">
        {processes.map((p) => (
          <li
            key={p.pid}
            title={`PID ${p.pid} · ${p.user}`}
            className="flex items-center rounded px-1 py-1 -mx-1 hover:bg-nex-bg/60"
          >
            <span className="min-w-0 flex-1 truncate pr-2 font-mono">{p.command}</span>
            <span className="flex w-24 items-center justify-end gap-1.5">
              <span className="h-1 w-12 overflow-hidden rounded-full bg-nex-bg">
                <span
                  className="block h-full rounded-full bg-nex-primary"
                  style={{ width: `${Math.min(100, (p.cpu / peak) * 100)}%` }}
                />
              </span>
              <span className="w-9 text-right font-mono tabular-nums">{p.cpu.toFixed(1)}</span>
            </span>
            <span className="w-11 text-right font-mono tabular-nums">{p.mem.toFixed(1)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Series {
  label: string;
  values: number[];
  /** Tailwind text color class; the line and gradient use currentColor. */
  tone: string;
  dashed?: boolean;
}

/** Area/line chart over recent samples, with grid, hover crosshair and a readout of every series. */
function Chart({
  series,
  max,
  format,
  threshold,
  height = 64,
}: {
  series: Series[];
  /** Fixed y maximum (e.g. 100 for percentages); defaults to the peak across series. */
  max?: number;
  format: (v: number) => string;
  /** Dashed reference line, in the same units as the values. */
  threshold?: number;
  height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  // Count new samples so each one restarts the slide animation (the lines' group is keyed by it).
  const tickRef = useRef({ sig: "", n: 0 });
  const sig = series.map((s) => `${s.values.length}:${s.values[s.values.length - 1] ?? ""}`).join("|");
  if (sig !== tickRef.current.sig) tickRef.current = { sig, n: tickRef.current.n + 1 };
  const width = 100;
  const slots = HISTORY - 1;
  const longest = Math.max(0, ...series.map((s) => s.values.length));
  const peak = max ?? Math.max(1, ...series.flatMap((s) => s.values)) * 1.15;
  // Newest sample sits at the right edge; older ones extend left. Align series on their newest sample.
  const x = (i: number, len: number) => ((slots - (len - 1) + i) / slots) * width;
  const y = (v: number) => height - 1 - (Math.min(v, peak) / peak) * (height - 4);
  // Hover index counts back from the newest sample (0 = now).
  const back = hover !== null && hover < longest ? hover : null;
  const hoverX = back !== null ? ((slots - back) / slots) * width : null;

  return (
    <div
      className="relative"
      onMouseMove={(e) => {
        if (longest === 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const slot = Math.round(((e.clientX - rect.left) / rect.width) * slots);
        setHover(Math.max(0, Math.min(longest - 1, slots - slot)));
      }}
      onMouseLeave={() => setHover(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="block w-full overflow-visible"
        style={{ height }}
        role="img"
        aria-label={`${series.map((s) => s.label).join(" and ")} over the last two minutes${series
          .filter((s) => s.values.length)
          .map((s) => `, ${s.label} now ${format(s.values[s.values.length - 1])}`)
          .join("")}`}
      >
        <defs>
          <clipPath id={`${gid}-clip`}>
            <rect x={0} y={-4} width={width} height={height + 8} />
          </clipPath>
          {series.map((s, si) => (
            <linearGradient key={s.label} id={`${gid}-${si}`} x1="0" y1="0" x2="0" y2="1" className={s.tone}>
              <stop offset="0%" stopColor="currentColor" stopOpacity={s.dashed ? 0.12 : 0.35} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={0}
            x2={width}
            y1={height * f}
            y2={height * f}
            className="stroke-nex-border"
            strokeOpacity={0.5}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {threshold !== undefined && threshold < peak && (
          <line
            x1={0}
            x2={width}
            y1={y(threshold)}
            y2={y(threshold)}
            className="stroke-nex-warning"
            strokeOpacity={0.6}
            strokeWidth={1}
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <line
          x1={0}
          x2={width}
          y1={height - 0.5}
          y2={height - 0.5}
          className="stroke-nex-border"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        {/* Each new sample slides the lines one step left over the poll interval, instead of jumping. */}
        <g clipPath={`url(#${gid}-clip)`}>
          <g
            key={tickRef.current.n}
            className="chart-slide"
            style={{ "--chart-step": `${width / slots}px`, "--chart-duration": `${POLL_MS}ms` } as React.CSSProperties}
          >
            {series.map((s, si) => {
              const n = s.values.length;
              if (n < 2) return null;
              const pts = s.values.map((v, i) => `${x(i, n).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
              return (
                <g key={s.label} className={s.tone}>
                  <polygon points={`${x(0, n)},${height} ${pts} ${x(n - 1, n)},${height}`} fill={`url(#${gid}-${si})`} />
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeDasharray={s.dashed ? "4 3" : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </g>
        </g>
        {hoverX !== null && (
          <line
            x1={hoverX}
            x2={hoverX}
            y1={0}
            y2={height}
            className="stroke-nex-muted"
            strokeWidth={1}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {/* Hover dots in HTML so they stay round despite the stretched SVG. */}
      {back !== null &&
        hoverX !== null &&
        series.map((s) => {
          const v = s.values[s.values.length - 1 - back];
          if (v === undefined) return null;
          return (
            <span
              key={s.label}
              className={`pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-nex-card ${s.tone}`}
              style={{ left: `${hoverX}%`, top: y(v) }}
            />
          );
        })}
      {back !== null && hoverX !== null && (
        <div
          className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-nex-bg px-2 py-1 text-[11px] tabular-nums text-nex-text shadow-lg ring-1 ring-nex-border"
          style={{ left: `${Math.min(80, Math.max(20, hoverX))}%` }}
        >
          {series.map((s) => {
            const v = s.values[s.values.length - 1 - back];
            return (
              <div key={s.label} className="flex items-center gap-1.5">
                {series.length > 1 && <span className={`h-1.5 w-1.5 rounded-full bg-current ${s.tone}`} />}
                {series.length > 1 && <span className="text-nex-muted">{s.label}</span>}
                <span className="ml-auto font-semibold">{v === undefined ? "—" : format(v)}</span>
              </div>
            );
          })}
          <div className="text-[10px] text-nex-muted">{back === 0 ? "now" : `${Math.round((back * POLL_MS) / 1000)}s ago`}</div>
        </div>
      )}
      {max === undefined && longest > 0 && (
        <span className="pointer-events-none absolute right-0 top-0 text-[10px] tabular-nums text-nex-muted/80">
          {format(peak)}
        </span>
      )}
    </div>
  );
}
