import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { listen } from "@tauri-apps/api/event";
import {
  X,
  Columns2,
  Rows2,
  Maximize2,
  Minimize2,
  Search,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, isTauriRuntime } from "@/lib/tauri";
import type { SessionStatus, SessionStatusEvent, TerminalTab } from "@/types/nexssh";

interface TerminalWorkspaceProps {
  tabs: TerminalTab[];
  activeTabId: string | null;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  onSelectTab: (sessionId: string) => void;
  onCloseTab: (sessionId: string) => void;
  onReconnectTab: (sessionId: string) => void;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
  onNewTabPrompt: () => void;
}

interface XTermPaneProps {
  tab: TerminalTab;
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  onTabStatusChange?: (sessionId: string, status: SessionStatus, errorMessage?: string) => void;
}

function XTermPane({
  tab,
  fontFamily,
  fontSize,
  scrollback,
  onTabStatusChange,
}: XTermPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const initialStatusRef = useRef(tab.status);
  const initialErrorRef = useRef(tab.errorMessage);
  const statusCallbackRef = useRef(onTabStatusChange);
  statusCallbackRef.current = onTabStatusChange;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new XTerm({
      cursorBlink: true,
      fontFamily,
      fontSize,
      scrollback,
      theme: {
        background: "#0B1020",
        foreground: "#F8FAFC",
        cursor: "#00C2FF",
        selectionBackground: "#5865F255",
      },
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
      resizeObserver.disconnect();
      term.dispose();
    };
  }, [tab.sessionId, tab.host, tab.username, fontFamily, fontSize, scrollback]);

  return (
    <div className="flex h-full flex-col bg-nex-bg">
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-nex-border bg-nex-sidebar px-3 py-1.5 text-xs">
          <Search className="h-3.5 w-3.5 text-nex-muted" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              searchRef.current?.findNext(e.target.value);
            }}
            placeholder="Find in terminal..."
            className="flex-1 bg-transparent text-nex-text focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="text-nex-muted hover:text-nex-text"
          >
            Close
          </button>
        </div>
      )}
      <div className="flex items-center justify-between border-b border-nex-border bg-nex-sidebar/60 px-3 py-1 text-[11px] text-nex-muted">
        <span className="font-mono">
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
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            title="Search output"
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
        </div>
      </div>
      <div ref={containerRef} className="flex-1 p-2" />
    </div>
  );
}

export function TerminalWorkspace({
  tabs,
  activeTabId,
  fontFamily,
  fontSize,
  scrollback,
  onSelectTab,
  onCloseTab,
  onReconnectTab,
  onTabStatusChange,
  onNewTabPrompt,
}: TerminalWorkspaceProps) {
  const [splitMode, setSplitMode] = useState<"single" | "vertical" | "horizontal">("single");
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "T") {
        e.preventDefault();
        onNewTabPrompt();
      } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "W" && activeTabId) {
        e.preventDefault();
        onCloseTab(activeTabId);
      } else if (e.ctrlKey && e.key === "Tab" && tabs.length > 1 && activeTabId) {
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
  }, [tabs, activeTabId, onNewTabPrompt, onCloseTab, onSelectTab]);

  if (tabs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <p className="text-sm font-semibold text-nex-text">No Active SSH Terminal Sessions</p>
        <p className="mt-1 text-xs text-nex-muted">
          Connect to a saved server profile or press Ctrl+Shift+T to open a session.
        </p>
      </div>
    );
  }

  const activeTab = tabs.find((t) => t.sessionId === activeTabId) ?? tabs[0];
  const visibleTabs = splitMode === "single" ? [activeTab] : tabs.slice(0, 2);

  return (
    <div
      className={`flex h-full flex-col ${
        isFullscreen ? "fixed inset-0 z-40 bg-nex-bg" : ""
      }`}
    >
      {/* Tab Bar */}
      <div className="flex items-center justify-between border-b border-nex-border bg-nex-sidebar px-3 py-1.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const active = tab.sessionId === activeTab.sessionId;
            return (
              <div
                key={tab.sessionId}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs ${
                  active
                    ? "bg-nex-card text-nex-text ring-1 ring-nex-primary/50"
                    : "text-nex-muted hover:bg-nex-card/50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.sessionId)}
                  className="flex items-center gap-2"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      tab.status === "connected"
                        ? "bg-nex-success"
                        : tab.status === "error"
                          ? "bg-nex-error"
                          : "bg-nex-warning"
                    }`}
                  />
                  <span>{tab.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onReconnectTab(tab.sessionId)}
                  title="Reconnect"
                  className="hover:text-nex-accent"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (tab.status === "connected" && !window.confirm(`Close active session "${tab.title}"?`)) {
                      return;
                    }
                    onCloseTab(tab.sessionId);
                  }}
                  title="Close session"
                  className="hover:text-nex-error"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 pl-3">
          <button
            type="button"
            onClick={() => setSplitMode((m) => (m === "vertical" ? "single" : "vertical"))}
            title="Vertical Split"
            className="rounded p-1.5 text-nex-muted hover:bg-nex-card hover:text-nex-text"
          >
            <Columns2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSplitMode((m) => (m === "horizontal" ? "single" : "horizontal"))}
            title="Horizontal Split"
            className="rounded p-1.5 text-nex-muted hover:bg-nex-card hover:text-nex-text"
          >
            <Rows2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            title="Toggle Fullscreen"
            className="rounded p-1.5 text-nex-muted hover:bg-nex-card hover:text-nex-text"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Panes */}
      <div
        className={`grid flex-1 min-h-0 ${
          splitMode === "vertical" && visibleTabs.length > 1
            ? "grid-cols-2 divide-x divide-nex-border"
            : splitMode === "horizontal" && visibleTabs.length > 1
              ? "grid-rows-2 divide-y divide-nex-border"
              : "grid-cols-1"
        }`}
      >
        {visibleTabs.map((tab) => (
          <XTermPane
            key={tab.sessionId}
            tab={tab}
            fontFamily={fontFamily}
            fontSize={fontSize}
            scrollback={scrollback}
            onTabStatusChange={onTabStatusChange}
          />
        ))}
      </div>
    </div>
  );
}
