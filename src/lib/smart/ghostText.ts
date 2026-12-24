import type { IDecoration, IMarker, Terminal } from "@xterm/xterm";
import type { ShellTracker } from "./shellTracker";

/** Shows the rest of a suggested command in grey after the cursor. */
export class GhostText {
  private decoration: IDecoration | null = null;
  private marker: IMarker | null = null;
  private rest = "";

  constructor(
    private readonly term: Terminal,
    private readonly tracker: ShellTracker,
    private readonly suggest: (typed: string) => string | null
  ) {}

  /** Text that accepting the suggestion would type; empty when none is shown. */
  get pending(): string {
    return this.rest;
  }

  update(): void {
    const typed = this.tracker.lineAtCursorEnd();
    const full = typed ? this.suggest(typed) : null;
    const rest = full && typed ? full.slice(typed.length) : "";
    this.hide();
    const buf = this.term.buffer.active;
    const room = this.term.cols - buf.cursorX;
    if (!rest || room < 2) return;
    this.marker = this.term.registerMarker(0) ?? null;
    if (!this.marker) return;
    const shown = rest.length > room ? `${rest.slice(0, room - 1)}…` : rest;
    this.decoration =
      this.term.registerDecoration({ marker: this.marker, x: buf.cursorX, width: shown.length, layer: "top" }) ?? null;
    this.rest = rest;
    this.decoration?.onRender((el) => {
      if (el.textContent === shown) return;
      el.textContent = shown;
      el.classList.add("terminal-ghost");
      el.style.fontFamily = this.term.options.fontFamily ?? "monospace";
      el.style.fontSize = `${this.term.options.fontSize ?? 14}px`;
    });
  }

  hide(): void {
    this.decoration?.dispose();
    this.marker?.dispose();
    this.decoration = null;
    this.marker = null;
    this.rest = "";
  }
}
