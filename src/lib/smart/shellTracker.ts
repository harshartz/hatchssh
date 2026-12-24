import type { IDisposable, IMarker, Terminal } from "@xterm/xterm";
import { isTerminalReport } from "@/lib/broadcast";

/**
 * Works out what is happening at the shell prompt by reading the terminal's own screen, with
 * nothing installed on the server: the command being typed (including history recall and tab
 * completion), when it starts and ends, and the current folder.
 *
 * Text that isn't echoed, such as a password, never appears on the screen and so is never seen
 * as a command. Shells that report themselves (OSC 7 and OSC 133) also give exit codes.
 */

export interface FinishedCommand {
  command: string;
  durationMs: number;
  /** Only known when the shell reports it. */
  exitCode: number | null;
}

interface Events {
  onCommand?: (command: string) => void;
  onFinished?: (result: FinishedCommand) => void;
}

/** Commands that open another shell or a console instead of finishing. */
const OPENS_PROMPT =
  /^(?:sudo\s+(?:-\S+\s+)*)?(?:su|sudo|doas|ssh|mosh|(?:ba|z|fi|da|k)?sh|(?:docker|podman|kubectl)\b.*\s(?:exec|run)|(?:docker|podman|kubectl)\s+(?:exec|run)|mysql|mariadb|psql|sqlite3|redis-cli|mongosh|python3?|node|irb)\b/;
const QUIET_MS = 250;
const RESTORE_WINDOW_MS = 20_000;

