import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { listen } from "@tauri-apps/api/event";
import { flashCopied, followTheme, mixHex } from "@/lib/motion";
import type { ITheme } from "@xterm/xterm";
import { AnimatePresence, motion } from "motion/react";
import { Activity, ChevronDown, ChevronUp, Copy, FileText, FolderOpen, Globe, Radio, Search, Trash2, X, Zap } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { api, isTauriRuntime } from "@/lib/tauri";
import { copyText, pasteText } from "@/lib/clipboard";
import { PANE_GRID, type PaneState } from "@/lib/paneLayout";
import { broadcastTargets, isTerminalReport } from "@/lib/broadcast";
import { confirmDialog } from "@/components/common/ConfirmDialog";
import { ContextMenu, type ContextMenuEntry } from "@/components/common/ContextMenu";
import { assessCommand } from "@/lib/smart/commandGuard";
import { recordCommand, suggestCommand } from "@/lib/smart/commandHistory";
import { GhostText } from "@/lib/smart/ghostText";
import { outputLinkProvider, searchTerms, type OutputMatch } from "@/lib/smart/links";
import { isSmartOn } from "@/lib/smart/prefs";
import { ShellTracker, type FinishedCommand } from "@/lib/smart/shellTracker";
import { registerTerminal } from "@/lib/smart/terminals";
import { open as openUrl } from "@tauri-apps/plugin-shell";
import type { SessionDragState } from "./SessionDrag";
import {
  tabKey,
  type ConnectionProfile,
  type SessionStatus,
  type SessionStatusEvent,
  type TerminalTab,
} from "@/types/nexssh";

export type TerminalTheme = "dark" | "light";

// Backgrounds match --nex-bg in index.css.
type TerminalColors = Record<Exclude<keyof ITheme, "extendedAnsi" | `scrollbar${string}` | `overview${string}` | "selectionForeground" | "selectionInactiveBackground">, string>;

const XTERM_THEMES: Record<TerminalTheme, TerminalColors> = {
  dark: {
    background: "#111521",
    foreground: "#CDD4E1",
    cursor: "#3FA9D1",
    cursorAccent: "#111521",
    selectionBackground: "#5E6ACE55",
    black: "#3A4358",
    red: "#DB7477",
    green: "#7DBA8C",
    yellow: "#D3AE6B",
    blue: "#7F9BE0",
    magenta: "#B38FD6",
    cyan: "#6DB5C8",
    white: "#C3CBDA",
    brightBlack: "#77839A",
    brightRed: "#E58E90",
    brightGreen: "#97CCA4",
    brightYellow: "#E0C18A",
    brightBlue: "#9BB2EA",
    brightMagenta: "#C6A8E2",
    brightCyan: "#8AC8D8",
    brightWhite: "#E1E6EF",
  },
  light: {
    background: "#F6F7F9",
    foreground: "#273043",
    cursor: "#505CC4",
    cursorAccent: "#F6F7F9",
    selectionBackground: "#505CC433",
    black: "#273043",
    red: "#B93A3A",
    green: "#23754A",
    yellow: "#91580F",
    blue: "#3A5FC0",
    magenta: "#7D4BB5",
    cyan: "#176F88",
    white: "#5C697E",
    brightBlack: "#4A566B",
    brightRed: "#C24848",
    brightGreen: "#2B7D50",
    brightYellow: "#965F18",
    brightBlue: "#4668C4",
    brightMagenta: "#8757BC",
    brightCyan: "#1D758E",
    brightWhite: "#364157",
  },
};

function mixTheme(from: TerminalColors, to: TerminalColors, progress: number): TerminalColors {
  const mixed = { ...to };
  for (const key of Object.keys(to) as (keyof TerminalColors)[]) mixed[key] = mixHex(from[key], to[key], progress);
  return mixed;
}

// Search highlight colours (decorations require opaque #RRGGBB values).
const SEARCH_OPTIONS: Record<TerminalTheme, ISearchOptions> = {
  dark: {
    decorations: {
      matchBackground: "#2E3A6E",
      matchOverviewRuler: "#5E6ACE",
      activeMatchBackground: "#B45309",
      activeMatchBorder: "#F59E0B",
      activeMatchColorOverviewRuler: "#F59E0B",
    },
  },
  light: {
    decorations: {
      matchBackground: "#FEF3C7",
      matchOverviewRuler: "#F59E0B",
      activeMatchBackground: "#FCD34D",
      activeMatchBorder: "#D97706",
      activeMatchColorOverviewRuler: "#D97706",
    },
  },
};

