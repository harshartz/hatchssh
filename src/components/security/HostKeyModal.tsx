import { AlertTriangle, ShieldAlert } from "lucide-react";
import type { HostKeyPrompt } from "@/types/nexssh";

interface HostKeyModalProps {
  prompt: HostKeyPrompt;
  onDecision: (trust: boolean) => void;
}

export function HostKeyModal({ prompt, onDecision }: HostKeyModalProps) {
  const isChanged = prompt.status === "changed";

  return (
    <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div
        // A changed key is a possible attack: the panel shakes once on arrival.
        className={`w-full max-w-lg rounded-2xl border bg-nex-card p-6 shadow-2xl ${
          isChanged ? "host-key-changed border-nex-error" : "border-nex-warning/60"
        }`}
      >
        <div className="flex items-start gap-3">
          {isChanged ? (
            <ShieldAlert className="alert-pulse h-7 w-7 shrink-0 text-nex-error" />
          ) : (
            <AlertTriangle className="h-7 w-7 shrink-0 text-nex-warning" />
          )}
          <div>
            <h2 className="text-base font-bold text-nex-text">
              {isChanged
                ? "WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!"
                : "Verify Unknown SSH Host Key"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-nex-muted">
              {isChanged
                ? "The host key presented by this server does not match the trusted key in known_hosts. This could indicate a Man-in-the-Middle (MITM) attack or a server reinstall."
                : "The authenticity of this server cannot be established yet. Verify the fingerprint before trusting it."}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-nex-border bg-nex-bg p-4 font-mono text-xs">
          <div>
            <span className="text-nex-muted">Host: </span>
            <span className="text-nex-text">
              {prompt.host}:{prompt.port}
            </span>
          </div>
          <div>
            <span className="text-nex-muted">Algorithm: </span>
            <span className="text-nex-accent">{prompt.algorithm}</span>
          </div>
          <div className="break-all">
            <span className="text-nex-muted">Fingerprint: </span>
            <span className="text-nex-text">{prompt.fingerprint}</span>
          </div>
          {isChanged && prompt.previousFingerprint && (
            <div className="break-all text-nex-error">
              Previous Fingerprint: {prompt.previousFingerprint}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => onDecision(false)}
            className="rounded-lg border border-nex-border px-4 py-2 text-xs font-semibold text-nex-text hover:bg-nex-bg"
          >
            Reject & Abort
          </button>
          <button
            type="button"
            onClick={() => onDecision(true)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
              isChanged
                ? "bg-nex-error hover:bg-nex-error/90"
                : "bg-nex-primary hover:bg-nex-primary/90"
            }`}
          >
            {isChanged ? "Replace & Trust New Key" : "Trust & Connect"}
          </button>
        </div>
      </div>
    </div>
  );
}
