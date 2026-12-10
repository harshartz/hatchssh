import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/tauri";
import { computeRates, memoryPercent, pushHistory, type StatsRates } from "@/lib/monitor";
import type { ServerStats } from "@/types/nexssh";

export const POLL_MS = 2000;
const RETRY_MS = 5000;
/** Two minutes of history at the poll interval. */
export const HISTORY = 60;
/**
 * How long a server keeps being watched after it leaves the monitor (tab switched,
 * layout changed, panel closed), so coming back shows its history instead of
 * starting over. Then polling stops and its data is dropped.
 */
export const KEEP_MS = 5 * 60_000;

export interface History {
  cpu: number[];
  mem: number[];
  rx: number[];
  tx: number[];
}

/** Live stats for one session's server. */
export interface ServerFeed {
  stats: ServerStats | null;
  rates: StatsRates | null;
  history: History;
  error: string | null;
}

export const EMPTY_FEED: ServerFeed = {
  stats: null,
  rates: null,
  history: { cpu: [], mem: [], rx: [], tx: [] },
  error: null,
};

interface Entry {
  feed: ServerFeed;
  stop: () => void;
  /** How many mounted monitors currently show this session. */
  watchers: number;
  /** When the last watcher left (null while watched). */
  releasedAt: number | null;
}

/**
 * Module-level store, so data outlives the panel. Each session is polled on its
 * own timer with chained timeouts (never overlapping probes on a slow server).
 * Memory per server: four 60-sample arrays plus the latest sample.
 */
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: Record<string, ServerFeed> = {};
let sweeper: ReturnType<typeof setInterval> | undefined;

function emit() {
  snapshot = Object.fromEntries([...entries].map(([id, e]) => [id, e.feed]));
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function drop(id: string) {
  const entry = entries.get(id);
  if (!entry) return;
  entry.stop();
  entries.delete(id);
  if (entries.size === 0 && sweeper !== undefined) {
    clearInterval(sweeper);
    sweeper = undefined;
  }
  emit();
}

/** Stop watching servers that have been out of view for longer than KEEP_MS. */
function sweep() {
  const now = Date.now();
  for (const [id, e] of entries) {
    if (e.releasedAt !== null && now - e.releasedAt > KEEP_MS) drop(id);
  }
}

function watch(id: string) {
  let entry = entries.get(id);
  if (!entry) {
    entry = { feed: EMPTY_FEED, stop: () => undefined, watchers: 0, releasedAt: null };
    entries.set(id, entry);
    entry.stop = startPolling(id);
    sweeper ??= setInterval(sweep, 30_000);
  }
  entry.watchers++;
  entry.releasedAt = null;
}

function unwatch(id: string) {
  const entry = entries.get(id);
  if (!entry) return;
  entry.watchers = Math.max(0, entry.watchers - 1);
  if (entry.watchers === 0) entry.releasedAt = Date.now();
}

/** Forget a server at once, e.g. when its session is closed or disconnects. */
export function forgetServerFeed(sessionId: string) {
  drop(sessionId);
}

function update(id: string, fn: (f: ServerFeed) => ServerFeed) {
  const entry = entries.get(id);
  if (!entry) return;
  entry.feed = fn(entry.feed);
  emit();
}

function startPolling(sessionId: string): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let prev: ServerStats | null = null;

  const poll = async () => {
    let delay = POLL_MS;
    try {
      const next = await api.getServerStats(sessionId);
      if (cancelled) return;
      const r = computeRates(prev, next);
      prev = next;
      update(sessionId, (f) => ({
        stats: next,
        rates: r,
        error: null,
        history: {
          cpu: r.cpuPercent === null ? f.history.cpu : pushHistory(f.history.cpu, r.cpuPercent, HISTORY),
          mem: pushHistory(f.history.mem, memoryPercent(next), HISTORY),
          rx: r.rxBytesPerSec === null ? f.history.rx : pushHistory(f.history.rx, r.rxBytesPerSec, HISTORY),
          tx: r.txBytesPerSec === null ? f.history.tx : pushHistory(f.history.tx, r.txBytesPerSec, HISTORY),
        },
      }));
    } catch (err) {
      if (cancelled) return;
      // Out of view and failing (session gone): stop rather than retry in the background.
      if (entries.get(sessionId)?.watchers === 0) {
        drop(sessionId);
        return;
      }
      update(sessionId, (f) => ({ ...f, error: err instanceof Error ? err.message : String(err) }));
      delay = RETRY_MS;
    }
    if (!cancelled) timer = setTimeout(() => void poll(), delay);
  };
  void poll();

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

/**
 * Watch every listed session's server. Data is kept in a shared store: a server
 * that leaves the list keeps being polled for KEEP_MS, so switching tabs or
 * layouts (or closing the panel) and coming back keeps its history.
 */
export function useServerFeeds(sessionIds: string[]): Record<string, ServerFeed> {
  const key = [...sessionIds].sort().join("\n");
  useEffect(() => {
    const ids = key ? key.split("\n") : [];
    ids.forEach(watch);
    return () => ids.forEach(unwatch);
  }, [key]);
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Test helper: stop everything and clear the store. */
export function resetServerFeeds() {
  for (const id of [...entries.keys()]) drop(id);
}
