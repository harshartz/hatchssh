import { KeyRound } from "lucide-react";
import type { SshKeyRecord } from "@/types/nexssh";

interface SshKeysViewProps {
  keys: SshKeyRecord[];
}

export function SshKeysView({ keys }: SshKeysViewProps) {
  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div>
        <h1 className="text-xl font-bold text-nex-text">SSH Key Vault</h1>
        <p className="text-xs text-nex-muted">
          Manage Ed25519 and RSA key pairs. Private keys stay protected in OS keyring / encrypted vault.
        </p>
      </div>

      {keys.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <KeyRound className="mx-auto mb-3 h-9 w-9 text-nex-accent" />
          <p className="text-sm font-semibold text-nex-text">No Managed Keys Yet</p>
          <p className="mt-1 text-xs text-nex-muted">
            Phase 5 will wire Ed25519/RSA key generation, import, fingerprint inspection, and public key export.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {keys.map((k) => (
            <div
              key={k.id}
              className="flex items-center justify-between rounded-xl border border-nex-border bg-nex-card p-4"
            >
              <div>
                <div className="text-sm font-semibold text-nex-text">{k.name}</div>
                <div className="font-mono text-xs text-nex-muted">{k.fingerprint}</div>
              </div>
              <span className="rounded bg-nex-bg px-2.5 py-1 text-xs font-semibold uppercase text-nex-accent">
                {k.algorithm}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
