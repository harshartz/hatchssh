import { useState } from "react";
import { KeyRound, Upload } from "lucide-react";
import { Dialog } from "@/components/smart/Dialog";
import { PasswordInput } from "@/components/common/PasswordInput";
import type { ConnectionProfile, SshKeyRecord } from "@/types/nexssh";

const input = "w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-xs text-nex-text";
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface GenerateKeyInput {
  name: string;
  algorithm: "ed25519" | "rsa";
  passphrase: string;
  description: string;
}

export function GenerateKeyDialog({
  onGenerate,
  onClose,
}: {
  onGenerate: (key: GenerateKeyInput) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [algorithm, setAlgorithm] = useState<"ed25519" | "rsa">("ed25519");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onGenerate({ name: name.trim(), algorithm, passphrase, description: "" });
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Create SSH key"
      icon={KeyRound}
      submitLabel={busy ? "Creating…" : "Create key"}
      submitDisabled={busy || !name.trim()}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {error && <p className="text-nex-error">{error}</p>}
        <label className="block">
          <span className="mb-1 block text-nex-muted">Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Work laptop" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-nex-muted">Type</span>
          <select value={algorithm} onChange={(e) => setAlgorithm(e.target.value as "ed25519" | "rsa")} className={input}>
            <option value="ed25519">Ed25519 (recommended)</option>
            <option value="rsa">RSA 4096 (for old servers)</option>
          </select>
        </label>
        <div>
          <span className="mb-1 block text-nex-muted">Passphrase (optional)</span>
          <PasswordInput value={passphrase} onChange={setPassphrase} aria-label="Passphrase" className={input} />
        </div>
        <p className="text-nex-muted">The private key stays in your system keyring or the encrypted vault.</p>
      </div>
    </Dialog>
  );
}

export function InstallKeyDialog({
  sshKey,
  connections,
  onInstall,
  onClose,
}: {
  sshKey: SshKeyRecord;
  connections: ConnectionProfile[];
  onInstall: (connection: ConnectionProfile, useForLogin: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [connectionId, setConnectionId] = useState("");
  const [useForLogin, setUseForLogin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connection = connections.find((c) => c.id === connectionId);

  const submit = async () => {
    if (!connection) return;
    setBusy(true);
    setError(null);
    try {
      await onInstall(connection, useForLogin);
      onClose();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Add key to a server"
      icon={Upload}
      submitLabel={busy ? "Adding…" : "Add key"}
      submitDisabled={busy || !connection}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {error && <p className="text-nex-error">{error}</p>}
        <p className="text-nex-muted">
          Hatch logs in the way the session does now and adds the public part of “{sshKey.name}” to{" "}
          <span className="font-mono">~/.ssh/authorized_keys</span>.
        </p>
        <label className="block">
          <span className="mb-1 block text-nex-muted">Server</span>
          <select autoFocus value={connectionId} onChange={(e) => setConnectionId(e.target.value)} className={input}>
            <option value="">Choose a server…</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.username}@{c.host})
              </option>
            ))}
          </select>
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-nex-text">
          <input
            type="checkbox"
            checked={useForLogin}
            onChange={(e) => setUseForLogin(e.target.checked)}
            className="mt-px h-4 w-4 accent-nex-primary"
          />
          <span>
            Log in with this key from now on
            <span className="block text-nex-muted">The session only changes if a test login with the key works.</span>
          </span>
        </label>
      </div>
    </Dialog>
  );
}
