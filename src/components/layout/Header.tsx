import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Columns2,
  Copy,
  Grid2x2,
  Home,
  LayoutPanelLeft,
  Maximize,
  Minimize,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Rows2,
  Search,
  Square,
  Sun,
  X,
} from "lucide-react";
import { ContextMenu, type ContextMenuEntry } from "@/components/common/ContextMenu";
import type { PaneLayout } from "@/lib/paneLayout";
import type { SessionDragState } from "@/components/terminal/SessionDrag";
import type { TerminalTab } from "@/types/nexssh";

const LAYOUTS: { id: PaneLayout; label: string; icon: LucideIcon }[] = [
  { id: "single", label: "Single pane", icon: Square },
  { id: "columns", label: "Two panes side by side", icon: Columns2 },
  { id: "rows", label: "Two panes stacked", icon: Rows2 },
  { id: "three", label: "Three panes", icon: LayoutPanelLeft },
  { id: "grid", label: "Four panes (2×2)", icon: Grid2x2 },
];

interface HeaderProps {
  tabs: TerminalTab[];
  activeTabId: string | null;
  /** Session id shown in each pane slot (null = empty pane). */
  panes: (string | null)[];
  /** True when a terminal tab is the visible view (not home or a tool). */
  terminalVisible: boolean;
  homeActive: boolean;
  layout: PaneLayout;
  theme: "dark" | "light";
  isFullscreen: boolean;
  monitorOpen: boolean;
  broadcast: boolean;
  onToggleBroadcast: () => void;
  onToggleMonitor: () => void;
  onHome: () => void;
  onSelectTab: (sessionId: string) => void;
  onCloseTab: (sessionId: string) => void;
  onReconnectTab: (sessionId: string) => void;
  onDuplicateTab: (sessionId: string) => void;
  onNewTab: () => void;
  onLayoutChange: (layout: PaneLayout) => void;
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  onToggleFullscreen: () => void;
  /** Session being dragged, if any (for drop indicators). */
  drag: SessionDragState | null;
  onTabPointerDown: (e: React.PointerEvent, sessionId: string, label: string) => void;
}

const iconBtn =
  "rounded-md p-1.5 text-nex-muted transition hover:bg-nex-card hover:text-nex-text";

