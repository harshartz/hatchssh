import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { getVersion } from "@tauri-apps/api/app";
import {
  Archive,
  Check,
  Copy,
  Download,
  Fingerprint,
  KeyRound,
  Lock,
  Minus,
  Moon,
  Network,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { isTauriRuntime } from "@/lib/tauri";
import type { AppSettings, KnownHostRecord, VaultStatus } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";
import { PasswordInput } from "@/components/common/PasswordInput";
import { useHomeBackground } from "@/lib/preferences";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/toast";
import { SMART_FEATURES, clearLearnedCommands, useSmartRow } from "@/components/smart/SmartSettings";
import { isCommandHistorySaved } from "@/lib/smart/commandHistory";

interface SettingsViewProps {
  settings: AppSettings;
  vaultStatus: VaultStatus;
  knownHosts: KnownHostRecord[];
  onSave: (next: AppSettings) => Promise<void>;
  /** Applies and stores the theme straight away (no Save needed). */
  onSetTheme: (theme: AppSettings["theme"]) => void;
  onUnlockVault: (masterPassword: string) => Promise<void>;
  onLockVault: () => Promise<void>;
  onExportBackup: (filePath: string, password: string) => Promise<number>;
  onImportBackup: (filePath: string, password: string) => Promise<number>;
  onDeleteKnownHost: (id: string) => Promise<void>;
  onImportSshConfig: () => void;
}

type SectionId = "appearance" | "terminal" | "smart" | "connections" | "vault" | "backup" | "known-hosts";

const SECTIONS: { id: SectionId; label: string; icon: LucideIcon }[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "terminal", label: "Terminal", icon: Terminal },
  { id: "smart", label: "Smart features", icon: Sparkles },
  { id: "connections", label: "Connections", icon: Network },
  { id: "vault", label: "Password vault", icon: KeyRound },
  { id: "backup", label: "Backup", icon: Archive },
  { id: "known-hosts", label: "Known hosts", icon: Fingerprint },
];

const FONT_PRESETS = [
  "JetBrains Mono, monospace",
  "Fira Code, monospace",
  "Cascadia Code, monospace",
  "Ubuntu Mono, monospace",
  "DejaVu Sans Mono, monospace",
  "monospace",
];

/** Allowed ranges for the numeric settings; out of range blocks saving. */
const LIMITS = {
  terminalFontSize: { min: 10, max: 24 },
  terminalScrollback: { min: 500, max: 100000 },
  defaultSshPort: { min: 1, max: 65535 },
  defaultTimeoutSecs: { min: 1, max: 300 },
  defaultKeepAliveSecs: { min: 0, max: 3600 },
} as const;
type NumericKey = keyof typeof LIMITS;

const SECTION_OF: Record<NumericKey, SectionId> = {
  terminalFontSize: "terminal",
  terminalScrollback: "terminal",
  defaultSshPort: "connections",
  defaultTimeoutSecs: "connections",
  defaultKeepAliveSecs: "connections",
};