interface TerminalWorkspaceProps {
  tabs: TerminalTab[];
  paneState: PaneState;
  connections: ConnectionProfile[];
  theme: TerminalTheme;
  /** False while home or a tool view covers the terminals. */
  visible: boolean;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  /** Select-to-copy and right-click-to-paste. */
  copyOnSelect: boolean;
  /** Keep plain Ctrl+F out of the shell (full screen uses it for session search). */
  captureCtrlF: boolean;
  onFocusPane: (slot: number) => void;
  onSelectTab: (sessionId: string) => void;
  onShowInPane: (sessionId: string, slot: number) => void;
  onConnectInPane: (profile: ConnectionProfile, slot: number) => void;
  onQuickConnectInPane: (slot: number) => void;
  onDuplicateTab: (sessionId: string) => void;
  onCloseTab: (sessionId: string) => void;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
  /** The server stopped answering (false) or answers again (true). */
  onTabLinkChange?: (sessionId: string, responding: boolean) => void;
  /** Reconnect a failed or disconnected session in place. */
  onReconnectTab: (sessionId: string) => void;
  /** Stop trying to reconnect. */
  onStopRetry: (sessionId: string) => void;
  onCommandFinished: (sessionId: string, result: FinishedCommand) => void;
  /** Servers where the command guard is stricter. */
  isProductionTab: (tab: TerminalTab) => boolean;
  /** What each session's server runs, e.g. "Ubuntu 24.04 · Docker". */
  serverSummaries: Record<string, string>;
  onShowServerCommands: (sessionId: string) => void;
  /** Type into every visible pane at once (MultiExec). */
  broadcast: boolean;
  onToggleBroadcast: () => void;
  /** Session being dragged, if any (for drop highlights). */
  drag: SessionDragState | null;
  /** Start dragging a session by its pane title bar. */
  onPanePointerDown: (e: React.PointerEvent, sessionId: string, label: string) => void;
}

/** A pane's role while broadcasting: not broadcasting, sending/receiving, or opted out. */
type BroadcastRole = "off" | "on" | "excluded";

interface XTermPaneProps {
  tab: TerminalTab;
  focused: boolean;
  /** Highlight the header as the focused pane (only meaningful with several panes). */
  highlight: boolean;
  onDuplicate: () => void;
  onClose: () => void;
  onReconnect: () => void;
  onStopRetry: () => void;
  onCommandFinished: (result: FinishedCommand) => void;
  /** Who would receive a command typed here right now. */
  guardContext: () => { servers: number; production: boolean };
  serverSummary: string | undefined;
  onShowServerCommands: () => void;
  theme: TerminalTheme;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  copyOnSelect: boolean;
  captureCtrlF: boolean;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
  /** The server stopped answering (false) or answers again (true). */
  onTabLinkChange?: (sessionId: string, responding: boolean) => void;
  /** Everything the user types or pastes into this pane. */
  onInput: (data: string) => void;
  broadcastRole: BroadcastRole;
  onToggleReceive: () => void;
  onHeaderPointerDown: (e: React.PointerEvent) => void;
}

