import { useEffect, useRef } from "react";
import { api, isTauriRuntime } from "@/lib/tauri";
import { AlertTracker, type ServerAlert } from "@/lib/smart/serverAlerts";
import type { TerminalTab } from "@/types/nexssh";

const EVERY_MS = 60_000;
const FIRST_MS = 10_000;
/** Give up on a session whose server can't be checked (not Linux, or extra channels refused). */
const MAX_FAILURES = 3;

/** Checks each connected server once a minute, whether or not the monitor panel is open. */
export function useServerAlerts(tabs: TerminalTab[], enabled: boolean, onAlert: (tab: TerminalTab, alert: ServerAlert) => void) {
  const latest = useRef({ tabs, onAlert });
  latest.current = { tabs, onAlert };

  useEffect(() => {
    if (!enabled || !isTauriRuntime()) return;
    const trackers = new Map<string, AlertTracker>();
    const failures = new Map<string, number>();
    const busy = new Set<string>();

    const check = () => {
      const seen = new Set<string>();
      for (const tab of latest.current.tabs) {
        // Several tabs on one server need only one check.
        const server = tab.connectionId || `${tab.username}@${tab.host}`;
        if (tab.status !== "connected" || seen.has(server) || busy.has(server)) continue;
        if ((failures.get(tab.sessionId) ?? 0) >= MAX_FAILURES) continue;
        seen.add(server);
        busy.add(server);
        api
          .getServerStats(tab.sessionId)
          .then((stats) => {
            failures.delete(tab.sessionId);
            const tracker = trackers.get(server) ?? new AlertTracker();
            trackers.set(server, tracker);
            for (const alert of tracker.add(stats)) latest.current.onAlert(tab, alert);
          })
          .catch(() => failures.set(tab.sessionId, (failures.get(tab.sessionId) ?? 0) + 1))
          .finally(() => busy.delete(server));
      }
    };
    const first = setTimeout(check, FIRST_MS);
    const timer = setInterval(check, EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [enabled]);
}
