import { useState } from "react";
import { Check, Copy, FileKey, KeyRound, Plus, ShieldCheck, Trash2, Upload, X } from "lucide-react";
import type { ConnectionProfile, SshKeyRecord, UpsertSshKeyPayload } from "@/types/nexssh";
import { copyText } from "@/lib/clipboard";
import { GenerateKeyDialog, InstallKeyDialog, type GenerateKeyInput } from "./KeyDialogs";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface SshKeysViewProps {
  keys: SshKeyRecord[];
  onSaveKey: (payload: UpsertSshKeyPayload) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  connections: ConnectionProfile[];
  onGenerateKey: (key: GenerateKeyInput) => Promise<void>;
  onInstallKey: (key: SshKeyRecord, connection: ConnectionProfile, useForLogin: boolean) => Promise<void>;
}

async function computeOpenSshFingerprint(publicKey: string): Promise<string | null> {
  const parts = publicKey.trim().split(/\s+/);
  if (parts.length < 2) return null;
  try {
    const raw = Uint8Array.from(atob(parts[1]), (c) => c.charCodeAt(0));
    const hashBuffer = await crypto.subtle.digest("SHA-256", raw);
    const bytes = new Uint8Array(hashBuffer);
    let binary = "";
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    const b64 = btoa(binary).replace(/=+$/, "");
    return `SHA256:${b64}`;
  } catch {
    return null;
  }
}

export function SshKeysView({
  keys,
  onSaveKey,
  onDeleteKey,
  connections,
  onGenerateKey,
  onInstallKey,
}: SshKeysViewProps) {
  const [generating, setGenerating] = useState(false);
  const [installing, setInstalling] = useState<SshKeyRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [algorithm, setAlgorithm] = useState<"ed25519" | "rsa">("ed25519");
  const [publicKey, setPublicKey] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [description, setDescription] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setName("");
    setAlgorithm("ed25519");
    setPublicKey("");
    setFingerprint("");
    setPrivateKeyPem("");
    setPassphrase("");
    setDescription("");
    setError(null);
  };

  const handlePublicKeyChange = async (val: string) => {
    setPublicKey(val);
    if (val.trim().startsWith("ssh-rsa")) setAlgorithm("rsa");
    else if (val.trim().startsWith("ssh-ed25519")) setAlgorithm("ed25519");
    const fp = await computeOpenSshFingerprint(val);
    if (fp) setFingerprint(fp);
  };

  const handleSubmit = async () => {
    if (!name.trim() || !publicKey.trim() || !fingerprint.trim()) {
      setError("Name, Public Key, and Fingerprint are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveKey({
        name: name.trim(),
        algorithm,
        fingerprint: fingerprint.trim(),
        publicKey: publicKey.trim(),
        privateKeyPem: privateKeyPem.trim() || undefined,
        passphrase: passphrase || undefined,
        description: description.trim(),
        hasPassphrase: Boolean(passphrase),
      });
      resetForm();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const copyPublicKey = async (key: SshKeyRecord) => {
    await copyText(key.publicKey);
    setCopiedId(key.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">SSH Key Vault</h1>
          <p className="text-xs text-nex-muted">
            Create, import and manage Ed25519 and RSA key pairs. Private keys stay protected in OS keyring / encrypted vault.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-nex-border bg-nex-card px-3.5 py-2 text-xs font-semibold text-nex-text hover:border-nex-primary"
          >
            <FileKey className="h-4 w-4" />
            Import SSH Key
          </button>
          <button
            type="button"
            onClick={() => setGenerating(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
          >
            <Plus className="h-4 w-4" />
            Create Key
          </button>
        </div>
      </div>

      {keys.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <KeyRound className="mx-auto mb-3 h-9 w-9 text-nex-accent" />
          <p className="text-sm font-semibold text-nex-text">No Managed Keys Yet</p>
          <p className="mt-1 text-xs text-nex-muted">
            Create a key and add it to your servers, or import one you already have.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {keys.map((k) => (
            <div
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-nex-border bg-nex-card p-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-nex-text">{k.name}</span>
                  <span className="rounded bg-nex-bg px-2 py-0.5 text-[12px] font-semibold uppercase text-nex-accent">
                    {k.algorithm}
                  </span>
                  {k.hasPassphrase && (
                    <span className="inline-flex items-center gap-1 rounded bg-nex-success/15 px-2 py-0.5 text-[12px] text-nex-success">
                      <ShieldCheck className="h-3 w-3" />
                      Passphrase
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate font-mono text-xs text-nex-muted">{k.fingerprint}</div>
                {k.description && <div className="mt-1 text-xs text-nex-muted">{k.description}</div>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInstalling(k)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-2.5 py-1.5 text-xs text-nex-text hover:border-nex-accent"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Add to Server
                </button>
                <button
                  type="button"
                  onClick={() => void copyPublicKey(k)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-2.5 py-1.5 text-xs text-nex-text hover:border-nex-accent"
                >
                  {copiedId === k.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-nex-success" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Public Key
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await confirmDialog({ title: "Delete SSH key?", message: `"${k.name}" and its private key will be removed from the vault. Sessions using it will no longer authenticate.`, confirmLabel: "Delete key", danger: true })) {
                      void onDeleteKey(k.id);
                    }
                  }}
                  title="Delete key"
                  className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {generating && <GenerateKeyDialog onGenerate={onGenerateKey} onClose={() => setGenerating(false)} />}
      {installing && (
        <InstallKeyDialog
          sshKey={installing}
          connections={connections}
          onInstall={(connection, useForLogin) => onInstallKey(installing, connection, useForLogin)}
          onClose={() => setInstalling(null)}
        />
      )}

      {modalOpen && (
        <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-nex-border bg-nex-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-nex-border px-6 py-4">
              <h2 className="text-base font-bold text-nex-text">Import SSH Key</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-nex-muted hover:text-nex-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-6 text-xs">
              {error && (
                <div className="rounded-lg border border-nex-error/40 bg-nex-error/10 px-3 py-2 text-nex-error">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">Key Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Workstation Ed25519"
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">Algorithm</label>
                  <select
                    value={algorithm}
                    onChange={(e) => setAlgorithm(e.target.value as "ed25519" | "rsa")}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  >
                    <option value="ed25519">Ed25519</option>
                    <option value="rsa">RSA</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">OpenSSH Public Key</label>
                <textarea
                  rows={2}
                  value={publicKey}
                  onChange={(e) => void handlePublicKeyChange(e.target.value)}
                  placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA..."
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">SHA-256 Fingerprint</label>
                <input
                  type="text"
                  value={fingerprint}
                  onChange={(e) => setFingerprint(e.target.value)}
                  placeholder="SHA256:..."
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">
                  Private Key (PEM / OpenSSH — stored in keyring / encrypted vault)
                </label>
                <textarea
                  rows={3}
                  value={privateKeyPem}
                  onChange={(e) => setPrivateKeyPem(e.target.value)}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">Passphrase (optional)</label>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Production Bastion key"
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-nex-border px-6 py-4 text-xs">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-nex-border px-4 py-2 text-nex-muted hover:text-nex-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSubmit()}
                className="rounded-lg bg-nex-primary px-4 py-2 font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
