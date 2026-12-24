import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, HelpCircle } from "lucide-react";

export interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red styling for destructive actions (delete, close a live session). */
  danger?: boolean;
  icon?: LucideIcon;
  /** Focus Cancel, so a repeated Enter can't confirm by accident. */
  focusCancel?: boolean;
}

type Request = ConfirmOptions & { resolve: (ok: boolean) => void };

let enqueue: ((req: Request) => void) | null = null;

/**
 * Ask the user to confirm an action with an in-app dialog.
 * Falls back to the native prompt if no <ConfirmHost /> is mounted.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  if (!enqueue) {
    const text = typeof options.message === "string" ? `${options.title}\n\n${options.message}` : options.title;
    return Promise.resolve(window.confirm(text));
  }
  const push = enqueue;
  return new Promise((resolve) => push({ ...options, resolve }));
}

/** Mount once near the app root. Renders the active confirmation request. */
export function ConfirmHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const current = queue[0];

  useEffect(() => {
    enqueue = (req) => setQueue((q) => [...q, req]);
    return () => {
      enqueue = null;
    };
  }, []);

  const settle = (ok: boolean) => {
    current?.resolve(ok);
    setQueue((q) => q.slice(1));
  };

  useEffect(() => {
    if (!current) return;
    (current.focusCancel ? cancelRef : confirmRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        settle(false);
      }
    };
    // Capture phase so the terminal / other modals don't also react to Escape.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [current]);

  if (!current) return null;

  const Icon = current.icon ?? (current.danger ? AlertTriangle : HelpCircle);

  return (
    <div
      className="nex-modal fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => e.target === e.currentTarget && settle(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={current.message ? "confirm-message" : undefined}
        className="w-full max-w-sm rounded-2xl border border-nex-border bg-nex-card p-5 shadow-2xl"
      >
        <div className="flex gap-4">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              current.danger ? "bg-nex-error/10 text-nex-error" : "bg-nex-primary/10 text-nex-primary"
            }`}
          >
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 pt-0.5">
            <h2 id="confirm-title" className="text-[16px] font-semibold text-nex-text">
              {current.title}
            </h2>
            {current.message && (
              <div id="confirm-message" className="mt-1.5 text-sm leading-relaxed text-nex-muted">
                {current.message}
              </div>
            )}
          </div>
        </div>

        <form
          className="mt-5 flex justify-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            settle(true);
          }}
        >
          <button
            ref={cancelRef}
            type="button"
            onClick={() => settle(false)}
            className="rounded-lg border border-nex-border px-4 py-2 text-sm font-medium text-nex-text transition hover:bg-nex-sidebar"
          >
            {current.cancelLabel ?? "Cancel"}
          </button>
          <button
            ref={confirmRef}
            type="submit"
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-nex-card ${
              current.danger
                ? "bg-nex-error hover:bg-nex-error/90 focus-visible:ring-nex-error/50"
                : "bg-nex-primary hover:bg-nex-primary/90 focus-visible:ring-nex-primary/50"
            }`}
          >
            {current.confirmLabel ?? "Confirm"}
          </button>
        </form>
      </div>
    </div>
  );
}
