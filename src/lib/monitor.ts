import type { ServerStats } from "@/types/nexssh";

/** Rates derived from two consecutive samples. */
export interface StatsRates {
  /** 0–100, or null for the first sample. */
  cpuPercent: number | null;
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
}

export function computeRates(prev: ServerStats | null, next: ServerStats): StatsRates {
  if (!prev) return { cpuPercent: null, rxBytesPerSec: null, txBytesPerSec: null };
  const total = next.cpuTotal - prev.cpuTotal;
  const idle = next.cpuIdle - prev.cpuIdle;
  const secs = (next.sampledAtMs - prev.sampledAtMs) / 1000;
  const rate = (a: number, b: number) =>
    // Counters reset on reboot or interface changes; treat a negative delta as unknown.
    secs > 0 && b >= a ? (b - a) / secs : null;
  return {
    cpuPercent: total > 0 ? clamp(((total - idle) / total) * 100, 0, 100) : null,
    rxBytesPerSec: rate(prev.netRxBytes, next.netRxBytes),
    txBytesPerSec: rate(prev.netTxBytes, next.netTxBytes),
  };
}

export function memoryPercent(s: ServerStats): number {
  if (s.memTotalKb <= 0) return 0;
  return clamp(((s.memTotalKb - s.memAvailableKb) / s.memTotalKb) * 100, 0, 100);
}

export function percentOf(used: number, total: number): number {
  return total > 0 ? clamp((used / total) * 100, 0, 100) : 0;
}

export type Level = "ok" | "high" | "critical";

/** Usage level for a percentage: ≥80% high, ≥90% critical. */
export function usageLevel(percent: number): Level {
  if (percent >= 90) return "critical";
  if (percent >= 80) return "high";
  return "ok";
}

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value.toFixed(0) : value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Append to a fixed-length history, dropping the oldest entries. */
export function pushHistory<T>(history: T[], value: T, max: number): T[] {
  const next = history.length >= max ? history.slice(history.length - max + 1) : history.slice();
  next.push(value);
  return next;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
