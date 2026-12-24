import { api, isTauriRuntime } from "@/lib/tauri";

/**
 * Commands run on each server, kept on this computer to suggest them again.
 * Input that is never echoed (password prompts) doesn't reach this file, and
 * commands that look like they contain a secret are not stored. The backend
 * encrypts the file with a key from the system keyring or the vault. When
 * neither is available, commands are remembered only until the app closes.
 */
const MAX_PER_SERVER = 500;
const MAX_LENGTH = 400;
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const SAVE_DELAY_MS = 500;
/** Where earlier versions kept them, unencrypted. */
const LEGACY_PREFIX = "nexssh.commands.";

const SECRET = [
  /\b\w*(?:passw(?:or)?d|passphrase|secret|token|api_?-?key|access_?-?key|private_?-?key|credential)\w*["']?\s*[=:\s]/i,
  /\bauthorization\b|\bbearer\s/i,
  // user:password@host in a URL, and `-u user:password`.
  /:\/\/[^/\s:@]+:[^@\s]+@/,
  /(?:^|\s)(?:-u|--user)[\s=]+\S+:\S+/,
  // mysql -pSecret, sshpass -p secret.
  /\b(?:mysql\w*|mariadb\w*|sshpass)\b.*\s-p\s*\S/,
  /\bAKIA[0-9A-Z]{12,}|\bgh[pousr]_\w{20,}|\bsk-[\w-]{16,}|\beyJ[\w-]{10,}\./,
];

export function looksSecret(command: string): boolean {
  return SECRET.some((re) => re.test(command));
}

/** A command and when it was last used, oldest first in each list. */
type Entry = [command: string, usedAt: number];
export type CommandHistory = Record<string, Entry[]>;

const servers = new Map<string, Entry[]>();
/** The stored commands have been read, so writing can't lose any. */
let stored = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const fresh = ([, usedAt]: Entry) => Date.now() - usedAt < KEEP_MS;

export function commandHistorySnapshot(): CommandHistory {
  const out: CommandHistory = {};
  for (const [server, list] of servers) {
    const kept = list.filter(fresh);
    if (kept.length > 0) out[server] = kept;
  }
  return out;
}

/** Whether commands are being saved, rather than only remembered until the app closes. */
export function isCommandHistorySaved(): boolean {
  return stored;
}

function scheduleSave() {
  if (!stored) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void api.saveLearnedCommands(JSON.stringify(commandHistorySnapshot())).catch(() => undefined);
  }, SAVE_DELAY_MS);
}

function merge(data: unknown) {
  if (typeof data !== "object" || data === null) return;
  for (const [server, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    const latest = new Map<string, number>(servers.get(server));
    for (const entry of list as unknown[]) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || typeof entry[1] !== "number") continue;
      latest.set(entry[0], Math.max(entry[1], latest.get(entry[0]) ?? 0));
    }
    const sorted = [...latest].filter(fresh).sort((a, b) => a[1] - b[1]);
    servers.set(server, sorted.slice(-MAX_PER_SERVER));
  }
}

/** Add commands from a backup to the ones already known. */
export function mergeCommandHistory(data: unknown): void {
  merge(data);
  scheduleSave();
}

function legacyKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(LEGACY_PREFIX));
  } catch {
    return [];
  }
}

/** Read the stored commands. Call again after unlocking the vault, which may hold the key. */
export async function loadCommandHistory(): Promise<void> {
  if (stored || !isTauriRuntime()) return;
  const legacy = legacyKeys();
  for (const key of legacy) {
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? "[]") as string[];
      const now = Date.now();
      merge({ [key.slice(LEGACY_PREFIX.length)]: list.map((c, i) => [c, now - list.length + i]) });
    } catch {
      // Unreadable: nothing to keep.
    }
  }
  try {
    const raw = await api.loadLearnedCommands();
    if (raw !== null) merge(JSON.parse(raw));
    // The first save also shows whether there is a place for the key.
    await api.saveLearnedCommands(JSON.stringify(commandHistorySnapshot()));
    stored = true;
    for (const key of legacy) localStorage.removeItem(key);
  } catch {
    // No key right now. Keep what is stored, and remember new commands in memory.
  }
}

/** Remember a command. Like bash's `ignorespace`, a leading space keeps it out. */
export function recordCommand(server: string, raw: string): void {
  const command = raw.trim();
  if (raw.startsWith(" ") || command.length < 3 || command.length > MAX_LENGTH) return;
  if (command.endsWith("\\") || /[\n\r]/.test(command) || looksSecret(command)) return;
  const others = (servers.get(server) ?? []).filter(([c]) => c !== command);
  servers.set(server, [...others, [command, Date.now()] as Entry].slice(-MAX_PER_SERVER));
  scheduleSave();
}

/** The most recent command on `server` that starts with `typed`, or null. */
export function suggestCommand(server: string, typed: string): string | null {
  if (typed.trim().length < 2) return null;
  const list = servers.get(server) ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const [command] = list[i];
    if (command.length > typed.length && command.startsWith(typed)) return command;
  }
  return null;
}

/** Forget the commands of every server. */
export async function clearCommandHistory(): Promise<void> {
  clearTimeout(saveTimer);
  servers.clear();
  for (const key of legacyKeys()) localStorage.removeItem(key);
  if (!isTauriRuntime()) return;
  await api.clearLearnedCommands();
  // Also a fresh start if the old file could no longer be read.
  stored = false;
  await loadCommandHistory();
}
