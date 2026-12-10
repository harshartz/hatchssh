import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "@/lib/tauri";

/**
 * The app window starts hidden (tauri.conf.json) so an empty webview never
 * flashes white. `showAppWindow` shows it; `whenWindowShown` resolves once it is
 * on screen, so start-up animations don't play while nobody can see them (a
 * hidden webview also pauses animation frames).
 */
let resolveShown: () => void = () => undefined;
const shown = new Promise<void>((resolve) => {
  resolveShown = resolve;
});

export function showAppWindow(): void {
  if (!isTauriRuntime()) {
    resolveShown();
    return;
  }
  getCurrentWindow()
    .show()
    .catch(() => undefined)
    .finally(() => resolveShown());
}

/** Never wait longer than this: a missed signal must not hold start-up back. */
const MAX_WAIT_MS = 4500;

export function whenWindowShown(): Promise<void> {
  const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, MAX_WAIT_MS));
  return Promise.race([timeout, waitVisible()]);
}

function waitVisible(): Promise<void> {
  return shown.then(
    () =>
      new Promise<void>((resolve) => {
        if (document.visibilityState === "visible") {
          resolve();
          return;
        }
        const onVisible = () => {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", onVisible);
          resolve();
        };
        document.addEventListener("visibilitychange", onVisible);
      })
  );
}
