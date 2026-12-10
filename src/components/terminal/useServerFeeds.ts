import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/tauri";
import { computeRates, memoryPercent, pushHistory, type StatsRates } from "@/lib/monitor";
import type { ServerStats } from "@/types/nexssh";

export const POLL_MS = 2000;
const RETRY_MS = 5000;
/** Two minutes of history at the poll interval. */
export const HISTORY = 60;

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

/**
 * Poll every listed session's server at once, each on its own timer.
 *
 * Sessions are started and stopped individually as the list changes, so a server
 * that stays in the list keeps its history (e.g. when switching split layouts).
 * Each uses chained timeouts (not setInterval), so a slow server never gets
 * overlapping probes.
 */
export function useServerFeeds(sessionIds: string[]): Record<string, ServerFeed> {
  const [feeds, setFeeds] = useState<Record<string, ServerFeed>>({});
  const stops = useRef(new Map<string, () => void>());
  const key = [...sessionIds].sort().join("\n");

  useEffect(() => {
    const wanted = new Set(key ? key.split("\n") : []);
    for (const [id, stop] of stops.current) {
      if (wanted.has(id)) continue;
      stop();
      stops.current.delete(id);
      setFeeds(({ [id]: _gone, ...rest }) => rest);
    }
    for (const id of wanted) {
      if (!stops.current.has(id)) stops.current.set(id, startPolling(id, setFeeds));
    }
  }, [key]);

  useEffect(() => {
    const running = stops.current;
    return () => {
      for (const stop of running.values()) stop();
      running.clear();
    };
  }, []);

  return feeds;
}

function startPolling(
  sessionId: string,
  setFeeds: React.Dispatch<React.SetStateAction<Record<string, ServerFeed>>>
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let prev: ServerStats | null = null;
  const update = (fn: (f: ServerFeed) => ServerFeed) =>
    setFeeds((all) => ({ ...all, [sessionId]: fn(all[sessionId] ?? EMPTY_FEED) }));

  const poll = async () => {
    let delay = POLL_MS;
    try {
      const next = await api.getServerStats(sessionId);
      if (cancelled) return;
      const r = computeRates(prev, next);
      prev = next;
      update((f) => ({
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
      update((f) => ({ ...f, error: err instanceof Error ? err.message : String(err) }));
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
