import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { listen } from "@tauri-apps/api/event";
import type { ITheme } from "@xterm/xterm";
import { ChevronDown, ChevronUp, Copy, Search, Trash2, X, Zap } from "lucide-react";
import { api, isTauriRuntime } from "@/lib/tauri";
import { copyText, pasteText } from "@/lib/clipboard";
import { PANE_GRID, type PaneState } from "@/lib/paneLayout";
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
  onFocusPane: (slot: number) => void;
  onSelectTab: (sessionId: string) => void;
  onShowInPane: (sessionId: string, slot: number) => void;
  onConnectInPane: (profile: ConnectionProfile, slot: number) => void;
  onQuickConnectInPane: (slot: number) => void;
  onDuplicateTab: (sessionId: string) => void;
  onCloseTab: (sessionId: string) => void;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
}

interface XTermPaneProps {
  tab: TerminalTab;
  focused: boolean;
  /** Highlight the header as the focused pane (only meaningful with several panes). */
  highlight: boolean;
  onDuplicate: () => void;
  onClose: () => void;
  theme: TerminalTheme;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  copyOnSelect: boolean;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
}

function XTermPane({
  tab,
  focused,
  highlight,
  onDuplicate,
  onClose,
  theme,
  fontFamily,
  fontSize,
  scrollback,
  copyOnSelect,
  onTabStatusChange,
}: XTermPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<{ index: number; count: number } | null>(null);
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
      if (e.ctrlKey && e.shiftKey && (e.key === "Enter" || e.key.toUpperCase() === "M")) return false;
      return true;
    });

    term.writeln(
      `\x1b[36m[NEXSSH]\x1b[0m Target: ${tab.username}@${tab.host} (${initialStatusRef.current})`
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

    const inputDisp = term.onData((data) => {
      if (isTauriRuntime()) {
        void api.sendTerminalInput(tab.sessionId, data);
      }
    });

    // Copy-on-select: copy once the mouse selection is finished.
    const onMouseUp = () => {
      if (!copyOnSelectRef.current || !term.hasSelection()) return;
      const text = term.getSelection();
      if (text) void copyText(text).catch(() => undefined);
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
    <div className="flex h-full min-h-0 flex-col bg-nex-bg">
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
          highlight
            ? "border-nex-primary/40 bg-nex-primary/10"
            : "border-nex-border bg-nex-sidebar/60"
        }`}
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
        <div className="flex shrink-0 items-center gap-2">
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
  onFocusPane,
  onSelectTab,
  onShowInPane,
  onConnectInPane,
  onQuickConnectInPane,
  onDuplicateTab,
  onCloseTab,
  onTabStatusChange,
}: TerminalWorkspaceProps) {
  const { panes, focused, layout } = paneState;
  const activeTabId = panes[focused] ?? null;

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

  return (
    <div
      className="grid h-full min-h-0 gap-px bg-nex-border"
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
            className={slot === -1 ? "hidden" : "min-h-0 min-w-0"}
            style={cell ? { gridColumn: cell.column, gridRow: cell.row } : undefined}
            onMouseDown={() => slot !== -1 && onFocusPane(slot)}
          >
            <XTermPane
              tab={tab}
              focused={visible && slot === focused}
              highlight={multi && slot === focused}
              onDuplicate={() => onDuplicateTab(tab.sessionId)}
              onClose={() => onCloseTab(tab.sessionId)}
              theme={theme}
              fontFamily={fontFamily}
              fontSize={fontSize}
              scrollback={scrollback}
              copyOnSelect={copyOnSelect}
              onTabStatusChange={onTabStatusChange}
            />
          </div>
        );
      })}
      {panes.map((id, slot) =>
        id === null ? (
          <div
            key={`empty-${slot}`}
            className="min-h-0 min-w-0"
            style={{ gridColumn: grid.cells[slot].column, gridRow: grid.cells[slot].row }}
            onMouseDown={() => onFocusPane(slot)}
          >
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
  );
}
