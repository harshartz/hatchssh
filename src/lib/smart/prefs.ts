import { useCallback, useSyncExternalStore } from "react";

/**
 * On/off switches for the smart features. Like the other display preferences they live in
 * localStorage and take effect immediately. Everything is on by default.
 */
export type SmartFeature =
  | "autoReconnect"
  | "commandGuard"
  | "serverAlerts"
  | "commandDone"
  | "suggestions"
  | "clickableOutput"
  | "serverDetection";

export const SMART_FEATURE_IDS: SmartFeature[] = [
  "autoReconnect",
  "commandGuard",
  "serverAlerts",
  "commandDone",
  "suggestions",
  "clickableOutput",
  "serverDetection",
];

const storageKey = (feature: SmartFeature) => `nexssh.smart.${feature}`;
const listeners = new Set<() => void>();
/** Choices made in this window, so they still apply when storage is unavailable. */
const overrides = new Map<SmartFeature, boolean>();

export function isSmartOn(feature: SmartFeature): boolean {
  const chosen = overrides.get(feature);
  if (chosen !== undefined) return chosen;
  try {
    return localStorage.getItem(storageKey(feature)) !== "0";
  } catch {
    return true;
  }
}

export function setSmart(feature: SmartFeature, on: boolean): void {
  overrides.set(feature, on);
  try {
    localStorage.setItem(storageKey(feature), on ? "1" : "0");
  } catch {
    // Storage unavailable: the choice lasts until the app restarts.
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSmart(feature: SmartFeature): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => isSmartOn(feature));
  const update = useCallback((next: boolean) => setSmart(feature, next), [feature]);
  return [on, update];
}
