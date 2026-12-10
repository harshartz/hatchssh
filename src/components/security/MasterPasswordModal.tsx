import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/layout/Logo";

interface MasterPasswordModalProps {
  onUnlock: (password: string) => Promise<void>;
}

export function MasterPasswordModal({ onUnlock }: MasterPasswordModalProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("Master password is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onUnlock(password);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-nex-bg/95 p-4 backdrop-blur-md">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-nex-border bg-nex-card p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center gap-3">
          {/* The lid swings open on arrival and keeps working while the vault decrypts. */}
          <Logo className="h-10 w-10 shrink-0" motion={submitting ? "connecting" : "open"} />
          <div>
            <h2 className="text-base font-bold text-nex-text">Hatch Vault Locked</h2>
            <p className="text-xs text-nex-muted">
              Enter your master password to decrypt locally stored SSH credentials.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-nex-error/40 bg-nex-error/10 px-3 py-2 text-xs text-nex-error">
            {error}
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-nex-muted">
            Master Password
          </label>
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-sm text-nex-text focus:border-nex-primary focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-nex-primary px-4 py-2.5 text-xs font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4" />
          {submitting ? "Decrypting Vault..." : "Unlock Hatch"}
        </button>
      </form>
    </div>
  );
}