export function isPrompt(text: string): boolean {
  return text.length <= 200 && /[$#%>❯➜»λ]\s*$/.test(text) && text.trim() !== "";
}

/** A shell prompt, not the prompt of a database client or a language console. */
export function isShellPrompt(text: string): boolean {
  return isPrompt(text) && !/^\s*(?:(?:mysql|mariadb|sqlite|ftp|sftp|redis|mongo\w*|test|irb)\b.*>|>>>|>|.*=[#>]|.*\[\(none\)\]>)\s*$/i.test(text);
}

/** Whether `now` is the prompt that was there before, allowing for a changed folder or clock. */
export function samePrompt(before: string, now: string): boolean {
  if (!isPrompt(now)) return false;
  const [a, b] = [before.trimEnd(), now.trimEnd()];
  if (a === b) return true;
  if (a.at(-1) !== b.at(-1)) return false;
  let common = 0;
  while (common < a.length && a[common] === b[common]) common++;
  return common >= Math.min(3, a.length);
}

/** `user@host` and folder from a window title or prompt like `me@web: ~/app`. */
export function parseLocation(text: string): { who: string; path: string } | null {
  const m = /([^\s@[(]+@[^\s:]+):\s*([~/][^\x00-\x1f]*?)\s*[$#%>]?\s*$/.exec(text);
  return m ? { who: m[1], path: m[2] } : null;
}

/** A `cd` back to `path`; null when there is nowhere to go. The leading space keeps it out of history. */
export function cdCommand(path: string | null): string | null {
  if (!path || path === "~" || /[\x00-\x1f\x7f]/.test(path)) return null;
  const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  if (path.startsWith("~/")) return ` cd ~/${quote(path.slice(2))}\r`;
  return path.startsWith("/") ? ` cd ${quote(path)}\r` : null;
}

export class ShellTracker {
  private anchor: { marker: IMarker; col: number; prompt: string } | null = null;
  /** Raw keystrokes of this line: a fallback for input the server hasn't echoed yet. */
  private typed = "";
  private running: { command: string; prompt: string; startedAt: number; lastOutputAt: number; fullScreen: boolean } | null = null;
  private quietTimer: ReturnType<typeof setTimeout> | undefined;
  /** Folder to go back to after reconnecting. Without `send` it is only being remembered. */
  private restore: { path: string; until: number; send?: (data: string) => void } | null = null;
  private home: string | null = null;
  private folder: string | null = null;
  private readonly subs: IDisposable[];

  constructor(
    private readonly term: Terminal,
    private readonly events: Events = {}
  ) {
    this.subs = [
      term.onWriteParsed(() => this.onOutput()),
      term.onTitleChange((title) => this.noteLocation(title)),
      term.parser.registerOscHandler(7, (data) => {
        const m = /^file:\/\/[^/]*(\/.*)$/.exec(data);
        if (m) {
          try {
            this.folder = decodeURIComponent(m[1]);
          } catch {
            this.folder = m[1];
          }
        }
        return true;
      }),
      term.parser.registerOscHandler(133, (data) => {
        const m = /^D(?:;(-?\d+))?/.exec(data);
        if (m) this.finish(m[1] === undefined ? null : Number(m[1]));
        return true;
      }),
    ];
  }

  dispose(): void {
    clearTimeout(this.quietTimer);
    this.anchor?.marker.dispose();
    for (const s of this.subs) s.dispose();
  }

  /** Last known folder of the shell. */
  get cwd(): string | null {
    return this.folder;
  }

  get inFullScreenApp(): boolean {
    return this.term.buffer.active.type === "alternate";
  }

  /** Start over for a new connection, holding on to the current folder for `returnToFolder`. */
  newSession(): void {
    this.endLine();
    this.running = null;
    this.home = null;
    const path = this.restore?.path ?? this.folder;
    this.restore = path && cdCommand(path) ? { path, until: Infinity } : null;
  }

  /** The new connection is up: `send` gets a `cd` to the old folder once there is a prompt. */
  returnToFolder(send: (data: string) => void): void {
    if (!this.restore) return;
    this.restore = { path: this.restore.path, until: Date.now() + RESTORE_WINDOW_MS, send };
    // The prompt may be there already.
    this.checkWhenQuiet();
  }

  /** Call with everything the user types, just before it is sent. */
  noteInput(data: string): void {
    if (isTerminalReport(data)) return;
    this.restore = null;
    if (this.inFullScreenApp) {
      this.endLine();
      return;
    }
    const pasted = stripPasteMarkers(data);
    const text = pasted === data ? data : pasted.replace(/\r\n?/g, "\n");
    if (text === "\x03" || text === "\x04") {
      this.endLine();
      return;
    }
    if (!this.anchor && this.typed === "" && !this.running) this.setAnchor();
    if (/[\r\n]/.test(text) && text === data) {
      this.submit();
      return;
    }
    if (text === "\x7f") this.typed = this.typed.slice(0, -1);
    else if (text === "\x15") this.typed = "";
    else if (text === "\x17") this.typed = this.typed.replace(/\S+\s*$/, "");
    else if (!/[\x00-\x08\x0b-\x1f]/.test(text)) this.typed += text;
  }

  /** Everything that pressing Enter (or pasting `data`) might run, for the command guard. */
  aboutToRun(data: string): string {
    const pasted = stripPasteMarkers(data).replace(/[\r\n]+$/, "");
    const line = this.line();
    const parts = [`${this.typed}${pasted}`];
    if (line !== null) parts.unshift(`${line}${pasted}`);
    else {
      // Ctrl+R: (reverse-i-search)`rm': rm -rf old
      const row = this.readFrom(this.logicalStart(), 0).trimEnd();
      const search = /i-search\)[`'].*?':\s*(.*)$/.exec(row);
      // Otherwise (inside `mysql` or another shell, say): whatever follows the prompt.
      parts.unshift(search ? search[1] : row.replace(/^.*?[$#%>❯➜»λ]\s+/, ""));
    }
    return parts.join("\n");
  }

  /** Text typed at the current prompt, as shown on screen; null when that isn't clear. */
  line(): string | null {
    const a = this.anchor;
    if (!a || a.marker.isDisposed || a.marker.line < 0) return null;
    // The prompt must still be in front of it (not redrawn by Ctrl+L, Ctrl+R or a resize).
    if (this.rowText(a.marker.line, 0, a.col) !== a.prompt) return null;
    return this.readFrom(a.marker.line, a.col).trimEnd();
  }

  /** The typed text when the cursor sits at its end at a shell prompt, for inline suggestions. */
  lineAtCursorEnd(): string | null {
    this.findAnchor();
    const a = this.anchor;
    if (!a || this.running || this.inFullScreenApp || !isShellPrompt(a.prompt)) return null;
    const line = this.line();
    if (line === null) return null;
    const buf = this.term.buffer.active;
    const y = buf.baseY + buf.cursorY;
    if (this.rowText(y, buf.cursorX).trim() !== "" || buf.getLine(y + 1)?.isWrapped) return null;
    // Trailing spaces were trimmed; the cursor shows how many there really are.
    const length = (y - a.marker.line) * this.term.cols + buf.cursorX - a.col;
    return length >= line.length ? line.padEnd(length) : null;
  }

  private setAnchor(): void {
    const buf = this.term.buffer.active;
    const marker = this.term.registerMarker(0);
    if (!marker) return;
    this.anchor = { marker, col: buf.cursorX, prompt: this.rowText(buf.baseY + buf.cursorY, 0, buf.cursorX) };
  }

  private endLine(): void {
    this.anchor?.marker.dispose();
    this.anchor = null;
    this.typed = "";
  }

  /**
   * Typing can start before the prompt has arrived (straight after Ctrl+C on a slow link). Once
   * the screen shows a prompt followed by exactly what was typed, that is where the line begins.
   */
  private findAnchor(): void {
    if (this.typed === "" || this.running || (this.anchor && isPrompt(this.anchor.prompt))) return;
    const buf = this.term.buffer.active;
    const start = this.logicalStart();
    const cursor = buf.baseY + buf.cursorY;
    let row = "";
    for (let y = start; y <= cursor; y++) row += this.rowText(y, 0, y === cursor ? buf.cursorX : undefined);
    const prompt = row.slice(0, -this.typed.length);
    if (!row.endsWith(this.typed) || !isPrompt(prompt) || prompt.length >= this.term.cols) return;
    const marker = this.term.registerMarker(start - cursor);
    if (!marker) return;
    this.anchor?.marker.dispose();
    this.anchor = { marker, col: prompt.length, prompt };
  }

  private submit(): void {
    this.findAnchor();
    const prompt = this.anchor?.prompt ?? "";
    // zsh can show extra information at the right edge, far from the command.
    const command = this.line()?.replace(/\s{8,}\S.*$/, "") ?? "";
    this.endLine();
    if (!command.trim() || !isPrompt(prompt)) return;
    const now = Date.now();
    this.running = { command: command.trim(), prompt, startedAt: now, lastOutputAt: now, fullScreen: false };
    if (isShellPrompt(prompt)) this.events.onCommand?.(command);
  }

  private onOutput(): void {
    if (this.running) {
      this.running.lastOutputAt = Date.now();
      if (this.inFullScreenApp) this.running.fullScreen = true;
    }
    this.checkWhenQuiet();
  }

  private checkWhenQuiet(): void {
    clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => this.onQuiet(), QUIET_MS);
  }

  /** Output has paused: is the prompt back? */
  private onQuiet(): void {
    if (this.inFullScreenApp) return;
    const buf = this.term.buffer.active;
    const prompt = this.rowText(buf.baseY + buf.cursorY, 0, buf.cursorX);
    if (this.running && samePrompt(this.running.prompt, prompt)) this.finish(null);
    // A program with its own prompt has started: what is typed next are new commands.
    if (this.running && OPENS_PROMPT.test(this.running.command) && isPrompt(prompt)) this.running = null;
    if (this.running || !isShellPrompt(prompt)) return;
    if (!this.anchor) this.noteLocation(prompt);
    const restore = this.restore;
    if (restore?.send) {
      this.restore = null;
      const cd = cdCommand(restore.path);
      if (cd && Date.now() < restore.until) {
        this.folder = restore.path;
        restore.send(cd);
      }
    }
  }

  private finish(exitCode: number | null): void {
    const r = this.running;
    if (!r) return;
    this.running = null;
    // Editors, pagers and monitors end because the user closed them: not news.
    if (r.fullScreen) return;
    const end = exitCode === null ? r.lastOutputAt : Date.now();
    this.events.onFinished?.({ command: r.command, durationMs: end - r.startedAt, exitCode });
  }

  private noteLocation(text: string): void {
    const at = parseLocation(text);
    if (!at || this.restore) return;
    // Ignore other machines reached with `ssh` from inside this session.
    const host = at.who.split("@")[1];
    this.home ??= host;
    if (host === this.home) this.folder = at.path;
  }

  private rowText(y: number, from = 0, to?: number): string {
    return this.term.buffer.active.getLine(y)?.translateToString(false, from, to) ?? "";
  }

  /** First row of the (possibly wrapped) line the cursor is on. */
  private logicalStart(): number {
    const buf = this.term.buffer.active;
    let y = buf.baseY + buf.cursorY;
    while (y > 0 && buf.getLine(y)?.isWrapped) y--;
    return y;
  }

  /** Text from a position to the end of the input: wrapped rows are joined, others kept as lines. */
  private readFrom(row: number, col: number): string {
    const buf = this.term.buffer.active;
    const last = buf.baseY + buf.cursorY;
    let text = this.rowText(row, col);
    for (let y = row + 1; y < buf.length; y++) {
      const wrapped = buf.getLine(y)?.isWrapped ?? false;
      if (!wrapped && y > last) break;
      text = wrapped ? text + this.rowText(y) : `${text.trimEnd()}\n${this.rowText(y)}`;
    }
    return text;
  }
}

function stripPasteMarkers(data: string): string {
  return data.replace(/\x1b\[20[01]~/g, "");
}

/**
 * Makes bash or zsh report each command's result and the folder, for this session only.
 * Typed at the prompt when the user asks for it; the leading space keeps it out of history.
 */
export const REPORT_RESULTS_COMMAND =
  ` _hatch(){ printf '\\033]133;D;%s\\007\\033]7;file://%s%s\\007' "$?" "$HOSTNAME" "$PWD"; }; ` +
  `if [ -n "$ZSH_VERSION" ]; then precmd_functions=(_hatch $precmd_functions); ` +
  `else PROMPT_COMMAND="_hatch\${PROMPT_COMMAND:+;$PROMPT_COMMAND}"; fi; clear`;