export function Header({
  tabs,
  activeTabId,
  panes,
  terminalVisible,
  homeActive,
  layout,
  theme,
  isFullscreen,
  monitorOpen,
  broadcast,
  onToggleBroadcast,
  onToggleMonitor,
  onHome,
  onSelectTab,
  onCloseTab,
  onReconnectTab,
  onDuplicateTab,
  onNewTab,
  onLayoutChange,
  onToggleTheme,
  onOpenPalette,
  onToggleFullscreen,
  drag,
  onTabPointerDown,
}: HeaderProps) {
  const insertAt = drag?.target?.kind === "tab" ? drag.target.index : null;
  const indicator = (side: "left" | "right") => (
    <span
      className={`pointer-events-none absolute inset-y-0.5 w-0.5 rounded-full bg-nex-primary shadow-[0_0_6px] shadow-nex-primary ${
        side === "left" ? "-left-[3px]" : "-right-[3px]"
      }`}
      aria-hidden
    />
  );
  const [menu, setMenu] = useState<{ x: number; y: number; sessionId: string } | null>(null);
  const menuTab = menu ? tabs.find((t) => t.sessionId === menu.sessionId) : undefined;
  const menuItems: ContextMenuEntry[] = menuTab
    ? [
        { label: "Duplicate", icon: Copy, shortcut: "Ctrl+Shift+D", onSelect: () => onDuplicateTab(menuTab.sessionId) },
        {
          label: "Reconnect",
          icon: RefreshCw,
          disabled: !(menuTab.status === "error" || menuTab.status === "disconnected" || menuTab.unresponsive),
          onSelect: () => onReconnectTab(menuTab.sessionId),
        },
        "separator",
        { label: "Close", icon: X, shortcut: "Ctrl+Shift+W", danger: true, onSelect: () => onCloseTab(menuTab.sessionId) },
      ]
    : [];

  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-nex-border bg-nex-sidebar px-2">
      <button
        type="button"
        onClick={onHome}
        aria-label="Home"
        title="Home"
        className={`${iconBtn} ${homeActive ? "bg-nex-card text-nex-text" : ""}`}
      >
        <Home className="h-4 w-4" />
      </button>

      <motion.div
        layoutScroll
        className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
        role="tablist"
        data-tab-strip
      >
        {/* popLayout: a closing tab leaves the row at once, so its neighbours slide over while it fades. */}
        <AnimatePresence mode="popLayout" initial={false}>
        {tabs.map((tab, index) => {
          const active = terminalVisible && tab.sessionId === activeTabId;
          const slot = panes.indexOf(tab.sessionId);
          const onScreen = terminalVisible && slot !== -1;
          const failed = tab.status === "error" || tab.status === "disconnected";
          return (
            <motion.div
              key={tab.sessionId}
              layout="position"
              initial={{ opacity: 0, y: -4, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.12 } }}
              transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
              role="tab"
              aria-selected={active}
              data-tab-index={index}
              onPointerDown={(e) => onTabPointerDown(e, tab.sessionId, tab.title)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, sessionId: tab.sessionId });
              }}
              className={`group relative flex shrink-0 items-center gap-2 rounded-md py-1 pl-2.5 pr-1 text-xs transition-colors ${
                drag?.sessionId === tab.sessionId ? "opacity-40" : ""
              } ${
                active
                  ? "bg-nex-primary/10 text-nex-text shadow-sm ring-1 ring-nex-primary/30"
                  : "text-nex-muted hover:bg-nex-card/60 hover:text-nex-text"
              }`}
            >
              {/* The current tab: a short accent line along its bottom edge. */}
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-nex-primary"
                />
              )}
              {insertAt === index && indicator("left")}
              {insertAt === tabs.length && index === tabs.length - 1 && indicator("right")}
              <button
                type="button"
                onClick={() => onSelectTab(tab.sessionId)}
                // Shakes once when the session fails.
                className={`flex max-w-[180px] items-center gap-2 ${failed ? "animate-shake" : ""}`}
                title={`${tab.username}@${tab.host}${tab.unresponsive ? " · not responding" : ""}`}
              >
                <span
                  // Keyed by status so the dot remounts on change: a ring ripples out when it connects.
                  key={tab.unresponsive ? "unresponsive" : tab.status}
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    tab.status === "connected" && !tab.unresponsive
                      ? "connect-ping bg-nex-success"
                      : failed
                        ? "bg-nex-error"
                        : "animate-pulse bg-nex-warning"
                  }`}
                />
                <span className="truncate font-medium">{tab.title}</span>
                {onScreen && panes.length > 1 && (
                  <span
                    className="rounded bg-nex-sidebar px-1 font-mono text-[11px] text-nex-muted ring-1 ring-nex-border"
                    title={`Shown in pane ${slot + 1}`}
                  >
                    {slot + 1}
                  </span>
                )}
              </button>
              {failed && (
                <button
                  type="button"
                  data-no-drag
                  onClick={() => onReconnectTab(tab.sessionId)}
                  aria-label={`Reconnect ${tab.title}`}
                  title="Reconnect"
                  className="rounded p-0.5 hover:text-nex-accent"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                data-no-drag
                onClick={() => onCloseTab(tab.sessionId)}
                aria-label={`Close ${tab.title}`}
                title="Close (Ctrl+Shift+W)"
                className="rounded p-0.5 opacity-60 hover:bg-nex-sidebar hover:text-nex-error hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
        </AnimatePresence>
        <motion.button
          layout="position"
          transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
          type="button"
          onClick={onNewTab}
          aria-label="New connection"
          title="Quick Connect (Ctrl+Shift+T)"
          // transition-colors: Motion owns `transform` here, so CSS must not transition it.
          className={`${iconBtn} transition-colors`}
        >
          <Plus className="h-4 w-4" />
        </motion.button>
      </motion.div>

      <div className="flex shrink-0 items-center gap-0.5">
        {terminalVisible && (
          <>
            <div
              className="flex items-center gap-0.5 rounded-md bg-nex-bg/60 p-0.5 ring-1 ring-nex-border"
              role="radiogroup"
              aria-label="Pane layout"
            >
              {LAYOUTS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={layout === id}
                  aria-label={label}
                  title={layout === id && id !== "single" ? `${label}: click again for a single pane` : label}
                  // Clicking the split layout you're already in goes back to a single pane.
                  onClick={() => onLayoutChange(layout === id && id !== "single" ? "single" : id)}
                  className={`rounded p-1 transition ${
                    layout === id
                      ? "bg-nex-card text-nex-primary shadow-sm ring-1 ring-nex-border"
                      : "text-nex-muted hover:text-nex-text"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
            {layout !== "single" && (
              <button
                type="button"
                onClick={onToggleBroadcast}
                aria-label={broadcast ? "Stop typing in all panes" : "Type in all panes at once"}
                aria-pressed={broadcast}
                title="Type in all panes at once (Ctrl+Shift+B)"
                className={`${iconBtn} ml-1 ${
                  broadcast ? "bg-nex-warning/20 text-nex-warning ring-1 ring-nex-warning/40 hover:bg-nex-warning/30 hover:text-nex-warning" : ""
                }`}
              >
                <Radio className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMonitor}
              aria-label={monitorOpen ? "Hide server monitor" : "Show server monitor"}
              aria-pressed={monitorOpen}
              title="Server monitor (Ctrl+Shift+M)"
              className={`${iconBtn} ml-1 ${monitorOpen ? "bg-nex-card text-nex-primary" : ""}`}
            >
              <Activity className="h-4 w-4" />
            </button>
            <span className="mx-1 h-4 w-px bg-nex-border" />
          </>
        )}
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Command palette"
          title="Search servers, commands and actions (Ctrl+K, or Ctrl+Shift+K in a terminal)"
          className={iconBtn}
        >
          <Search className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
          className={iconBtn}
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
          title={isFullscreen ? "Exit full screen (F11 / Ctrl+Shift+Enter)" : "Full screen (F11 / Ctrl+Shift+Enter)"}
          className={iconBtn}
        >
          {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        </button>
      </div>
      {menu && menuTab && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}
    </header>
  );
}
