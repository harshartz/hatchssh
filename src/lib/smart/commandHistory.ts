/**
 * Commands run on each server, kept on this computer to suggest them again.
 * Input that is never echoed (password prompts) doesn't reach this file, and
 * commands that look like they contain a secret are not stored.
 */
const PREFIX = "nexssh.commands.";
const MAX_PER_SERVER = 500;
const MAX_LENGTH = 400;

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

const cache = new Map<string, string[]>();

function load(server: string): string[] {
  const cached = cache.get(server);
  if (cached) return cached;
  let list: string[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PREFIX + server) ?? "[]");
    if (Array.isArray(parsed)) list = parsed.filter((c): c is string => typeof c === "string");
  } catch {
    // Missing or unreadable: start again.
  }
  cache.set(server, list);
  return list;
}

/** Remember a command. Like bash's `ignorespace`, a leading space keeps it out. */
export function recordCommand(server: string, raw: string): void {
  const command = raw.trim();
  if (raw.startsWith(" ") || command.length < 3 || command.length > MAX_LENGTH) return;
  if (command.endsWith("\\") || /[\n\r]/.test(command) || looksSecret(command)) return;
  const next = [...load(server).filter((c) => c !== command), command].slice(-MAX_PER_SERVER);
  cache.set(server, next);
  try {
    localStorage.setItem(PREFIX + server, JSON.stringify(next));
  } catch {
    // Storage full or unavailable: suggestions last until the app restarts.
  }
}

/** The most recent command on `server` that starts with `typed`, or null. */
export function suggestCommand(server: string, typed: string): string | null {
  if (typed.trim().length < 2) return null;
  const list = load(server);
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].length > typed.length && list[i].startsWith(typed)) return list[i];
  }
  return null;
}

/** Forget the commands of every server. */
export function clearCommandHistory(): void {
  cache.clear();
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was stored.
  }
}
