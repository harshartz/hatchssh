import type { TerminalTab } from "@/types/nexssh";

/**
 * True for data xterm emits on its own rather than from the keyboard or a paste:
 * replies to terminal queries (device attributes, cursor position, status),
 * focus in/out reports, OSC replies and mouse reports. These belong to the one
 * terminal that produced them and must never be broadcast to other sessions.
 */
export function isTerminalReport(data: string): boolean {
  return (
    // CSI replies: DA1/DA2 (…c), DSR/CPR (…n / …R), DECRQM (…$y), window reports (…t).
    /^\x1b\[[?>=]?[\d;]*(?:\$y|[cnRt])$/.test(data) ||
    // Focus in / out.
    data === "\x1b[I" ||
    data === "\x1b[O" ||
    // SGR mouse (ESC [ < b ; x ; y M/m) and X10 mouse (ESC [ M + 3 bytes).
    /^\x1b\[<\d+;\d+;\d+[Mm]$/.test(data) ||
    /^\x1b\[M[\s\S]{3}$/.test(data) ||
    // OSC / DCS replies (colour queries, XTGETTCAP …).
    /^\x1b[\]P][\s\S]*(?:\x07|\x1b\\)$/.test(data)
  );
}

/**
 * Sessions that should also receive input typed in `source`: every other
 * connected session shown in a pane, minus the ones opted out.
 */
export function broadcastTargets(
  panes: (string | null)[],
  tabs: TerminalTab[],
  source: string,
  excluded: ReadonlySet<string>
): string[] {
  const connected = new Set(tabs.filter((t) => t.status === "connected").map((t) => t.sessionId));
  return panes.filter(
    (id): id is string => id !== null && id !== source && connected.has(id) && !excluded.has(id)
  );
}
