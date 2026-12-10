import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { dismissToast, subscribeToasts, type Toast } from "@/lib/toast";

const ICONS = {
  success: <CheckCircle2 className="h-4 w-4 text-nex-success" />,
  info: <Info className="h-4 w-4 text-nex-accent" />,
  error: <AlertCircle className="h-4 w-4 text-nex-error" />,
};

/** Toast stack in the bottom-right corner; new toasts spring in, the rest slide up to make room. */
export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setToasts), []);

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-80 flex-col items-end gap-2"
      role="status"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, pointerEvents: "none", transition: { duration: 0.18 } }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border border-nex-border bg-nex-card/95 px-3 py-2.5 text-xs shadow-xl shadow-black/20 backdrop-blur-md"
          >
            <span className="mt-px shrink-0">{ICONS[t.kind]}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-nex-text">{t.title}</span>
              {t.detail && <span className="mt-0.5 block truncate text-nex-muted">{t.detail}</span>}
            </span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
              className="shrink-0 rounded p-0.5 text-nex-muted hover:text-nex-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
