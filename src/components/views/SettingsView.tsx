import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { getVersion } from "@tauri-apps/api/app";
import {
  Download,
  KeyRound,
  Lock,
  Save,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from "lucide-react";
import { isTauriRuntime } from "@/lib/tauri";
import type { AppSettings, KnownHostRecord, VaultStatus } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";
import { useHomeBackground } from "@/lib/preferences";

interface SettingsViewProps {
  settings: AppSettings;
  vaultStatus: VaultStatus;
  knownHosts: KnownHostRecord[];
  onSave: (next: AppSettings) => Promise<void>;
  onUnlockVault: (masterPassword: string) => Promise<void>;
  onLockVault: () => Promise<void>;
  onExportBackup: (filePath: string, password: string) => Promise<number>;
  onImportBackup: (filePath: string, password: string) => Promise<number>;
  onDeleteKnownHost: (id: string) => Promise<void>;
}

export function SettingsView({
  settings,
  vaultStatus,
  knownHosts,
  onSave,
  onUnlockVault,
  onLockVault,
  onExportBackup,
  onImportBackup,
  onDeleteKnownHost,
}: SettingsViewProps) {
  const [homeBackground, setHomeBackground] = useHomeBackground();
  const [form, setForm] = useState<AppSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [masterPw, setMasterPw] = useState("");
  const [backupPw, setBackupPw] = useState("");

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const showNotice = (msg: string) => {
    setErrorNotice(null);
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleSave = async () => {
    try {
      await onSave(form);
      showNotice("Settings saved.");
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUnlock = async () => {
    if (!masterPw) {
      setErrorNotice("Enter a master password to unlock or initialize the vault.");
      return;
    }
    try {
      await onUnlockVault(masterPw);
      setMasterPw("");
      showNotice("Encrypted local vault unlocked.");
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async () => {
    if (!backupPw) {
      setErrorNotice("Enter a backup encryption password first.");
      return;
    }
    try {
      let path: string | null = null;
      if (isTauriRuntime()) {
        path = await saveDialog({
          defaultPath: "hatch-backup.nexsshbackup",
          filters: [{ name: "Hatch Encrypted Backup", extensions: ["nexsshbackup"] }],
        });
      }
      if (!path) return;
      const count = await onExportBackup(path, backupPw);
      setBackupPw("");
      showNotice(`Encrypted backup exported (${count} connection profiles).`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const handleImport = async () => {
    if (!backupPw) {
      setErrorNotice("Enter the backup decryption password first.");
      return;
    }
    try {
      let selected: string | string[] | null = null;
      if (isTauriRuntime()) {
        selected = await openDialog({
          multiple: false,
          filters: [{ name: "Hatch Encrypted Backup", extensions: ["nexsshbackup"] }],
        });
      }
      const path = Array.isArray(selected) ? selected[0] : selected;
      if (!path) return;
      const count = await onImportBackup(path, backupPw);
      setBackupPw("");
      showNotice(`Restored ${count} connection profiles from encrypted backup.`);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => {
    if (isTauriRuntime()) void getVersion().then(setAppVersion).catch(() => undefined);
  }, []);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-baseline gap-2 text-xl font-bold text-nex-text">
            Application Settings
            {appVersion && (
              <span className="rounded-md bg-nex-sidebar px-1.5 py-0.5 font-mono text-[12px] font-medium text-nex-muted ring-1 ring-nex-border">
                v{appVersion}
              </span>
            )}
          </h1>
          <p className="text-xs text-nex-muted">
            Configure terminal rendering, SSH defaults, encrypted local vault, backups, and known hosts.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-4 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
        >
          <Save className="h-4 w-4" />
          Save Settings
        </button>
      </div>

      {savedNotice && (
        <div className="rounded-lg border border-nex-success/40 bg-nex-success/10 px-4 py-2 text-xs text-nex-success">
          {savedNotice}
        </div>
      )}
      {errorNotice && (
        <div className="rounded-lg border border-nex-error/40 bg-nex-error/10 px-4 py-2 text-xs text-nex-error">
          {errorNotice}
        </div>
      )}

      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-3">
        <h2 className="text-sm font-semibold text-nex-text">Appearance</h2>
        <label className="flex items-start gap-2 text-xs text-nex-text">
          <input
            type="checkbox"
            checked={homeBackground}
            onChange={(e) => setHomeBackground(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-nex-border bg-nex-bg"
          />
          <span>
            Animated home screen background
            <span className="block text-nex-muted">
              A slowly turning 3D network behind the home screen. It only runs while the home screen is open, and
              stops when your system asks for reduced motion. Takes effect right away.
            </span>
          </span>
        </label>
      </section>

      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-nex-text">Terminal</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
          <div>
            <label className="mb-1 block text-nex-muted">Font Family</label>
            <input
              type="text"
              value={form.terminalFontFamily}
              onChange={(e) => setForm({ ...form, terminalFontFamily: e.target.value })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
          <div>
            <label className="mb-1 block text-nex-muted">Font Size (px)</label>
            <input
              type="number"
              min={10}
              max={24}
              value={form.terminalFontSize}
              onChange={(e) => setForm({ ...form, terminalFontSize: Number(e.target.value) })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
          <div>
            <label className="mb-1 block text-nex-muted">Scrollback Lines</label>
            <input
              type="number"
              min={500}
              max={100000}
              value={form.terminalScrollback}
              onChange={(e) => setForm({ ...form, terminalScrollback: Number(e.target.value) })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
        </div>
        <label className="flex items-start gap-2 text-xs text-nex-text">
          <input
            type="checkbox"
            checked={form.terminalCopyOnSelect}
            onChange={(e) => setForm({ ...form, terminalCopyOnSelect: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-nex-border bg-nex-bg"
          />
          <span>
            Copy on select, paste on right-click
            <span className="block text-nex-muted">
              Selecting text in a terminal copies it to the clipboard; right-clicking pastes the clipboard into the session.
            </span>
          </span>
        </label>
      </section>

      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-nex-text">SSH & Security Defaults</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
          <div>
            <label className="mb-1 block text-nex-muted">Default Port</label>
            <input
              type="number"
              value={form.defaultSshPort}
              onChange={(e) => setForm({ ...form, defaultSshPort: Number(e.target.value) })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
          <div>
            <label className="mb-1 block text-nex-muted">Timeout (secs)</label>
            <input
              type="number"
              value={form.defaultTimeoutSecs}
              onChange={(e) => setForm({ ...form, defaultTimeoutSecs: Number(e.target.value) })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
          <div>
            <label className="mb-1 block text-nex-muted">Keep-Alive (secs)</label>
            <input
              type="number"
              value={form.defaultKeepAliveSecs}
              onChange={(e) => setForm({ ...form, defaultKeepAliveSecs: Number(e.target.value) })}
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
            />
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-nex-text">
          <input
            type="checkbox"
            checked={form.requireMasterPassword}
            onChange={(e) => setForm({ ...form, requireMasterPassword: e.target.checked })}
            className="h-4 w-4 rounded border-nex-border bg-nex-bg"
          />
          Require Master Password lock screen when encrypted vault is initialized
        </label>
      </section>

      {/* Fallback Encrypted Vault & Master Password */}
      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-nex-text">
              <KeyRound className="h-4 w-4 text-nex-accent" />
              Encrypted Local Vault (Argon2id + AES-256-GCM)
            </h2>
            <p className="text-xs text-nex-muted">
              Fallback encrypted storage (`vault.enc`, mode 0600) when Linux Secret Service is unavailable.
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              vaultStatus.unlocked
                ? "bg-nex-success/15 text-nex-success"
                : "bg-nex-warning/15 text-nex-warning"
            }`}
          >
            {vaultStatus.unlocked
              ? `Unlocked (${vaultStatus.secretCount} secrets)`
              : vaultStatus.initialized
                ? "Locked"
                : "Not Initialized"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {!vaultStatus.unlocked ? (
            <>
              <input
                type="password"
                value={masterPw}
                onChange={(e) => setMasterPw(e.target.value)}
                placeholder={
                  vaultStatus.initialized ? "Enter master password..." : "Create master password..."
                }
                className="flex-1 min-w-[220px] rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
              />
              <button
                type="button"
                onClick={() => void handleUnlock()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-nex-primary px-3.5 py-2 font-semibold text-white hover:bg-nex-primary/90"
              >
                <Unlock className="h-3.5 w-3.5" />
                {vaultStatus.initialized ? "Unlock Vault" : "Initialize Vault"}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void onLockVault()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-3.5 py-2 font-semibold text-nex-text hover:border-nex-warning"
            >
              <Lock className="h-3.5 w-3.5 text-nex-warning" />
              Lock Vault
            </button>
          )}
        </div>
      </section>

      {/* Encrypted Backup Bundle */}
      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-nex-text">
            <ShieldCheck className="h-4 w-4 text-nex-primary" />
            Encrypted Workspace Backup (.nexsshbackup)
          </h2>
          <p className="text-xs text-nex-muted">
            Export or restore profiles, groups, tunnels, commands, snippets, known hosts, and accessible credentials encrypted with Argon2id + AES-256-GCM.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <input
            type="password"
            value={backupPw}
            onChange={(e) => setBackupPw(e.target.value)}
            placeholder="Backup encryption / decryption password..."
            className="flex-1 min-w-[220px] rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
          />
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-3.5 py-2 font-semibold text-nex-text hover:border-nex-accent"
          >
            <Download className="h-3.5 w-3.5 text-nex-accent" />
            Export Backup
          </button>
          <button
            type="button"
            onClick={() => void handleImport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-3.5 py-2 font-semibold text-nex-text hover:border-nex-primary"
          >
            <Upload className="h-3.5 w-3.5 text-nex-primary" />
            Import Backup
          </button>
        </div>
      </section>

      {/* Known Hosts Manager */}
      <section className="rounded-xl border border-nex-border bg-nex-card p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-nex-text">Trusted SSH Known Hosts</h2>
          <p className="text-xs text-nex-muted">
            Host key fingerprints verified by TOFU or manual approval ({knownHosts.length} trusted).
          </p>
        </div>
        {knownHosts.length === 0 ? (
          <p className="text-xs text-nex-muted">No trusted host keys stored yet.</p>
        ) : (
          <div className="divide-y divide-nex-border rounded-lg border border-nex-border bg-nex-bg">
            {knownHosts.map((kh) => (
              <div
                key={kh.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-nex-text">
                    {kh.host}:{kh.port}{" "}
                    <span className="ml-2 text-nex-accent">{kh.keyType}</span>
                  </div>
                  <div className="truncate font-mono text-[12px] text-nex-muted">
                    {kh.fingerprint}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (await confirmDialog({ title: "Remove trusted host key?", message: `You will be asked to verify ${kh.host}:${kh.port} again on the next connection.`, confirmLabel: "Remove", danger: true })) {
                      void onDeleteKnownHost(kh.id);
                    }
                  }}
                  title="Revoke host key"
                  className="rounded p-1.5 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
