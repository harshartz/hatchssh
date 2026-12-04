import { useState } from "react";
import { Loader2, Save, Zap } from "lucide-react";
import { PasswordInput } from "@/components/common/PasswordInput";
import type { AuthMethod, QuickConnectPayload } from "@/types/nexssh";

export interface QuickConnectSaveOptions {
  name: string;
  /** Open a session right after saving ("Save & Connect"); false = "Save" only. */
  connect: boolean;
}

type Action = "connect" | "save" | "saveConnect";

interface QuickConnectFormProps {
  defaultPort?: number;
  autoFocus?: boolean;
  onConnect: (
    payload: QuickConnectPayload,
    save: QuickConnectSaveOptions | null
  ) => Promise<void>;
}

/** Split "user@host:port" into its parts. IPv6 literals must be bracketed: [::1]:22. */
export function parseHostInput(raw: string): { host: string; username?: string; port?: number } {
  let rest = raw.trim();
  let username: string | undefined;
  let port: number | undefined;

  const at = rest.lastIndexOf("@");
  if (at > 0) {
    username = rest.slice(0, at);
    rest = rest.slice(at + 1);
  }

  const bracketed = rest.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (bracketed) {
    rest = bracketed[1];
    if (bracketed[2]) port = Number(bracketed[2]);
  } else {
    const hostPort = rest.match(/^([^:]+):(\d+)$/);
    if (hostPort) {
      rest = hostPort[1];
      port = Number(hostPort[2]);
    }
  }
  return { host: rest, username, port };
}

const AUTH_OPTIONS: { id: AuthMethod; label: string }[] = [
  { id: "password", label: "Password" },
  { id: "private_key", label: "SSH Key" },
  { id: "agent", label: "Agent" },
];

const inputClass =
  "w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-sm text-nex-text placeholder:text-nex-muted/70 focus:border-nex-primary focus:outline-none focus:ring-2 focus:ring-nex-primary/20";

export function QuickConnectForm({ defaultPort = 22, autoFocus, onConnect }: QuickConnectFormProps) {
  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [port, setPort] = useState<number | "">(defaultPort);
  const [authMethod, setAuthMethod] = useState<AuthMethod>("password");
  const [secret, setSecret] = useState("");
  const [identityFile, setIdentityFile] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Pull user/port out of "user@host:port" as soon as the host field loses focus.
  const normalizeHost = () => {
    const parsed = parseHostInput(host);
    setHost(parsed.host);
    if (parsed.username) setUsername(parsed.username);
    if (parsed.port) setPort(parsed.port);
  };

  const submit = async (action: Action) => {
    const parsed = parseHostInput(host);
    const finalUser = (parsed.username ?? username).trim();
    const finalPort = parsed.port ?? (Number(port) || 22);

    if (!parsed.host) return setError("Enter a host or IP address.");
    if (/\s/.test(parsed.host)) return setError("Host cannot contain spaces.");
    if (!finalUser) return setError("Enter a username.");
    if (finalPort < 1 || finalPort > 65535) return setError("Port must be between 1 and 65535.");
    if (authMethod === "password" && !secret) return setError("Enter the password.");

    setBusy(action);
    setError(null);
    setNotice(null);
    const finalName = name.trim() || `${finalUser}@${parsed.host}`;
    try {
      await onConnect(
        {
          host: parsed.host,
          port: finalPort,
          username: finalUser,
          authMethod,
          passwordOrPassphrase: secret || undefined,
          identityFile: authMethod === "private_key" ? identityFile.trim() || null : null,
        },
        action === "connect" ? null : { name: finalName, connect: action === "saveConnect" }
      );
      if (action === "save") {
        setNotice(`Saved “${finalName}”. It's in the sidebar.`);
        setSecret("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit("connect");
      }}
      className="space-y-3.5"
      aria-label="Quick Connect"
    >
      <div className="grid grid-cols-[1fr_88px] gap-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-nex-muted">Host</span>
          <input
            autoFocus={autoFocus}
            value={host}
            onChange={(e) => setHost(e.target.value)}
            onBlur={normalizeHost}
            placeholder="user@server.example.com"
            spellCheck={false}
            autoCapitalize="off"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-nex-muted">Port</span>
          <input
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value === "" ? "" : Number(e.target.value))}
            className={inputClass}
          />
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-nex-muted">Username</span>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="root"
          spellCheck={false}
          autoCapitalize="off"
          className={inputClass}
        />
      </label>

      <div>
        <span className="mb-1 block text-xs font-medium text-nex-muted">Authentication</span>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-nex-sidebar p-1 ring-1 ring-nex-border">
          {AUTH_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAuthMethod(opt.id)}
              aria-pressed={authMethod === opt.id}
              className={`rounded-md py-1.5 text-xs font-medium transition ${
                authMethod === opt.id
                  ? "bg-nex-card text-nex-text shadow-sm ring-1 ring-nex-border"
                  : "text-nex-muted hover:text-nex-text"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {authMethod === "password" && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-nex-muted">Password</span>
          <PasswordInput value={secret} onChange={setSecret} className={inputClass} />
        </label>
      )}

      {authMethod === "private_key" && (
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-nex-muted">Key file</span>
            <input
              value={identityFile}
              onChange={(e) => setIdentityFile(e.target.value)}
              placeholder="~/.ssh/id_ed25519"
              spellCheck={false}
              className={`${inputClass} font-mono text-xs`}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-nex-muted">Passphrase</span>
            <PasswordInput
              value={secret}
              onChange={setSecret}
              placeholder="Optional"
              className={inputClass}
            />
          </label>
        </div>
      )}

      {authMethod === "agent" && (
        <p className="text-xs text-nex-muted">Uses the keys loaded in your running ssh-agent.</p>
      )}

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-nex-muted">
          Session name <span className="font-normal text-nex-muted/70">(used when saving)</span>
        </span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={host ? `${username || "user"}@${parseHostInput(host).host}` : "e.g. Production web"}
          className={inputClass}
        />
      </label>

      {error && (
        <p role="alert" className="text-xs text-nex-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs text-nex-success">
          {notice}
        </p>
      )}

      <div className="grid grid-cols-[1fr_1.4fr] gap-2">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void submit("save")}
          title="Save credentials to the keyring without connecting"
          className="flex items-center justify-center gap-1.5 rounded-lg border border-nex-border py-2 text-sm font-medium text-nex-text transition hover:bg-nex-sidebar disabled:opacity-60"
        >
          {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void submit("saveConnect")}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-nex-primary/50 bg-nex-primary/10 py-2 text-sm font-semibold text-nex-primary transition hover:bg-nex-primary/20 disabled:opacity-60"
        >
          {busy === "saveConnect" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save &amp; Connect
        </button>
      </div>
      <button
        type="submit"
        disabled={busy !== null}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-nex-primary py-2.5 text-sm font-semibold text-white transition hover:bg-nex-primary/90 disabled:opacity-60"
      >
        {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
        Connect
      </button>
    </form>
  );
}
