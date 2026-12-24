import { api, isTauriRuntime } from "@/lib/tauri";
import { toast, type ToastKind } from "@/lib/toast";

/** Tell the user something: in the app when they are looking at it, else on the desktop. */
export function notify(title: string, detail: string, kind: ToastKind = "info"): void {
  if (!document.hasFocus() && isTauriRuntime()) {
    void api.showNotification(title, detail).catch(() => undefined);
  }
  toast(title, { kind, detail });
}

export function formatDuration(ms: number): string {
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
