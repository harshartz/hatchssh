import { useCallback, useEffect, useRef } from "react";
import { MAX_ATTEMPTS, retryDelayMs, worthRetrying } from "./reconnect";
import { isSmartOn } from "./prefs";
import { tabKey, type SessionStatus, type TerminalTab } from "@/types/nexssh";

interface Options {
  tabs: TerminalTab[];
  /** Show (or clear) the waiting state on a tab. */
  setRetry: (key: string, retry: TerminalTab["retry"]) => void;
  /** Quick check that the server answers at all. */
  isReachable: (tab: TerminalTab) => Promise<boolean>;
  /** Open a new session in the same tab. */
  reopen: (tab: TerminalTab) => Promise<void>;
  onReconnected: (tab: TerminalTab) => void;
}

interface Pending {
  attempt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** Brings back sessions whose connection was lost, waiting longer after each failed attempt. */
export function useAutoReconnect(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  /** Tabs (by key) that have been connected: only these are worth bringing back. */
  const wasConnected = useRef(new Set<string>());
  const pending = useRef(new Map<string, Pending>());

  const cancel = useCallback((key: string) => {
    clearTimeout(pending.current.get(key)?.timer);
    if (pending.current.delete(key)) latest.current.setRetry(key, undefined);
  }, []);

  const attempt = useCallback(async (key: string) => {
    const entry = pending.current.get(key);
    const tab = latest.current.tabs.find((t) => tabKey(t) === key);
    if (!entry || !tab) return;
    clearTimeout(entry.timer);
    entry.timer = undefined;
    const reachable = await latest.current.isReachable(tab).catch(() => false);
    // Stopped, closed or reconnected by hand in the meantime.
    if (pending.current.get(key) !== entry || entry.timer !== undefined) return;
    if (reachable) await latest.current.reopen(tab);
    else schedule(key, entry.attempt + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const schedule = useCallback(
    (key: string, n: number) => {
      clearTimeout(pending.current.get(key)?.timer);
      if (n > MAX_ATTEMPTS) {
        cancel(key);
        return;
      }
      const delay = retryDelayMs(n);
      pending.current.set(key, { attempt: n, timer: setTimeout(() => void attempt(key), delay) });
      latest.current.setRetry(key, { attempt: n, at: Date.now() + delay });
    },
    [attempt, cancel]
  );

  /** Call when a session's status changes. */
  const onStatus = useCallback(
    (sessionId: string, status: SessionStatus, message?: string) => {
      const tab = latest.current.tabs.find((t) => t.sessionId === sessionId);
      if (!tab) return;
      const key = tabKey(tab);
      if (status === "connected") {
        wasConnected.current.add(key);
        if (pending.current.has(key)) {
          cancel(key);
          latest.current.onReconnected(tab);
        }
      } else if (status === "error") {
        const entry = pending.current.get(key);
        const lost = wasConnected.current.delete(key);
        if ((!lost && !entry) || entry?.timer !== undefined) return;
        if (!isSmartOn("autoReconnect") || !worthRetrying(message)) cancel(key);
        else schedule(key, (entry?.attempt ?? 0) + 1);
      } else if (status === "disconnected") {
        // The shell ended normally: leave it closed.
        wasConnected.current.delete(key);
        cancel(key);
      }
    },
    [cancel, schedule]
  );

  useEffect(() => {
    // Back online: no need to sit out the wait.
    const now = () => {
      for (const [key, entry] of pending.current) if (entry.timer !== undefined) void attempt(key);
    };
    window.addEventListener("online", now);
    const timers = pending.current;
    return () => {
      window.removeEventListener("online", now);
      for (const entry of timers.values()) clearTimeout(entry.timer);
    };
  }, [attempt]);

  return { onStatus, cancel };
}
