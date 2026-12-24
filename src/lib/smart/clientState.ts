import { commandHistorySnapshot, mergeCommandHistory } from "./commandHistory";
import { SMART_FEATURE_IDS, isSmartOn, setSmart } from "./prefs";
import { loadWorkspaces, mergeWorkspaces } from "./workspaces";

/** What the interface keeps itself, for the encrypted backup. */
export function collectClientState() {
  return {
    workspaces: loadWorkspaces(),
    smart: Object.fromEntries(SMART_FEATURE_IDS.map((id) => [id, isSmartOn(id)])),
    commands: commandHistorySnapshot(),
  };
}

/** Put back what `collectClientState` gave. Older backups have none of it. */
export function restoreClientState(state: unknown): void {
  if (typeof state !== "object" || state === null) return;
  const { workspaces, smart, commands } = state as Record<string, unknown>;
  mergeWorkspaces(workspaces);
  if (typeof smart === "object" && smart !== null) {
    for (const id of SMART_FEATURE_IDS) {
      const on = (smart as Record<string, unknown>)[id];
      if (typeof on === "boolean") setSmart(id, on);
    }
  }
  mergeCommandHistory(commands);
}
