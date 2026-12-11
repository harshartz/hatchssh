import { useCallback, useState } from "react";

/**
 * Small display preferences kept in this window's localStorage, next to the theme.
 * They take effect immediately, without the Settings "Save" button.
 */

const HOME_BACKGROUND_KEY = "nexssh.homeBackground";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored === "1";
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Storage unavailable: the choice lasts until the app restarts.
  }
}

/** Whether the home screen shows the animated 3D network background (on by default). */
export function useHomeBackground(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => readFlag(HOME_BACKGROUND_KEY, true));
  const update = useCallback((next: boolean) => {
    writeFlag(HOME_BACKGROUND_KEY, next);
    setOn(next);
  }, []);
  return [on, update];
}
