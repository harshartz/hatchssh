import type { ILink, ILinkProvider, Terminal } from "@xterm/xterm";

export type OutputKind = "ip" | "path" | "error";
export interface OutputMatch {
  kind: OutputKind;
  text: string;
  /** Offset in the line. */
  index: number;
}

const OCTET = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
// The first group is what may come before a match; it is not part of it.
const PATTERNS: [OutputKind, RegExp][] = [
  ["ip", new RegExp(`(^|[^\\w.])((?:${OCTET}\\.){3}${OCTET})(?![\\w.]*\\w)`, "g")],
  ["path", /(^|[\s"'`(=[<,;|:])((?:~\/|\/[\w.@+-]*[\w@+-])(?:\/?[\w.@+-]*[\w@+-])*\/?)/g],
  ["error", /(^|[^\w/.-])(permission denied|command not found|no such file or directory|connection refused|segmentation fault|out of memory|no space left on device|(?:fatal |syntax )?error|fatal|exception|panic)(?![\w/.-])/gi],
];

/** Things worth clicking in a line of output, without overlaps. */
export function findOutput(line: string): OutputMatch[] {
  const found: OutputMatch[] = [];
  for (const [kind, re] of PATTERNS) {
    for (const m of line.matchAll(re)) {
      const index = m.index + m[1].length;
      const text = m[2];
      if (kind === "path" && (text.length < 4 || line.slice(Math.max(0, index - 1), index + 2) === "://")) continue;
      if (found.some((f) => index < f.index + f.text.length && f.index < index + text.length)) continue;
      found.push({ kind, text, index });
    }
  }
  return found;
}

/** An error line made fit for a web search: without times, addresses and long numbers. */
export function searchTerms(line: string): string {
  return line
    .replace(/\S+@\S+/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b\d{4}-\d\d-\d\d\S*|\b\d\d:\d\d:\d\d\S*/g, " ")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\b[0-9a-f]{8,}\b|\b\d{5,}\b/gi, " ")
    .replace(/(^|[\s"'`(=:])(?:~|\/)[\w.@+-]*\/[\w.@+/-]*/g, "$1")
    .replace(/[[\]"'`<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

/** Makes addresses, paths and errors clickable, including ones that wrap onto the next row. */
export function outputLinkProvider(
  term: Terminal,
  onClick: (event: MouseEvent, match: OutputMatch, line: string) => void
): ILinkProvider {
  return {
    provideLinks(row, callback) {
      const buf = term.buffer.active;
      let first = row - 1;
      while (first > 0 && buf.getLine(first)?.isWrapped) first--;
      let text = "";
      // Screen position of each character: wide ones take two cells.
      const at: { x: number; y: number }[] = [];
      for (let y = first; y === first || buf.getLine(y)?.isWrapped; y++) {
        const line = buf.getLine(y);
        if (!line) break;
        for (let x = 0; x < line.length; x++) {
          const cell = line.getCell(x);
          if (!cell || cell.getWidth() === 0) continue;
          const chars = cell.getChars() || " ";
          for (let i = 0; i < chars.length; i++) at.push({ x: x + 1, y: y + 1 });
          text += chars;
        }
      }
      const links: ILink[] = findOutput(text)
        .map((m) => ({
          text: m.text,
          range: { start: at[m.index], end: at[m.index + m.text.length - 1] },
          activate: (event: MouseEvent) => onClick(event, m, text.trim()),
        }))
        .filter((l) => l.range.start.y <= row && l.range.end.y >= row);
      callback(links.length ? links : undefined);
    },
  };
}
