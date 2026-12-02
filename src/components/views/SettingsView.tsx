import { useState } from "react";
import { Save } from "lucide-react";
import type { AppSettings } from "@/types/nexssh";

interface SettingsViewProps {
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
}

export function SettingsView({ settings, onSave }: SettingsViewProps) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = async () => {
    await onSave(form);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-nex-text">Application Settings</h1>
          <p className="text-xs text-nex-muted">
            Configure terminal rendering, SSH defaults, appearance, and security policy.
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
          Settings saved.
        </div>
      )}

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
          Require Master Password when OS keyring is unavailable
        </label>
      </section>
    </div>
  );
}
