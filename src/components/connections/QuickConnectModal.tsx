import { useEffect } from "react";
import { X } from "lucide-react";
import { QuickConnectForm, type QuickConnectSaveOptions } from "./QuickConnectForm";
import type { QuickConnectPayload } from "@/types/nexssh";

interface QuickConnectModalProps {
  defaultPort?: number;
  onClose: () => void;
  onConnect: (payload: QuickConnectPayload, save: QuickConnectSaveOptions | null) => Promise<void>;
}

export function QuickConnectModal({ defaultPort, onClose, onConnect }: QuickConnectModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-connect-title"
        className="w-full max-w-md rounded-2xl border border-nex-border bg-nex-card p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="quick-connect-title" className="text-base font-semibold text-nex-text">
            Quick Connect
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-nex-muted hover:bg-nex-sidebar hover:text-nex-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <QuickConnectForm
          autoFocus
          defaultPort={defaultPort}
          onConnect={async (payload, save) => {
            await onConnect(payload, save);
            onClose();
          }}
        />
      </div>
    </div>
  );
}
