import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { listen } from "@tauri-apps/api/event";
import type { ITheme } from "@xterm/xterm";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ChevronUp, Copy, Radio, Search, Trash2, X, Zap } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { flashCopied } from "@/lib/motion";
import { api, isTauriRuntime } from "@/lib/tauri";
import { copyText, pasteText } from "@/lib/clipboard";
import { PANE_GRID, type PaneState } from "@/lib/paneLayout";
import { broadcastTargets, isTerminalReport } from "@/lib/broadcast";
import type { SessionDragState } from "./SessionDrag";
import type {
  ConnectionProfile,
  SessionStatus,
  SessionStatusEvent,
  TerminalTab,
} from "@/types/nexssh";

export type TerminalTheme = "dark" | "light";

const XTERM_THEMES: Record<TerminalTheme, ITheme> = {
  dark: {
    background: "#0B1020",
    foreground: "#E2E8F0",
    cursor: "#00C2FF",
    cursorAccent: "#0B1020",
    selectionBackground: "#5865F255",
  },
  light: {
    background: "#FFFFFF",
    foreground: "#1E293B",
    cursor: "#4F5BD5",
    cursorAccent: "#FFFFFF",
    selectionBackground: "#4F5BD533",
    black: "#1E293B",
    red: "#DC2626",
    green: "#15803D",
    yellow: "#B45309",
    blue: "#2563EB",
    magenta: "#9333EA",
    cyan: "#0E7490",
    white: "#64748B",
    brightBlack: "#475569",
    brightRed: "#EF4444",
    brightGreen: "#16A34A",
    brightYellow: "#CA8A04",
    brightBlue: "#3B82F6",
    brightMagenta: "#A855F7",
    brightCyan: "#0891B2",
    brightWhite: "#334155",
  },
};

// Search highlight colours (decorations require opaque #RRGGBB values).
const SEARCH_OPTIONS: Record<TerminalTheme, ISearchOptions> = {
  dark: {
    decorations: {
      matchBackground: "#2E3A6E",
      matchOverviewRuler: "#5865F2",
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
  /** Reconnect a failed or disconnected session in place. */
  onReconnectTab: (sessionId: string) => void;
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
  theme: TerminalTheme;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  copyOnSelect: boolean;
  captureCtrlF: boolean;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
  /** Everything the user types or pastes into this pane. */
  onInput: (data: string) => void;
  broadcastRole: BroadcastRole;
  onToggleReceive: () => void;
  onHeaderPointerDown: (e: React.PointerEvent) => void;
}

function XTermPane({
  tab,
  focused,
  highlight,
  onDuplicate,
  onClose,
  onReconnect,
  theme,
  fontFamily,
  fontSize,
  scrollback,
  copyOnSelect,
  captureCtrlF,
  onTabStatusChange,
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const initialStatusRef = useRef(tab.status);
  const initialErrorRef = useRef(tab.errorMessage);
  const statusCallbackRef = useRef(onTabStatusChange);
  statusCallbackRef.current = onTabStatusChange;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  // Read through a ref so toggling the setting never recreates the terminal.
  const copyOnSelectRef = useRef(copyOnSelect);
  copyOnSelectRef.current = copyOnSelect;
  const captureCtrlFRef = useRef(captureCtrlF);
  captureCtrlFRef.current = captureCtrlF;
  const inputCallbackRef = useRef(onInput);
  inputCallbackRef.current = onInput;

  useEffect(() => {
    if (focused) termRef.current?.focus();
  }, [focused]);

  // Swap colors in place so switching themes never recreates the terminal or drops output.
  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = XTERM_THEMES[theme];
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

    // Ctrl+Shift+F opens the find bar instead of reaching the remote shell.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === "keydown" && e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "F") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.select());
        return false;
      }
      // App-level shortcuts (full screen, monitor) are handled in App; keep them out of the shell.
      if (e.ctrlKey && e.shiftKey && (e.key === "Enter" || ["M", "B"].includes(e.key.toUpperCase()))) return false;
      if (captureCtrlFRef.current && e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        return false;
      }
      return true;
    });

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

    let disposed = false;
    let listenersReady = false;
    let unlistenOutput: (() => void) | undefined;
    let unlistenStatus: (() => void) | undefined;

    const inputDisp = term.onData((data) => inputCallbackRef.current(data));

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

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      if (isTauriRuntime() && listenersReady) {
        void api.resizeTerminal(tab.sessionId, term.cols, term.rows).catch(() => undefined);
      }
    });
    resizeObserver.observe(el);

    if (isTauriRuntime()) {
      void Promise.all([
        listen<string>(`ssh://output/${tab.sessionId}`, (event) => {
          term.write(event.payload);
        }),
        listen<SessionStatusEvent>(`ssh://status/${tab.sessionId}`, (event) => {
          const { status, errorMessage } = event.payload;
          statusCallbackRef.current?.(tab.sessionId, status, errorMessage);
          if (errorMessage) {
            term.writeln(`\r\n\x1b[31m[Session ${status}]\x1b[0m ${errorMessage}`);
          }
        }),
      ]).then(([offOut, offStatus]) => {
        if (disposed) {
          offOut();
          offStatus();
          return;
        }
        unlistenOutput = offOut;
        unlistenStatus = offStatus;
        listenersReady = true;
        fitAddon.fit();
        void api.resizeTerminal(tab.sessionId, term.cols, term.rows).catch(() => undefined);
      });
    }

    return () => {
      disposed = true;
      unlistenOutput?.();
      unlistenStatus?.();
      inputDisp.dispose();
      resultsDisp.dispose();
      el.removeEventListener("mouseup", onMouseUp);
      el.removeEventListener("contextmenu", onContextMenu);
      resizeObserver.disconnect();
      term.dispose();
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
        <span className="truncate font-mono">
          {tab.username}@{tab.host} ·{" "}
          <span
            className={
              tab.status === "connected"
                ? "text-nex-success"
                : tab.status === "error"
                  ? "text-nex-error"
                  : "text-nex-warning"
            }
          >
            {tab.status}
          </span>
        </span>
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
              {tab.status === "disconnected" ? "Disconnected" : "Connection failed"}
              {tab.errorMessage && <span className="text-nex-muted"> · {tab.errorMessage}</span>}
            </span>
            <button
              type="button"
              onClick={onReconnect}
              className="shrink-0 rounded-md bg-nex-primary px-2.5 py-1 font-semibold text-white hover:bg-nex-primary/90"
            >
              Reconnect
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
  onReconnectTab,
  broadcast,
  onToggleBroadcast,
  drag,
  onPanePointerDown,
}: TerminalWorkspaceProps) {
  const { panes, focused, layout } = paneState;
  const activeTabId = panes[focused] ?? null;
  // Sessions opted out of broadcast; they neither send nor receive.
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());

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

  const toggleReceive = (sessionId: string) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });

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
              key={tab.sessionId}
              // Going from hidden to shown restarts the CSS animation, so a pane fades in as it appears.
              className={slot === -1 ? "hidden" : "relative min-h-0 min-w-0 animate-pane-in"}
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
                theme={theme}
                fontFamily={fontFamily}
                fontSize={fontSize}
                scrollback={scrollback}
                copyOnSelect={copyOnSelect}
                captureCtrlF={captureCtrlF}
                onTabStatusChange={onTabStatusChange}
                onInput={(data) => sendInput(tab.sessionId, data)}
                broadcastRole={
                  !broadcasting || slot === -1 ? "off" : excluded.has(tab.sessionId) ? "excluded" : "on"
                }
                onToggleReceive={() => toggleReceive(tab.sessionId)}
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