/** Counts down to the next reconnect attempt. */
function RetryCountdown({ at }: { at: number }) {
  const left = () => Math.max(0, Math.ceil((at - Date.now()) / 1000));
  const [secs, setSecs] = useState(left);
  useEffect(() => {
    setSecs(left());
    const timer = window.setInterval(() => setSecs(left()), 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return <>{secs > 0 ? `Reconnecting in ${secs}s` : "Reconnecting…"}</>;
}

function XTermPane({
  tab,
  focused,
  highlight,
  onDuplicate,
  onClose,
  onReconnect,
  onStopRetry,
  onCommandFinished,
  guardContext,
  serverSummary,
  onShowServerCommands,
  theme,
  fontFamily,
  fontSize,
  scrollback,
  copyOnSelect,
  captureCtrlF,
  onTabStatusChange,
  onTabLinkChange,
  onInput,
  broadcastRole,
  onToggleReceive,
  onHeaderPointerDown,
}: XTermPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<{ index: number; count: number } | null>(null);
  // One green glow around the pane when the session finishes connecting.
  const [connectedFlash, setConnectedFlash] = useState(false);
  const prevStatusRef = useRef(tab.status);
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = tab.status;
    if (prev === tab.status || tab.status !== "connected") return;
    setConnectedFlash(true);
    const timer = window.setTimeout(() => setConnectedFlash(false), 1100);
    return () => window.clearTimeout(timer);
  }, [tab.status]);
  const failed = tab.status === "error" || tab.status === "disconnected";
  const unresponsive = tab.status === "connected" && !!tab.unresponsive;
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const initialStatusRef = useRef(tab.status);
  const initialErrorRef = useRef(tab.errorMessage);
  const statusCallbackRef = useRef(onTabStatusChange);
  statusCallbackRef.current = onTabStatusChange;
  const linkCallbackRef = useRef(onTabLinkChange);
  linkCallbackRef.current = onTabLinkChange;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  /** The colours on screen now, which are in between two themes during a switch. */
  const shownThemeRef = useRef<TerminalColors>(XTERM_THEMES[theme]);
  // Read through a ref so toggling the setting never recreates the terminal.
  const copyOnSelectRef = useRef(copyOnSelect);
  copyOnSelectRef.current = copyOnSelect;
  const captureCtrlFRef = useRef(captureCtrlF);
  captureCtrlFRef.current = captureCtrlF;
  const inputCallbackRef = useRef(onInput);
  inputCallbackRef.current = onInput;
  const trackerRef = useRef<ShellTracker | null>(null);
  const [outputMenu, setOutputMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(null);
  const smartRef = useRef({ tab, focused, onCommandFinished, guardContext });
  smartRef.current = { tab, focused, onCommandFinished, guardContext };
  // The session this terminal was last attached to.
  const attachedRef = useRef<string | null>(null);
  const listenersReadyRef = useRef(false);

  useEffect(() => {
    if (focused) termRef.current?.focus();
  }, [focused]);

  // Swap colors in place so switching themes never recreates the terminal or drops output.
  // Its colours move in step with the rest of the interface.
  useEffect(() => {
    const from = shownThemeRef.current;
    const to = XTERM_THEMES[theme];
    return followTheme((progress) => {
      shownThemeRef.current = progress === 1 ? to : mixTheme(from, to, progress);
      if (termRef.current) termRef.current.options.theme = shownThemeRef.current;
    });
  }, [theme]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new XTerm({
      cursorBlink: true,
      fontFamily,
      fontSize,
      scrollback,
      theme: XTERM_THEMES[themeRef.current],
      // Needed for search-match highlighting (xterm decorations API).
      allowProposedApi: true,
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    const linksAddon = new WebLinksAddon();

    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(linksAddon);
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;
    const resultsDisp = searchAddon.onDidChangeResults(({ resultIndex, resultCount }) =>
      setSearchResults({ index: resultIndex, count: resultCount })
    );

    const tracker = new ShellTracker(term, {
      onCommand: (command) => {
        const t = smartRef.current.tab;
        if (isSmartOn("suggestions")) recordCommand(`${t.username}@${t.host}`, command);
      },
      onFinished: (result) => smartRef.current.onCommandFinished(result),
    });
    trackerRef.current = tracker;
    const ghost = new GhostText(term, tracker, (typed) => {
      const t = smartRef.current.tab;
      return suggestCommand(`${t.username}@${t.host}`, typed);
    });
    const ghostDisp = term.onWriteParsed(() => {
      if (smartRef.current.focused && isSmartOn("suggestions")) ghost.update();
      else ghost.hide();
    });

    const deliver = (data: string) => {
      tracker.noteInput(data);
      if (!isTerminalReport(data)) ghost.hide();
      inputCallbackRef.current(data);
    };
    let asking = false;
    /** Everything typed or pasted goes through here, so dangerous commands can be held back. */
    const handleInput = (data: string) => {
      if (isTerminalReport(data)) {
        deliver(data);
        return;
      }
      if (asking) return;
      const runs = /[\r\n]/.test(data) && !data.startsWith("\x1b[200~") && !tracker.inFullScreenApp;
      if (runs && isSmartOn("commandGuard")) {
        const { servers, production } = smartRef.current.guardContext();
        const risk = assessCommand(tracker.aboutToRun(data), production);
        if (risk) {
          asking = true;
          const session = smartRef.current.tab.sessionId;
          void confirmDialog({
            title: servers > 1 ? `Run this on ${servers} servers?` : "Run this command?",
            message: (
              <>
                <code className="mb-2 block max-h-32 overflow-y-auto whitespace-pre-wrap break-all rounded-md bg-nex-bg px-2.5 py-2 font-mono text-xs text-nex-text">
                  {risk.command}
                </code>
                {risk.reason}
                {production && <span className="mt-1.5 block font-semibold text-nex-error">{servers > 1 ? "At least one of these is a production server." : "This is a production server."}</span>}
              </>
            ),
            confirmLabel: "Run command",
            danger: true,
            focusCancel: true,
          }).then((ok) => {
            asking = false;
            // The session may have dropped and come back while the question was open.
            if (ok && smartRef.current.tab.sessionId === session) deliver(data);
            term.focus();
          });
          return;
        }
      }
      deliver(data);
    };

    const showOutputMenu = (event: MouseEvent, match: OutputMatch, line: string) => {
      const copy = (text: string) => void copyText(text).then(() => flashCopied()).catch(() => undefined);
      const insert = (text: string) => {
        term.paste(text);
        term.focus();
      };
      const quoted = /^[\w@%+=:,./~-]+$/.test(match.text) ? match.text : `'${match.text}'`;
      const items: ContextMenuEntry[] =
        match.kind === "ip"
          ? [
              { label: `Copy ${match.text}`, icon: Copy, onSelect: () => copy(match.text) },
              { label: "Type a ping command", icon: Activity, onSelect: () => insert(`ping -c 4 ${match.text}`) },
            ]
          : match.kind === "path"
            ? [
                { label: "Copy path", icon: Copy, onSelect: () => copy(match.text) },
                { label: "Type a command to view it", icon: FileText, onSelect: () => insert(`less ${quoted}`) },
                { label: "Type a command to list it", icon: FolderOpen, onSelect: () => insert(`ls -la ${quoted}`) },
              ]
            : [
                { label: "Copy this line", icon: Copy, onSelect: () => copy(line) },
                {
                  label: "Search the web for this error",
                  icon: Globe,
                  onSelect: () => {
                    const url = `https://duckduckgo.com/?q=${encodeURIComponent(searchTerms(line))}`;
                    if (isTauriRuntime()) void openUrl(url).catch(() => undefined);
                    else window.open(url, "_blank", "noopener");
                  },
                },
              ];
      items.push({
        label: "Find in this terminal",
        icon: Search,
        onSelect: () => {
          setSearchTerm(match.text);
          setSearchOpen(true);
        },
      });
      setOutputMenu({ x: event.clientX, y: event.clientY, items });
    };
    const links = outputLinkProvider(term, showOutputMenu);
    const linksDisp = term.registerLinkProvider({
      provideLinks: (row, callback) => (isSmartOn("clickableOutput") ? links.provideLinks(row, callback) : callback(undefined)),
    });

    // Ctrl+Shift+F opens the find bar instead of reaching the remote shell.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === "keydown" && e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "F") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.select());
        return false;
      }
      // App-level shortcuts (full screen, monitor) are handled in App; keep them out of the shell.
      if (e.type === "keydown" && ghost.pending && (e.key === "ArrowRight" || e.key === "End")) {
        if (!e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
          e.preventDefault();
          handleInput(ghost.pending);
          return false;
        }
      }
      if (e.ctrlKey && e.shiftKey && (e.key === "Enter" || ["M", "B", "S", "K"].includes(e.key.toUpperCase()))) return false;
      if (captureCtrlFRef.current && e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        return false;
      }
      return true;
    });

    const inputDisp = term.onData(handleInput);

    // Copy-on-select: copy once the mouse selection is finished.
    const onMouseUp = () => {
      if (!copyOnSelectRef.current || !term.hasSelection()) return;
      const text = term.getSelection();
      if (text)
        void copyText(text)
          .then(() => flashCopied())
          .catch(() => undefined);
    };
    // Right-click pastes the clipboard into the session (bracketed-paste aware).
    const onContextMenu = (e: MouseEvent) => {
      if (!copyOnSelectRef.current) return;
      e.preventDefault();
      void pasteText().then((text) => {
        if (text) term.paste(text);
        term.focus();
      });
    };
    el.addEventListener("mouseup", onMouseUp);
    el.addEventListener("contextmenu", onContextMenu);

    const refit = () => {
      fitAddon.fit();
      if (isTauriRuntime() && listenersReadyRef.current) {
        void api.resizeTerminal(smartRef.current.tab.sessionId, term.cols, term.rows).catch(() => undefined);
      }
    };
    // Refit at once, then hold off until a run of resizes (the sidebar sliding, a window drag) settles:
    // reflowing the terminal and resizing the remote shell on every frame would stutter.
    let refitTimer: number | undefined;
    const resizeObserver = new ResizeObserver(() => {
      if (refitTimer === undefined) refit();
      window.clearTimeout(refitTimer);
      refitTimer = window.setTimeout(() => {
        refitTimer = undefined;
        refit();
      }, 80);
    });
    resizeObserver.observe(el);

    return () => {
      inputDisp.dispose();
      resultsDisp.dispose();
      ghostDisp.dispose();
      linksDisp.dispose();
      ghost.hide();
      tracker.dispose();
      el.removeEventListener("mouseup", onMouseUp);
      el.removeEventListener("contextmenu", onContextMenu);
      resizeObserver.disconnect();
      window.clearTimeout(refitTimer);
      term.dispose();
    };
  }, [fontFamily, fontSize, scrollback]);

  // Attach the SSH session. Separate from the terminal above, so reconnecting (a new session id)
  // keeps everything that was on screen.
  useEffect(() => {
    const term = termRef.current;
    const tracker = trackerRef.current;
    if (!term || !tracker) return;

    const reconnected = attachedRef.current !== null && attachedRef.current !== tab.sessionId;
    attachedRef.current = tab.sessionId;
    if (reconnected) {
      // Leave whatever full-screen program was cut off, and undo the modes it had set.
      const leave = tracker.inFullScreenApp ? "\x1b[?1049l" : "";
      term.write(`${leave}\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[?1l\x1b[?25h\x1b[0m`);
      term.writeln("\r\n\x1b[36m[Hatch]\x1b[0m Reconnecting");
      tracker.newSession();
    } else {
      term.writeln(
        `\x1b[36m[Hatch]\x1b[0m Target: ${tab.username}@${tab.host} (${initialStatusRef.current})`
      );
      if (initialErrorRef.current) {
        term.writeln(`\x1b[31m[Error]\x1b[0m ${initialErrorRef.current}`);
      } else if (!isTauriRuntime()) {
        term.writeln(
          `\x1b[33m[Notice]\x1b[0m Live SSH PTY requires the Tauri desktop backend ("npx tauri dev").`
        );
      }
      // A new session is ready to type in. (The focus effect above ran before the terminal existed.)
      if (smartRef.current.focused) term.focus();
    }

    let disposed = false;
    let unlistenOutput: (() => void) | undefined;
    let unlistenStatus: (() => void) | undefined;
    let unlistenLink: (() => void) | undefined;
    // The backend repeats the current status after each resize; act on changes only.
    let lastStatus: SessionStatus | null = null;
    const offTerminal = registerTerminal(tab.sessionId, {
      insert: (text) => {
        term.paste(text);
        term.focus();
      },
    });

    if (isTauriRuntime()) {
      void Promise.all([
        listen<string>(`ssh://output/${tab.sessionId}`, (event) => {
          term.write(event.payload);
        }),
        listen<SessionStatusEvent>(`ssh://status/${tab.sessionId}`, (event) => {
          const { status, errorMessage } = event.payload;
          if (status === lastStatus) return;
          lastStatus = status;
          if (status === "connected" && reconnected) {
            // Go back to the folder the old session was in, on this server only (never broadcast).
            tracker.returnToFolder((data) => void api.sendTerminalInput(tab.sessionId, data).catch(() => undefined));
          }
          statusCallbackRef.current?.(tab.sessionId, status, errorMessage);
          if (errorMessage) {
            term.writeln(`\r\n\x1b[31m[Session ${status}]\x1b[0m ${errorMessage}`);
          }
        }),
        listen<boolean>(`ssh://link/${tab.sessionId}`, (event) => {
          linkCallbackRef.current?.(tab.sessionId, event.payload);
        }),
      ]).then(([offOut, offStatus, offLink]) => {
        if (disposed) {
          offOut();
          offStatus();
          offLink();
          return;
        }
        unlistenOutput = offOut;
        unlistenStatus = offStatus;
        unlistenLink = offLink;
        listenersReadyRef.current = true;
        fitRef.current?.fit();
        void api.resizeTerminal(tab.sessionId, term.cols, term.rows).catch(() => undefined);
      });
    }

    return () => {
      disposed = true;
      listenersReadyRef.current = false;
      offTerminal();
      unlistenOutput?.();
      unlistenStatus?.();
      unlistenLink?.();
    };
  }, [tab.sessionId, tab.host, tab.username, fontFamily, fontSize, scrollback]);

  const runSearch = (term: string, direction: "next" | "previous", incremental = false) => {
    const addon = searchRef.current;
    if (!addon) return;
    if (!term) {
      addon.clearDecorations();
      setSearchResults(null);
      return;
    }
    const options: ISearchOptions = { ...SEARCH_OPTIONS[theme], incremental };
    if (direction === "next") addon.findNext(term, options);
    else addon.findPrevious(term, options);
  };

  // Reopening the bar with a previous term re-highlights its matches.
  useEffect(() => {
    if (searchOpen && searchTerm) runSearch(searchTerm, "next", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen]);

  const closeSearch = () => {
    searchRef.current?.clearDecorations();
    termRef.current?.clearSelection();
    setSearchOpen(false);
    setSearchResults(null);
    termRef.current?.focus();
  };

  const toggleSearch = () => {
    if (searchOpen) closeSearch();
    else setSearchOpen(true);
  };

  return (
    <div
      className={`relative flex h-full min-h-0 flex-col bg-nex-bg ${broadcastRole === "on" ? "broadcast-glow" : ""}`}
    >
      {searchOpen && (
        <div className="flex animate-slide-down items-center gap-2 border-b border-nex-border bg-nex-sidebar px-3 py-1.5 text-xs">
          <Search className="h-3.5 w-3.5 shrink-0 text-nex-muted" />
          <input
            ref={searchInputRef}
            type="text"
            autoFocus
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              runSearch(e.target.value, "next", true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runSearch(searchTerm, e.shiftKey ? "previous" : "next");
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeSearch();
              }
            }}
            placeholder="Find in terminal..."
            className="min-w-0 flex-1 bg-transparent text-nex-text focus:outline-none"
          />
          {searchTerm && searchResults && (
            <span
              className={`shrink-0 font-mono text-[12px] ${
                searchResults.count === 0 ? "text-nex-error" : "text-nex-muted"
              }`}
            >
              {searchResults.count === 0
                ? "No results"
                : searchResults.index === -1
                  ? `${searchResults.count}+ matches`
                  : `${searchResults.index + 1} of ${searchResults.count}`}
            </span>
          )}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => runSearch(searchTerm, "previous")}
              disabled={!searchTerm}
              aria-label="Previous match"
              title="Previous match (Shift+Enter)"
              className="rounded p-1 text-nex-muted hover:bg-nex-card hover:text-nex-text disabled:opacity-40"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => runSearch(searchTerm, "next")}
              disabled={!searchTerm}
              aria-label="Next match"
              title="Next match (Enter)"
              className="rounded p-1 text-nex-muted hover:bg-nex-card hover:text-nex-text disabled:opacity-40"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={closeSearch}
              aria-label="Close search"
              title="Close (Esc)"
              className="rounded p-1 text-nex-muted hover:bg-nex-card hover:text-nex-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <div
        className={`flex items-center justify-between border-b px-3 py-1 text-[12px] text-nex-muted ${
          broadcastRole === "on"
            ? highlight
              ? "border-nex-warning/60 bg-nex-warning/20"
              : "border-nex-warning/40 bg-nex-warning/10"
            : highlight
              ? "border-nex-primary/40 bg-nex-primary/10"
              : "border-nex-border bg-nex-sidebar/60"
        } cursor-grab select-none active:cursor-grabbing`}
        onPointerDown={onHeaderPointerDown}
        title="Drag to move this session to another pane or tab position"
      >
        <span className="shrink-0 truncate font-mono">
          {tab.username}@{tab.host} ·{" "}
          <span
            className={
              tab.status === "connected" && !unresponsive
                ? "text-nex-success"
                : tab.status === "error"
                  ? "text-nex-error"
                  : "text-nex-warning"
            }
          >
            {unresponsive ? "not responding" : tab.status}
          </span>
        </span>
        {serverSummary && tab.status === "connected" && (
          <button
            type="button"
            data-no-drag
            onClick={onShowServerCommands}
            title={`${serverSummary}. Show commands for this server`}
            className="ml-3 mr-auto min-w-0 truncate rounded px-1.5 transition hover:bg-nex-card hover:text-nex-text"
          >
            {serverSummary}
          </button>
        )}
        <div className="flex shrink-0 cursor-default items-center gap-2" data-no-drag>
          {broadcastRole !== "off" && (
            <button
              type="button"
              onClick={onToggleReceive}
              aria-pressed={broadcastRole === "on"}
              title={
                broadcastRole === "on"
                  ? "In broadcast: typing here goes to all panes, and typing elsewhere reaches this one. Click to leave."
                  : "Left out of broadcast. Click to rejoin."
              }
              className={`flex items-center gap-1 rounded px-1.5 py-px text-[11px] font-semibold ring-1 transition ${
                broadcastRole === "on"
                  ? "bg-nex-warning/20 text-nex-warning ring-nex-warning/40 hover:bg-nex-warning/30"
                  : "text-nex-muted ring-nex-border hover:text-nex-text"
              }`}
            >
              <Radio className="h-3 w-3" />
              {broadcastRole === "on" ? "Broadcast" : "Excluded"}
            </button>
          )}
          <button
            type="button"
            onClick={onDuplicate}
            aria-label={`Duplicate ${tab.title}`}
            title="Duplicate session (Ctrl+Shift+D)"
            className="hover:text-nex-text"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleSearch}
            aria-label="Find in terminal"
            title="Find in terminal (Ctrl+Shift+F)"
            className="hover:text-nex-text"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            title="Clear terminal"
            className="hover:text-nex-text"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${tab.title} pane session`}
            title="Close session"
            className="hover:text-nex-error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div ref={containerRef} className="min-h-0 flex-1 py-1.5 pl-2.5" />
      {outputMenu && <ContextMenu {...outputMenu} onClose={() => setOutputMenu(null)} />}
      {connectedFlash && <div className="connected-flash pointer-events-none absolute inset-0 z-10" />}
      <AnimatePresence>
        {failed && (
          <motion.div
            key="disconnected"
            className="absolute inset-x-3 bottom-3 z-10 flex items-center gap-3 rounded-lg border border-nex-error/40 bg-nex-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24, transition: { duration: 0.15 } }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            role="alert"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-nex-error" />
            <span className="min-w-0 flex-1 truncate text-nex-text">
              {tab.retry ? (
                <>
                  Connection lost · <RetryCountdown at={tab.retry.at} />
                  {tab.retry.attempt > 1 && <span className="text-nex-muted"> (attempt {tab.retry.attempt})</span>}
                </>
              ) : tab.status === "disconnected" ? (
                "Disconnected"
              ) : (
                "Connection failed"
              )}
              {!tab.retry && tab.errorMessage && <span className="text-nex-muted"> · {tab.errorMessage}</span>}
            </span>
            {tab.retry && (
              <button
                type="button"
                onClick={onStopRetry}
                className="shrink-0 rounded-md border border-nex-border px-2.5 py-1 font-semibold text-nex-text hover:bg-nex-sidebar"
              >
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={onReconnect}
              className="shrink-0 rounded-md bg-nex-primary px-2.5 py-1 font-semibold text-white hover:bg-nex-primary/90"
            >
              {tab.retry ? "Reconnect now" : "Reconnect"}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {unresponsive && (
          <motion.div
            key="unresponsive"
            className="absolute inset-x-3 bottom-3 z-10 flex items-center gap-3 rounded-lg border border-nex-warning/40 bg-nex-card/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24, transition: { duration: 0.15 } }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            role="status"
          >
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-nex-warning" />
            <span className="min-w-0 flex-1 text-nex-text">
              Server not responding
              <span className="text-nex-muted"> · Check your network. The session resumes if the connection returns.</span>
            </span>
            <button
              type="button"
              onClick={onReconnect}
              title="Start a new session now. Anything running in this one may stop."
              className="shrink-0 rounded-md bg-nex-primary px-2.5 py-1 font-semibold text-white hover:bg-nex-primary/90"
            >
              Reconnect now
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {tab.status === "connecting" && (
          <motion.div
            key="connecting"
            className="pointer-events-none absolute inset-x-0 bottom-0 top-7 z-10 flex flex-col items-center justify-center gap-3 bg-nex-bg/75 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
          >
            <Logo className="h-12 w-12" motion="connecting" />
            <span className="text-xs text-nex-muted">
              Connecting to <span className="font-mono text-nex-text">{tab.username}@{tab.host}</span>…
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EmptyPane({
  hiddenTabs,
  connections,
  highlight,
  onShowTab,
  onConnect,
  onQuickConnect,
}: {
  hiddenTabs: TerminalTab[];
  connections: ConnectionProfile[];
  highlight: boolean;
  onShowTab: (sessionId: string) => void;
  onConnect: (profile: ConnectionProfile) => void;
  onQuickConnect: () => void;
}) {
  const saved = connections
    .slice()
    .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || a.name.localeCompare(b.name))
    .slice(0, 6);
  const item =
    "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition hover:bg-nex-card";

  return (
    <div
      className={`flex h-full min-h-0 items-center justify-center overflow-y-auto bg-nex-bg p-4 ${
        highlight ? "ring-1 ring-inset ring-nex-primary/40" : ""
      }`}
    >
      <div className="w-full max-w-xs">
        <p className="mb-3 text-center text-xs font-medium text-nex-muted">Empty pane</p>
        <button
          type="button"
          onClick={onQuickConnect}
          className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-nex-border py-1.5 text-xs font-medium text-nex-text transition hover:border-nex-primary/50"
        >
          <Zap className="h-3.5 w-3.5 text-nex-primary" /> Quick Connect here
        </button>
        {hiddenTabs.length > 0 && (
          <div className="mb-2">
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-nex-muted/80">
              Open sessions
            </div>
            {hiddenTabs.map((t) => (
              <button key={t.sessionId} type="button" onClick={() => onShowTab(t.sessionId)} className={item}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-nex-accent" />
                <span className="truncate text-nex-text">{t.title}</span>
              </button>
            ))}
          </div>
        )}
        {saved.length > 0 && (
          <div>
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-nex-muted/80">
              Connect
            </div>
            {saved.map((c) => (
              <button key={c.id} type="button" onClick={() => onConnect(c)} className={item}>
                <span className="truncate text-nex-text">{c.name}</span>
                <span className="ml-auto truncate font-mono text-[11px] text-nex-muted">{c.host}</span>
              </button>
            ))}
          </div>
        )}
        </div>
    </div>
  );
}

export function TerminalWorkspace({
  tabs,
  paneState,
  connections,
  theme,
  visible,
  fontFamily,
  fontSize,
  scrollback,
  copyOnSelect,
  captureCtrlF,
  onFocusPane,
  onSelectTab,
  onShowInPane,
  onConnectInPane,
  onQuickConnectInPane,
  onDuplicateTab,
  onCloseTab,
  onTabStatusChange,
  onTabLinkChange,
  onReconnectTab,
  onStopRetry,
  onCommandFinished,
  isProductionTab,
  serverSummaries,
  onShowServerCommands,
  broadcast,
  onToggleBroadcast,
  drag,
  onPanePointerDown,
}: TerminalWorkspaceProps) {
  const { panes, focused, layout } = paneState;
  const activeTabId = panes[focused] ?? null;
  // Tabs opted out of broadcast; they neither send nor receive. Kept by tab, not session, so a
  // tab that reconnects stays out.
  const [excludedTabs, setExcludedTabs] = useState<Set<string>>(() => new Set());
  const excluded = new Set(tabs.filter((t) => excludedTabs.has(tabKey(t))).map((t) => t.sessionId));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!visible || !e.ctrlKey) return;
      const key = e.key.toUpperCase();
      if (e.shiftKey && key === "W" && activeTabId) {
        e.preventDefault();
        onCloseTab(activeTabId);
      } else if (e.shiftKey && key === "D" && activeTabId) {
        e.preventDefault();
        onDuplicateTab(activeTabId);
      } else if (e.altKey && e.key.startsWith("Arrow") && panes.length > 1) {
        // Ctrl+Alt+Arrow moves focus between panes.
        e.preventDefault();
        const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1;
        onFocusPane((focused + step + panes.length) % panes.length);
      } else if (e.key === "Tab" && tabs.length > 1) {
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.sessionId === activeTabId);
        const nextIdx = e.shiftKey
          ? (idx - 1 + tabs.length) % tabs.length
          : (idx + 1) % tabs.length;
        onSelectTab(tabs[nextIdx].sessionId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, tabs, panes, focused, activeTabId, onCloseTab, onDuplicateTab, onFocusPane, onSelectTab]);

  const grid = PANE_GRID[layout];
  const multi = panes.length > 1;
  const hiddenTabs = tabs.filter((t) => !panes.includes(t.sessionId));
  const broadcasting = broadcast && multi;
  const visibleIds = panes.filter((id): id is string => id !== null);
  const receivers = visibleIds.filter(
    (id) => !excluded.has(id) && tabs.some((t) => t.sessionId === id && t.status === "connected")
  ).length;

  // Read the latest broadcast setup at keystroke time without recreating terminals.
  const broadcastRef = useRef({ broadcasting, panes, tabs, excluded });
  broadcastRef.current = { broadcasting, panes, tabs, excluded };

  const sendInput = (source: string, data: string) => {
    if (!isTauriRuntime()) return;
    void api.sendTerminalInput(source, data);
    const b = broadcastRef.current;
    if (!b.broadcasting || b.excluded.has(source) || isTerminalReport(data)) return;
    for (const target of broadcastTargets(b.panes, b.tabs, source, b.excluded)) {
      void api.sendTerminalInput(target, data).catch(() => undefined);
    }
  };

  const dropSlot = drag?.target?.kind === "pane" ? drag.target.slot : null;
  /** Highlight over the pane the dragged session would land in. */
  const dropOverlay = (slot: number) => {
    if (dropSlot !== slot || !drag) return null;
    const occupant = panes[slot];
    const from = panes.indexOf(drag.sessionId);
    const occupantTitle = tabs.find((t) => t.sessionId === occupant)?.title ?? "this session";
    const text =
      occupant === drag.sessionId
        ? "Already here"
        : occupant === null
          ? "Move here"
          : from !== -1
            ? `Swap with ${occupantTitle}`
            : `Show here (hides ${occupantTitle})`;
    return (
      <div className="pointer-events-none absolute inset-0 z-20 flex animate-fade-in items-start justify-center bg-nex-primary/15 pt-12 ring-2 ring-inset ring-nex-primary">
        <span className="animate-pop-in rounded-lg bg-nex-card px-3 py-1.5 text-xs font-semibold text-nex-text shadow-lg ring-1 ring-nex-primary/50">
          {text}
        </span>
      </div>
    );
  };

  const toggleReceive = (key: string) =>
    setExcludedTabs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** The servers a command typed in `source` would run on. */
  const guardContext = (source: TerminalTab) => {
    const b = broadcastRef.current;
    const others =
      b.broadcasting && !b.excluded.has(source.sessionId)
        ? broadcastTargets(b.panes, b.tabs, source.sessionId, b.excluded)
        : [];
    const targets = [source, ...b.tabs.filter((t) => others.includes(t.sessionId))];
    return { servers: targets.length, production: targets.some(isProductionTab) };
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {broadcasting && (
        <div
          className="flex shrink-0 animate-slide-down items-center gap-2 border-b border-nex-warning/40 bg-nex-warning/15 px-3 py-1 text-xs text-nex-text"
          role="status"
        >
          <Radio className="h-3.5 w-3.5 shrink-0 text-nex-warning" />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">Broadcasting input</span> to {receivers} of {visibleIds.length}{" "}
            {visibleIds.length === 1 ? "pane" : "panes"}. Click a pane's{" "}
            <span className="font-semibold text-nex-warning">Broadcast</span> badge to leave it out.
          </span>
          <button
            type="button"
            onClick={onToggleBroadcast}
            title="Stop broadcasting (Ctrl+Shift+B)"
            className="shrink-0 rounded px-2 py-0.5 font-semibold text-nex-warning ring-1 ring-nex-warning/40 transition hover:bg-nex-warning/20"
          >
            Stop
          </button>
        </div>
      )}
      <div
        className="grid min-h-0 flex-1 gap-px bg-nex-border"
        style={{
          gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))`,
        }}
      >
        {/* Every session stays mounted so scrollback and live output survive layout changes. */}
        {tabs.map((tab) => {
          const slot = panes.indexOf(tab.sessionId);
          const cell = grid.cells[slot];
          return (
            <div
              key={tabKey(tab)}
              // No enter animation: switching to an open session should be instant.
              className={slot === -1 ? "hidden" : "relative min-h-0 min-w-0"}
              style={cell ? { gridColumn: cell.column, gridRow: cell.row } : undefined}
              data-pane-slot={slot === -1 ? undefined : slot}
              onMouseDown={() => slot !== -1 && onFocusPane(slot)}
            >
              {slot !== -1 && dropOverlay(slot)}
              <XTermPane
                tab={tab}
                focused={visible && slot === focused}
                highlight={multi && slot === focused}
                onDuplicate={() => onDuplicateTab(tab.sessionId)}
                onClose={() => onCloseTab(tab.sessionId)}
                onReconnect={() => onReconnectTab(tab.sessionId)}
                onStopRetry={() => onStopRetry(tab.sessionId)}
                onCommandFinished={(result) => onCommandFinished(tab.sessionId, result)}
                guardContext={() => guardContext(tab)}
                serverSummary={serverSummaries[tab.sessionId]}
                onShowServerCommands={() => onShowServerCommands(tab.sessionId)}
                theme={theme}
                fontFamily={fontFamily}
                fontSize={fontSize}
                scrollback={scrollback}
                copyOnSelect={copyOnSelect}
                captureCtrlF={captureCtrlF}
                onTabStatusChange={onTabStatusChange}
                onTabLinkChange={onTabLinkChange}
                onInput={(data) => sendInput(tab.sessionId, data)}
                broadcastRole={
                  !broadcasting || slot === -1 ? "off" : excluded.has(tab.sessionId) ? "excluded" : "on"
                }
                onToggleReceive={() => toggleReceive(tabKey(tab))}
              onHeaderPointerDown={(e) => onPanePointerDown(e, tab.sessionId, tab.title)}
              />
            </div>
          );
        })}
        {panes.map((id, slot) =>
          id === null ? (
            <div
              key={`empty-${slot}`}
              className="relative min-h-0 min-w-0 animate-pane-in"
              style={{ gridColumn: grid.cells[slot].column, gridRow: grid.cells[slot].row }}
              data-pane-slot={slot}
              onMouseDown={() => onFocusPane(slot)}
            >
              {dropOverlay(slot)}
              <EmptyPane
                hiddenTabs={hiddenTabs}
                connections={connections}
                highlight={multi && slot === focused}
                onShowTab={(sessionId) => onShowInPane(sessionId, slot)}
                onConnect={(profile) => onConnectInPane(profile, slot)}
                onQuickConnect={() => onQuickConnectInPane(slot)}
              />
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}
