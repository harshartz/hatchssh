import { useEffect, type FormEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";

interface DialogProps {
  title: string;
  icon: LucideIcon;
  submitLabel: string;
  submitDisabled?: boolean;
  wide?: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}

/** Small form dialog: title, content, Cancel and one action. */
export function Dialog({ title, icon: Icon, submitLabel, submitDisabled, wide, onSubmit, onClose, children }: DialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!submitDisabled) onSubmit();
        }}
        className={`flex max-h-[80vh] w-full flex-col overflow-hidden rounded-2xl border border-nex-border bg-nex-card shadow-2xl ${
          wide ? "max-w-xl" : "max-w-sm"
        }`}
      >
        <div className="flex items-center justify-between border-b border-nex-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Icon className="h-5 w-5 text-nex-accent" />
            <h2 className="text-base font-bold text-nex-text">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-nex-muted hover:text-nex-text">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex justify-end gap-2 border-t border-nex-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-nex-border px-4 py-2 text-xs font-semibold text-nex-muted hover:text-nex-text"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitDisabled}
            className="rounded-lg bg-nex-primary px-4 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
