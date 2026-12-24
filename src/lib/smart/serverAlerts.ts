import { computeRates, memoryPercent, percentOf } from "@/lib/monitor";
import type { ServerStats } from "@/types/nexssh";

export interface ServerAlert {
  title: string;
  detail: string;
}

const LIMIT = 90;
/** An alert can fire again only after its value has dropped this far below the limit. */
const REARM = 5;
const CPU_SAMPLES = 3;
const MEMORY_SAMPLES = 2;

const TREND_EVERY_MS = 5 * 60_000;
const TREND_MIN_SPAN_MS = 15 * 60_000;
const TREND_MAX_POINTS = 864; // three days
const HORIZON_MS = 3 * 24 * 3600_000;
/** Never look further ahead than this many times the period watched: that would be guessing. */
const LOOK_AHEAD = 24;

interface Point {
  at: number;
  usedKb: number;
}

/** When a steadily filling disk will be full, or null if it isn't or that is too far off. */
export function predictFull(points: Point[], totalKb: number): number | null {
  if (points.length < 3) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const span = last.at - first.at;
  if (span < TREND_MIN_SPAN_MS) return null;
  // Least-squares line through the samples.
  const n = points.length;
  const meanX = points.reduce((s, p) => s + (p.at - first.at), 0) / n;
  const meanY = points.reduce((s, p) => s + p.usedKb, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const p of points) {
    const dx = p.at - first.at - meanX;
    const dy = p.usedKb - meanY;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxy <= 0 || syy === 0) return null;
  // Only a steady climb counts, not a one-off jump.
  if ((sxy * sxy) / (sxx * syy) < 0.8) return null;
  const msLeft = (totalKb - last.usedKb) / (sxy / sxx);
  return msLeft <= Math.min(HORIZON_MS, span * LOOK_AHEAD) ? Math.max(0, msLeft) : null;
}

export function formatAhead(ms: number): string {
  const hours = ms / 3600_000;
  if (hours < 1) return "less than an hour";
  if (hours < 36) return `about ${Math.round(hours)} ${Math.round(hours) === 1 ? "hour" : "hours"}`;
  return `about ${Math.round(hours / 24)} days`;
}

/** Watches one server's samples and reports each problem once, until it clears. */
export class AlertTracker {
  private prev: ServerStats | null = null;
  private streak = new Map<string, number>();
  private active = new Set<string>();
  private trends = new Map<string, Point[]>();

  add(stats: ServerStats): ServerAlert[] {
    const alerts: ServerAlert[] = [];
    const cpu = computeRates(this.prev, stats).cpuPercent;
    this.prev = stats;

    if (cpu !== null && this.over("cpu", cpu, CPU_SAMPLES)) {
      const top = stats.processes[0];
      alerts.push({
        title: `CPU at ${Math.round(cpu)}%`,
        detail: `High for ${CPU_SAMPLES} minutes${top ? `. Busiest: ${top.command}` : ""}`,
      });
    }
    const mem = memoryPercent(stats);
    if (this.over("mem", mem, MEMORY_SAMPLES)) {
      const top = [...stats.processes].sort((a, b) => b.mem - a.mem)[0];
      alerts.push({
        title: `Memory at ${Math.round(mem)}%`,
        detail: top ? `Largest among the busiest: ${top.command} (${Math.round(top.mem)}%)` : "Almost none left",
      });
    }
    for (const disk of stats.disks) {
      if (disk.totalKb <= 0) continue;
      const used = percentOf(disk.usedKb, disk.totalKb);
      if (this.over(`disk:${disk.mount}`, used, 1)) {
        alerts.push({ title: `${disk.mount} is ${Math.round(used)}% full`, detail: "Free up space before it runs out" });
      }
      const trend = this.trend(disk.mount, { at: stats.sampledAtMs, usedKb: disk.usedKb });
      const left = predictFull(trend, disk.totalKb);
      const key = `trend:${disk.mount}`;
      if (left === null) this.active.delete(key);
      else if (!this.active.has(key)) {
        this.active.add(key);
        alerts.push({ title: `${disk.mount} will be full in ${formatAhead(left)}`, detail: `At the current rate. ${Math.round(used)}% used now` });
      }
    }
    return alerts;
  }

  /** True once when `value` has been over the limit for `samples` samples in a row. */
  private over(key: string, value: number, samples: number): boolean {
    if (value < LIMIT) {
      this.streak.set(key, 0);
      if (value < LIMIT - REARM) this.active.delete(key);
      return false;
    }
    const streak = (this.streak.get(key) ?? 0) + 1;
    this.streak.set(key, streak);
    if (streak < samples || this.active.has(key)) return false;
    this.active.add(key);
    return true;
  }

  private trend(mount: string, point: Point): Point[] {
    let points = this.trends.get(mount) ?? [];
    const last = points[points.length - 1];
    if (last && point.at - last.at < TREND_EVERY_MS) return points;
    // Space was freed: what came before says nothing about the future.
    if (last && point.usedKb < last.usedKb * 0.98) points = [];
    points = [...points, point].slice(-TREND_MAX_POINTS);
    this.trends.set(mount, points);
    return points;
  }
}
