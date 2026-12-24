import { useState } from "react";
import { X, ShieldCheck, PlugZap } from "lucide-react";
import { PasswordInput } from "@/components/common/PasswordInput";
import { api } from "@/lib/tauri";
import type {
  AuthMethod,
  ConnectionProfile,
  ServerGroup,
  SshKeyRecord,
  UpsertConnectionPayload,
} from "@/types/nexssh";

interface ConnectionModalProps {
  initial?: ConnectionProfile | null;
  groups: ServerGroup[];
  sshKeys: SshKeyRecord[];
  onClose: () => void;
  onSave: (payload: UpsertConnectionPayload, connectAfter: boolean) => Promise<void>;
  onTestConnection?: (payload: UpsertConnectionPayload) => Promise<string>;
}

export function ConnectionModal({
  initial,
  groups,
  sshKeys,
  onClose,
  onSave,
  onTestConnection,
}: ConnectionModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [host, setHost] = useState(initial?.host ?? "");
  const [port, setPort] = useState(initial?.port ?? 22);
  const [username, setUsername] = useState(initial?.username ?? "ubuntu");
  const [authMethod, setAuthMethod] = useState<AuthMethod>(initial?.authMethod ?? "private_key");
  const [passwordOrPassphrase, setPasswordOrPassphrase] = useState("");
  const [sshKeyId, setSshKeyId] = useState<string>(initial?.sshKeyId ?? "");
  const [identityFile, setIdentityFile] = useState(initial?.identityFile ?? "");
  const [groupId, setGroupId] = useState<string>(initial?.groupId ?? "");
  const [tagsRaw, setTagsRaw] = useState((initial?.tags ?? []).join(", "));
  const [isFavorite, setIsFavorite] = useState(initial?.isFavorite ?? false);
  const [connectTimeoutSecs, setConnectTimeoutSecs] = useState(initial?.connectTimeoutSecs ?? 15);
  const [keepAliveIntervalSecs, setKeepAliveIntervalSecs] = useState(
    initial?.keepAliveIntervalSecs ?? 30
  );
  const [sshOptions, setSshOptions] = useState(initial?.sshOptions ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const buildPayload = (): UpsertConnectionPayload => ({
    id: initial?.id,
    name: name.trim(),
    host: host.trim(),
    port: Number(port) || 22,
    username: username.trim(),
    authMethod,
    passwordOrPassphrase: passwordOrPassphrase || undefined,
    sshKeyId: sshKeyId || null,
    identityFile: identityFile.trim() || null,
    groupId: groupId || null,
    tags: tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    isFavorite,
    connectTimeoutSecs: Number(connectTimeoutSecs) || 15,
    // 0 is a choice of its own: it turns the keep-alive off.
    keepAliveIntervalSecs: Math.max(0, Number(keepAliveIntervalSecs) || 0),
    sshOptions: sshOptions.trim(),
    notes: notes.trim(),
  });

  const validate = (): string | null => {
    if (!name.trim()) return "Connection Name is required.";
    if (!host.trim()) return "Host / IP address is required.";
    if (!username.trim()) return "Username is required.";
    if (port < 1 || port > 65535) return "Port must be between 1 and 65535.";
    return null;
  };

  const handleSubmit = async (connectAfter: boolean) => {
    const err = validate();
    if (err) {
      setFeedback(err);
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onSave(buildPayload(), connectAfter);
      onClose();
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTest = async () => {
    const err = validate();
    if (err) {
      setFeedback(err);
      return;
    }
    if (!onTestConnection) return;
    setSubmitting(true);
    try {
      const msg = await onTestConnection(buildPayload());
      setFeedback(msg);
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-nex-border bg-nex-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-nex-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-nex-accent" />
            <h2 className="text-base font-bold text-nex-text">
              {initial ? "Edit SSH Connection" : "New SSH Connection"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm">
          {feedback && (
            <div className="rounded-lg border border-nex-warning/40 bg-nex-warning/10 px-4 py-2.5 text-xs text-nex-warning">
              {feedback}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                Connection Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production Web 01"
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">Group</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
              >
                <option value="">Ungrouped</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">Host / IP</label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="10.0.1.25 or prod.example.com"
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">Port</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                Authentication Type
              </label>
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as AuthMethod)}
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
              >
                <option value="private_key">SSH Private Key</option>
                <option value="password">Password</option>
                <option value="agent">SSH Agent</option>
              </select>
            </div>

            {authMethod === "private_key" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                  Managed SSH Key (optional)
                </label>
                <select
                  value={sshKeyId}
                  onChange={(e) => setSshKeyId(e.target.value)}
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
                >
                  <option value="">Specify Identity File Path</option>
                  {sshKeys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.algorithm})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {authMethod === "private_key" && !sshKeyId && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                Identity File Path
              </label>
              <input
                type="text"
                value={identityFile}
                onChange={(e) => setIdentityFile(e.target.value)}
                placeholder="~/.ssh/id_ed25519"
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
          )}

          {authMethod !== "agent" && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                {authMethod === "password"
                  ? "Password (stored in the system keyring)"
                  : "Private Key Passphrase (optional, stored in the system keyring)"}
              </label>
              <PasswordInput
                value={passwordOrPassphrase}
                onChange={setPasswordOrPassphrase}
                placeholder={
                  initial?.secretRef ? "Saved — click the eye to view, or type to replace" : "••••••••"
                }
                loadStored={
                  initial?.secretRef ? () => api.getConnectionSecret(initial.id) : undefined
                }
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-nex-muted">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="prod, ubuntu, web"
                className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-nex-text">
                <input
                  type="checkbox"
                  checked={isFavorite}
                  onChange={(e) => setIsFavorite(e.target.checked)}
                  className="h-4 w-4 rounded border-nex-border bg-nex-bg text-nex-primary"
                />
                Pin to Favorites
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-semibold text-nex-accent hover:underline"
          >
            {showAdvanced ? "Hide Advanced Settings" : "Show Advanced Settings"}
          </button>

          {showAdvanced && (
            <div className="space-y-3 rounded-xl border border-nex-border bg-nex-bg/60 p-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs text-nex-muted">
                    Connection Timeout (secs)
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    value={connectTimeoutSecs}
                    onChange={(e) => setConnectTimeoutSecs(Number(e.target.value))}
                    className="w-full rounded-lg border border-nex-border bg-nex-card px-3 py-1.5 text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-nex-muted">
                    Keep-Alive Interval (secs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={keepAliveIntervalSecs}
                    onChange={(e) => setKeepAliveIntervalSecs(Number(e.target.value))}
                    className="w-full rounded-lg border border-nex-border bg-nex-card px-3 py-1.5 text-nex-text"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-nex-muted">Extra SSH Options</label>
                <input
                  type="text"
                  value={sshOptions}
                  onChange={(e) => setSshOptions(e.target.value)}
                  placeholder="ProxyJump=bastion or ProxyCommand=…"
                  className="w-full rounded-lg border border-nex-border bg-nex-card px-3 py-1.5 font-mono text-xs text-nex-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-nex-muted">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-nex-border bg-nex-card px-3 py-1.5 text-xs text-nex-text"
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nex-border px-6 py-4">
          <button
            type="button"
            disabled={submitting}
            onClick={handleTest}
            className="inline-flex items-center gap-2 rounded-lg border border-nex-border bg-nex-bg px-3.5 py-2 text-xs font-semibold text-nex-text hover:border-nex-accent disabled:opacity-50"
          >
            <PlugZap className="h-3.5 w-3.5 text-nex-accent" />
            Test Connection
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-nex-border px-4 py-2 text-xs font-semibold text-nex-muted hover:text-nex-text"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit(false)}
              className="rounded-lg border border-nex-primary/50 bg-nex-primary/20 px-4 py-2 text-xs font-semibold text-nex-text hover:bg-nex-primary/30 disabled:opacity-50"
            >
              Save
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit(true)}
              className="rounded-lg bg-nex-primary px-4 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
            >
              Save &amp; Connect
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