function inRange(key: NumericKey, value: number): boolean {
  const { min, max } = LIMITS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Settings the Save button covers. The theme is saved on its own, as soon as it changes. */
function sameSettings(a: AppSettings, b: AppSettings): boolean {
  return (Object.keys(a) as (keyof AppSettings)[]).every((k) => k === "theme" || a[k] === b[k]);
}

const inputClass =
  "w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-xs text-nex-text outline-none transition focus:border-nex-primary focus:ring-2 focus:ring-nex-primary/25";
const secondaryButton =
  "inline-flex items-center gap-1.5 rounded-lg border border-nex-border bg-nex-bg px-3.5 py-2 text-xs font-semibold text-nex-text transition hover:border-nex-primary disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex items-center gap-1.5 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-nex-primary/90 disabled:cursor-not-allowed disabled:opacity-50";

export function SettingsView({
  settings,
  vaultStatus,
  knownHosts,
  onSave,
  onSetTheme,
  onUnlockVault,
  onLockVault,
  onExportBackup,
  onImportBackup,
  onDeleteKnownHost,
  onImportSshConfig,
}: SettingsViewProps) {
  const [homeBackground, setHomeBackground] = useHomeBackground();
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [masterPw, setMasterPw] = useState("");
  const [backupPw, setBackupPw] = useState("");
  const [hostQuery, setHostQuery] = useState("");
  const [activeSection, setActiveSection] = useState<SectionId>("appearance");
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Follow outside changes (e.g. the theme button in the title bar) without
  // throwing away edits the user has not saved yet.
  const lastSettings = useRef(settings);
  useEffect(() => {
    const previous = lastSettings.current;
    lastSettings.current = settings;
    setForm((current) => (sameSettings(current, previous) ? settings : { ...current, theme: settings.theme }));
  }, [settings]);

  useEffect(() => {
    if (isTauriRuntime()) void getVersion().then(setAppVersion).catch(() => undefined);
  }, []);

  const dirty = !sameSettings(form, settings);
  const invalid = (Object.keys(LIMITS) as NumericKey[]).filter((k) => !inRange(k, form[k]));
  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const fail = (err: unknown) => toast(err instanceof Error ? err.message : String(err), { kind: "error" });

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({ ...form, theme: settings.theme });
      toast("Settings saved");
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  };

  const handleUnlock = async () => {
    if (!masterPw) {
      toast(vaultStatus.initialized ? "Enter your master password" : "Choose a master password", { kind: "error" });
      return;
    }
    try {
      await onUnlockVault(masterPw);
      setMasterPw("");
      toast(vaultStatus.initialized ? "Vault unlocked" : "Vault created and unlocked");
    } catch (err) {
      fail(err);
    }
  };

  const handleExport = async () => {
    try {
      if (!isTauriRuntime()) return;
      const path = await saveDialog({
        defaultPath: "hatch-backup.nexsshbackup",
        filters: [{ name: "Hatch Encrypted Backup", extensions: ["nexsshbackup"] }],
      });
      if (!path) return;
      const count = await onExportBackup(path, backupPw);
      setBackupPw("");
      toast("Backup exported", { detail: `${count} saved ${count === 1 ? "session" : "sessions"}` });
    } catch (err) {
      fail(err);
    }
  };

  const handleImport = async () => {
    try {
      if (!isTauriRuntime()) return;
      const selected = await openDialog({
        multiple: false,
        filters: [{ name: "Hatch Encrypted Backup", extensions: ["nexsshbackup"] }],
      });
      const path = Array.isArray(selected) ? selected[0] : selected;
      if (!path) return;
      const count = await onImportBackup(path, backupPw);
      setBackupPw("");
      toast("Backup restored", { detail: `${count} saved ${count === 1 ? "session" : "sessions"}` });
    } catch (err) {
      fail(err);
    }
  };

  const goTo = (id: SectionId) => {
    setActiveSection(id);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  /** Topics holding a value that blocks saving; it may not be the one on screen. */
  const invalidSections = SECTIONS.filter(({ id }) => invalid.some((k) => SECTION_OF[k] === id));

  const filteredHosts = useMemo(() => {
    const q = hostQuery.trim().toLowerCase();
    if (!q) return knownHosts;
    return knownHosts.filter((kh) =>
      `${kh.host}:${kh.port} ${kh.keyType} ${kh.fingerprint}`.toLowerCase().includes(q),
    );
  }, [knownHosts, hostQuery]);

  const vaultBadge = vaultStatus.unlocked
    ? { text: `Unlocked · ${vaultStatus.secretCount} ${vaultStatus.secretCount === 1 ? "secret" : "secrets"}`, cls: "bg-nex-success/15 text-nex-success" }
    : vaultStatus.initialized
      ? { text: "Locked", cls: "bg-nex-warning/15 text-nex-warning" }
      : { text: "Not set up", cls: "bg-nex-muted/15 text-nex-muted" };

  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* Topics: a menu beside the page, or a row above it in a narrow window. */}
      <nav
        className="shrink-0 border-b border-nex-border p-3 md:w-52 md:overflow-y-auto md:border-b-0 md:border-r md:px-3 md:py-5"
        aria-label="Settings topics"
      >
        <div className="mb-2 px-2.5 md:mb-4">
          <h1 className="text-lg font-bold text-nex-text">Settings</h1>
          {appVersion && <p className="font-mono text-[11px] text-nex-muted">Hatch v{appVersion}</p>}
        </div>
        <ul className="flex flex-wrap gap-0.5 md:block md:space-y-0.5">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    active
                      ? "bg-nex-primary/15 text-nex-text"
                      : "text-nex-muted hover:bg-nex-card hover:text-nex-text"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-nex-primary" : ""}`} />
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <main ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-6 px-6 py-6">
          {activeSection === "appearance" && (
            <Section icon={Palette} title="Appearance" description="These apply right away.">
              <Row title="Theme" description="Colours for the whole app.">
                <Segmented
                  value={settings.theme}
                  onChange={onSetTheme}
                  options={[
                    { value: "dark", label: "Dark", icon: Moon },
                    { value: "light", label: "Light", icon: Sun },
                  ]}
                />
              </Row>
              <Row
                title="Animated home background"
                description="A slowly turning 3D network behind the home screen. Paused when the home screen is hidden or your system asks for reduced motion."
              >
                <Switch checked={homeBackground} onChange={setHomeBackground} label="Animated home background" />
              </Row>
            </Section>
          )}

          {activeSection === "terminal" && (
            <Section icon={Terminal} title="Terminal" description="How sessions look and behave.">
              <Row title="Font" description="Any monospace font installed on this computer.">
                <div className="w-60">
                  <input
                    type="text"
                    list="hatch-font-presets"
                    value={form.terminalFontFamily}
                    onChange={(e) => set("terminalFontFamily", e.target.value)}
                    spellCheck={false}
                    aria-label="Terminal font"
                    className={inputClass}
                  />
                  <datalist id="hatch-font-presets">
                    {FONT_PRESETS.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
              </Row>
              <Row title="Font size" description={`${LIMITS.terminalFontSize.min} to ${LIMITS.terminalFontSize.max} px.`}>
                <Stepper
                  value={form.terminalFontSize}
                  onChange={(v) => set("terminalFontSize", v)}
                  {...LIMITS.terminalFontSize}
                  unit="px"
                  label="Font size"
                />
              </Row>
              <div className="px-5 py-4">
                <TerminalPreview fontFamily={form.terminalFontFamily} fontSize={form.terminalFontSize} />
              </div>
              <Row title="Scrollback" description="Lines kept for scrolling back. More lines use more memory.">
                <NumberField
                  value={form.terminalScrollback}
                  onChange={(v) => set("terminalScrollback", v)}
                  {...LIMITS.terminalScrollback}
                  step={500}
                  unit="lines"
                  label="Scrollback lines"
                />
              </Row>
              <Row
                title="Copy on select, paste on right-click"
                description="Selecting text copies it; right-clicking pastes into the session."
              >
                <Switch
                  checked={form.terminalCopyOnSelect}
                  onChange={(v) => set("terminalCopyOnSelect", v)}
                  label="Copy on select"
                />
              </Row>
            </Section>
          )}

          {activeSection === "smart" && (
            <Section
              icon={Sparkles}
              title="Smart features"
              description="These work without AI, using only this computer and your servers. They apply right away."
            >
              {SMART_FEATURES.map((f) => (
                <SmartRow key={f.id} {...f} />
              ))}
              <Row
                title="Learned commands"
                description={
                  isCommandHistorySaved()
                    ? "Kept encrypted on this computer, and forgotten after 90 days without use. Commands that look like they contain a password or token are skipped."
                    : "Forgotten when Hatch closes: saving them needs a system keyring or an unlocked password vault."
                }
              >
                <button type="button" onClick={() => void clearLearnedCommands()} className={secondaryButton}>
                  Clear
                </button>
              </Row>
            </Section>
          )}

          {activeSection === "connections" && (
            <Section
              icon={Network}
              title="Connections"
              description="Defaults for new sessions. Each saved session can override them."
            >
              <Row title="Import from SSH config" description="Add the servers in ~/.ssh/config, including jump hosts.">
                <button type="button" onClick={onImportSshConfig} className={secondaryButton}>
                  Choose servers…
                </button>
              </Row>
              <Row title="Default port" description="Port used when a session doesn't set one.">
                <NumberField
                  value={form.defaultSshPort}
                  onChange={(v) => set("defaultSshPort", v)}
                  {...LIMITS.defaultSshPort}
                  label="Default port"
                />
              </Row>
              <Row title="Connection timeout" description="How long to wait for a server before giving up.">
                <NumberField
                  value={form.defaultTimeoutSecs}
                  onChange={(v) => set("defaultTimeoutSecs", v)}
                  {...LIMITS.defaultTimeoutSecs}
                  unit="sec"
                  label="Connection timeout"
                />
              </Row>
              <Row title="Keep-alive interval" description="Ping idle sessions so they aren't dropped. 0 turns it off.">
                <NumberField
                  value={form.defaultKeepAliveSecs}
                  onChange={(v) => set("defaultKeepAliveSecs", v)}
                  {...LIMITS.defaultKeepAliveSecs}
                  unit="sec"
                  label="Keep-alive interval"
                />
              </Row>
            </Section>
          )}

          {activeSection === "vault" && (
            <Section
              icon={KeyRound}
              title="Password vault"
              description="Hatch keeps passwords in your system keyring. When no keyring is available, it uses this encrypted vault, protected by a master password."
              aside={<span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${vaultBadge.cls}`}>{vaultBadge.text}</span>}
            >
              <div className="px-5 py-4">
                {vaultStatus.unlocked ? (
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-xs text-nex-muted">The vault is open for this session of Hatch.</p>
                    <button type="button" onClick={() => void onLockVault().catch(fail)} className={secondaryButton}>
                      <Lock className="h-3.5 w-3.5 text-nex-warning" />
                      Lock now
                    </button>
                  </div>
                ) : (
                  <form
                    className="flex flex-wrap items-start gap-2.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleUnlock();
                    }}
                  >
                    <div className="min-w-[220px] flex-1">
                      <PasswordInput
                        value={masterPw}
                        onChange={setMasterPw}
                        placeholder={vaultStatus.initialized ? "Master password" : "Choose a master password"}
                        aria-label="Master password"
                        className={inputClass}
                      />
                    </div>
                    <button type="submit" className={primaryButton} disabled={!masterPw}>
                      <Unlock className="h-3.5 w-3.5" />
                      {vaultStatus.initialized ? "Unlock" : "Set up vault"}
                    </button>
                  </form>
                )}
              </div>
              <Row title="Ask for the master password at launch" description="Show a lock screen when Hatch starts, once the vault is set up.">
                <Switch
                  checked={form.requireMasterPassword}
                  onChange={(v) => set("requireMasterPassword", v)}
                  label="Ask for the master password at launch"
                />
              </Row>
            </Section>
          )}

          {activeSection === "backup" && (
            <Section
              icon={Archive}
              title="Backup"
              description="Save sessions, groups, tunnels, commands, snippets, known hosts, passwords, workspaces and smart settings to one encrypted file, or restore from one."
            >
              <div className="space-y-3 px-5 py-4">
                <PasswordInput
                  value={backupPw}
                  onChange={setBackupPw}
                  placeholder="Backup password"
                  aria-label="Backup password"
                  className={inputClass}
                />
                <div className="flex flex-wrap items-center gap-2.5">
                  <button type="button" onClick={() => void handleExport()} disabled={!backupPw} className={secondaryButton}>
                    <Download className="h-3.5 w-3.5 text-nex-accent" />
                    Export backup…
                  </button>
                  <button type="button" onClick={() => void handleImport()} disabled={!backupPw} className={secondaryButton}>
                    <Upload className="h-3.5 w-3.5 text-nex-primary" />
                    Restore from backup…
                  </button>
                  <span className="text-[11px] text-nex-muted">
                    {backupPw ? "Keep this password: the file can't be opened without it." : "Enter a password to enable."}
                  </span>
                </div>
              </div>
            </Section>
          )}

          {activeSection === "known-hosts" && (
            <Section
              icon={Fingerprint}
              title="Known hosts"
              description="Servers whose identity you've accepted. If a server's key changes, Hatch warns you before connecting."
              aside={<span className="rounded-full bg-nex-sidebar px-2.5 py-1 text-[11px] font-semibold text-nex-muted ring-1 ring-nex-border">{knownHosts.length}</span>}
            >
              <div className="space-y-3 px-5 py-4">
                {knownHosts.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-nex-border px-4 py-6 text-center text-xs text-nex-muted">
                    No servers yet. They appear here after your first connection to each one.
                  </div>
                ) : (
                  <>
                    {knownHosts.length > 4 && (
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-nex-muted" />
                        <input
                          type="search"
                          value={hostQuery}
                          onChange={(e) => setHostQuery(e.target.value)}
                          placeholder="Filter by host, key type or fingerprint"
                          aria-label="Filter known hosts"
                          className={`${inputClass} pl-8`}
                        />
                      </div>
                    )}
                    <div className="divide-y divide-nex-border overflow-hidden rounded-lg border border-nex-border bg-nex-bg">
                      {filteredHosts.map((kh) => (
                        <KnownHostRow key={kh.id} host={kh} onDelete={onDeleteKnownHost} />
                      ))}
                      {filteredHosts.length === 0 && (
                        <p className="px-4 py-4 text-center text-xs text-nex-muted">No hosts match “{hostQuery}”.</p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </Section>
          )}

          {/* Save bar: only while there are unsaved changes. */}
          {dirty && (
            <div className="nex-modal sticky bottom-4 z-10">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-nex-border bg-nex-card/95 px-4 py-3 shadow-2xl backdrop-blur">
                <p className="text-xs text-nex-text">
                  {invalid.length > 0 ? (
                    <span className="text-nex-error">
                      Fix the highlighted values in {invalidSections.map((x) => x.label).join(" and ")} to save.
                    </span>
                  ) : (
                    "You have unsaved changes."
                  )}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setForm(settings)} className={secondaryButton}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || invalid.length > 0}
                    className={primaryButton}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  description,
  aside,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="animate-fade-in overflow-hidden rounded-xl border border-nex-border bg-nex-card">
      <header className="flex items-start justify-between gap-4 border-b border-nex-border px-5 py-4">
        <div className="flex gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-nex-primary/15">
            <Icon className="h-4 w-4 text-nex-primary" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-nex-text">{title}</h2>
            {description && <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-nex-muted">{description}</p>}
          </div>
        </div>
        {aside && <div className="shrink-0 whitespace-nowrap">{aside}</div>}
      </header>
      <div className="divide-y divide-nex-border/60">{children}</div>
    </section>
  );
}

function Row({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
      <div className="min-w-0">
        <div className="text-xs font-medium text-nex-text">{title}</div>
        {description && <p className="mt-0.5 text-[11px] leading-relaxed text-nex-muted">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nex-primary/40 ${
        checked ? "bg-nex-primary" : "bg-nex-border"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function SmartRow({ id, title, description }: (typeof SMART_FEATURES)[number]) {
  const { checked, onChange } = useSmartRow(id);
  return (
    <Row title={title} description={description}>
      <Switch checked={checked} onChange={onChange} label={title} />
    </Row>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon: LucideIcon }[];
}) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg border border-nex-border bg-nex-bg p-0.5">
      {options.map(({ value: v, label, icon: Icon }) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => !active && onChange(v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              active ? "bg-nex-primary text-white shadow" : "text-nex-muted hover:text-nex-text"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

interface NumberProps {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label: string;
}

function NumberField({ value, onChange, min, max, step = 1, unit, label }: NumberProps) {
  const bad = !(Number.isInteger(value) && value >= min && value <= max);
  return (
    <div className="flex flex-col items-end gap-1">
      <div
        className={`flex w-36 items-center rounded-lg border bg-nex-bg transition focus-within:ring-2 ${
          bad ? "border-nex-error focus-within:ring-nex-error/25" : "border-nex-border focus-within:border-nex-primary focus-within:ring-nex-primary/25"
        }`}
      >
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          value={Number.isNaN(value) ? "" : value}
          onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          aria-label={label}
          aria-invalid={bad}
          className="w-full min-w-0 bg-transparent px-3 py-2 text-right font-mono text-xs text-nex-text outline-none"
        />
        {unit && <span className="pr-3 text-[11px] text-nex-muted">{unit}</span>}
      </div>
      {bad && (
        <span className="text-[11px] text-nex-error">
          {min}–{max.toLocaleString()}
        </span>
      )}
    </div>
  );
}

function Stepper({ value, onChange, min, max, unit, label }: NumberProps) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const current = Number.isFinite(value) ? value : min;
  const btn =
    "flex h-8 w-8 items-center justify-center text-nex-muted transition hover:text-nex-text disabled:opacity-40";
  return (
    <div className="inline-flex items-center rounded-lg border border-nex-border bg-nex-bg">
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={current <= min} onClick={() => onChange(clamp(current - 1))}>
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="w-14 text-center font-mono text-xs text-nex-text" aria-live="polite">
        {current} {unit}
      </span>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={current >= max} onClick={() => onChange(clamp(current + 1))}>
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function TerminalPreview({ fontFamily, fontSize }: { fontFamily: string; fontSize: number }) {
  return (
    <div
      className="overflow-hidden rounded-lg border border-nex-border bg-nex-bg px-4 py-3 leading-snug text-nex-text"
      style={{ fontFamily, fontSize }}
      aria-label="Terminal font preview"
    >
      <div>
        <span className="text-nex-success">deploy@web-01</span>:<span className="text-nex-primary">~</span>$ uptime
      </div>
      <div className="text-nex-muted"> 14:02:11 up 42 days,  3:17,  1 user,  load average: 0.08, 0.12, 0.10</div>
      <div>
        <span className="text-nex-success">deploy@web-01</span>:<span className="text-nex-primary">~</span>$ <span className="animate-pulse">▍</span>
      </div>
    </div>
  );
}

function KnownHostRow({ host, onDelete }: { host: KnownHostRecord; onDelete: (id: string) => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await copyText(host.fingerprint);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { kind: "error" });
    }
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: "Forget this server?",
      message: `Hatch will ask you to confirm ${host.host}:${host.port}'s identity again on the next connection.`,
      confirmLabel: "Forget",
      danger: true,
    });
    if (!ok) return;
    try {
      await onDelete(host.id);
      toast("Server forgotten", { kind: "info", detail: `${host.host}:${host.port}` });
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), { kind: "error" });
    }
  };
  return (
    <div className="group flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-mono font-semibold text-nex-text">
            {host.host}
            <span className="text-nex-muted">:{host.port}</span>
          </span>
          <span className="rounded bg-nex-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-nex-accent">{host.keyType}</span>
        </div>
        <div className="truncate font-mono text-[11px] text-nex-muted" title={host.fingerprint}>
          {host.fingerprint}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition group-hover:opacity-100 group-focus-within:opacity-100">
        <button
          type="button"
          onClick={() => void copy()}
          title={copied ? "Copied" : "Copy fingerprint"}
          aria-label="Copy fingerprint"
          className="rounded p-1.5 text-nex-muted hover:bg-nex-primary/15 hover:text-nex-text"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-nex-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          title="Forget server"
          aria-label={`Forget ${host.host}`}
          className="rounded p-1.5 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
