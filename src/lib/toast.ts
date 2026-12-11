/**
 * App-wide toast notifications ("Session saved", "Transfer complete", …).
 * A tiny store: `toast()` from anywhere, `<Toaster />` renders them.
 */

export type ToastKind = "success" | "info" | "error";
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  detail?: string;
}

const LIFETIME_MS = 3600;
const MAX_VISIBLE = 4;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<(list: Toast[]) => void>();

function emit() {
  for (const l of listeners) l(toasts);
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function toast(title: string, opts: { kind?: ToastKind; detail?: string } = {}): void {
  const t: Toast = { id: nextId++, kind: opts.kind ?? "success", title, detail: opts.detail };
  toasts = [...toasts, t].slice(-MAX_VISIBLE);
  emit();
  window.setTimeout(() => dismissToast(t.id), opts.kind === "error" ? LIFETIME_MS * 2 : LIFETIME_MS);
}

export function subscribeToasts(listener: (list: Toast[]) => void): () => void {
  listeners.add(listener);
  listener(toasts);
  return () => listeners.delete(listener);
}
