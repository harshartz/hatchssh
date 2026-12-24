import {
  Activity,
  FileCode2,
  FileDown,
  FolderSync,
  History,
  KeyRound,
  LayoutGrid,
  Maximize,
  Network,
  PanelLeft,
  Plus,
  Radio,
  Server,
  Settings,
  SunMoon,
  TerminalSquare,
  Wrench,
  Zap,
} from "lucide-react";
import { serverCommands } from "@/lib/smart/serverCommands";
import { rankConnections } from "@/lib/sessions";
import type { Workspace } from "@/lib/smart/workspaces";
import type { CommandItem, ConnectionProfile, NavSection, ServerInfo, SnippetItem, TerminalTab } from "@/types/nexssh";
import type { PaletteItem } from "./CommandPalette";

export interface PaletteContext {
  connections: ConnectionProfile[];
  tabs: TerminalTab[];
  activeTab: TerminalTab | undefined;
  serverInfo: ServerInfo | undefined;
  snippets: SnippetItem[];
  commands: CommandItem[];
  workspaces: Workspace[];
  split: boolean;
  connect: (profile: ConnectionProfile) => void;
  selectTab: (sessionId: string) => void;
  /** Type at the active session's prompt without running it. */
  insert: (text: string) => void;
  openWorkspace: (workspace: Workspace) => void;
  saveWorkspace: () => void;
  importSshConfig: () => void;
  quickConnect: () => void;
  newSession: () => void;
  goTo: (section: NavSection) => void;
  toggleSidebar: () => void;
  toggleMonitor: () => void;
  toggleBroadcast: () => void;
  toggleTheme: () => void;
  toggleFullscreen: () => void;
  reportResults: () => void;
}

export function buildPalette(c: PaletteContext): PaletteItem[] {
  const oneLine = (text: string) => text.trim().split("\n")[0];
  const items: PaletteItem[] = c.tabs
    .filter((t) => t.sessionId !== c.activeTab?.sessionId)
    .map((t) => ({
      id: `tab-${t.sessionId}`,
      group: "Open sessions",
      label: t.title,
      detail: `${t.username}@${t.host}`,
      icon: TerminalSquare,
      run: () => c.selectTab(t.sessionId),
    }));
  for (const w of c.workspaces) {
    items.push({
      id: `workspace-${w.id}`,
      group: "Workspaces",
      label: w.name,
      detail: `${new Set([...w.panes, ...w.others].filter(Boolean)).size} servers`,
      icon: LayoutGrid,
      keywords: "open workspace",
      run: () => c.openWorkspace(w),
    });
  }
  for (const p of rankConnections(c.connections, "")) {
    items.push({
      id: `server-${p.id}`,
      group: "Servers",
      label: p.name,
      detail: `${p.username}@${p.host}`,
      icon: Server,
      keywords: `connect ${p.tags.join(" ")}`,
      run: () => c.connect(p),
    });
  }
  if (c.activeTab?.status === "connected") {
    if (c.serverInfo) {
      serverCommands(c.serverInfo).forEach((s, i) =>
        items.push({
          id: `suggested-${i}`,
          group: "Commands for this server",
          label: s.label,
          detail: s.command.trim(),
          icon: Wrench,
          keywords: s.topic,
          run: () => c.insert(s.command),
        })
      );
    }
    for (const s of c.commands) {
      items.push({
        id: `command-${s.id}`,
        group: "Command library",
        label: s.name,
        detail: oneLine(s.command),
        icon: TerminalSquare,
        keywords: s.category,
        run: () => c.insert(s.command),
      });
    }
    for (const s of c.snippets) {
      items.push({
        id: `snippet-${s.id}`,
        group: "Snippets",
        label: s.title,
        detail: oneLine(s.content),
        icon: FileCode2,
        keywords: s.category,
        run: () => c.insert(s.content),
      });
    }
  }

  const action = (id: string, label: string, icon: PaletteItem["icon"], run: () => void, extra: Partial<PaletteItem> = {}) =>
    items.push({ id: `action-${id}`, group: "Actions", label, icon, run, ...extra });
  action("quick", "Quick Connect", Zap, c.quickConnect, { shortcut: "Ctrl+Shift+T" });
  action("new", "New saved session", Plus, c.newSession);
  if (c.tabs.some((t) => t.connectionId)) {
    action("save-workspace", "Save workspace", LayoutGrid, c.saveWorkspace, { keywords: "layout panes" });
  }
  action("import", "Import from SSH config", FileDown, c.importSshConfig, { keywords: "~/.ssh/config" });
  if (c.activeTab?.status === "connected") {
    action("results", "Report command results in this session", Activity, c.reportResults, {
      keywords: "exit code shell integration success failed",
    });
  }
  if (c.tabs.length > 0) action("monitor", "Show or hide the server monitor", Activity, c.toggleMonitor, { shortcut: "Ctrl+Shift+M" });
  if (c.split) action("broadcast", "Type in all panes at once", Radio, c.toggleBroadcast, { shortcut: "Ctrl+Shift+B", keywords: "broadcast" });
  action("sidebar", "Show or hide the sidebar", PanelLeft, c.toggleSidebar, { shortcut: "Ctrl+Shift+S" });
  action("fullscreen", "Full screen", Maximize, c.toggleFullscreen, { shortcut: "F11" });
  action("theme", "Switch between light and dark", SunMoon, c.toggleTheme, { keywords: "theme colours" });

  const screens: [NavSection, string, PaletteItem["icon"]][] = [
    ["sftp", "SFTP Manager", FolderSync],
    ["keys", "SSH Keys", KeyRound],
    ["tunnels", "Port Forwarding", Network],
    ["commands", "Command Library", TerminalSquare],
    ["snippets", "Snippets", FileCode2],
    ["history", "Session History", History],
    ["settings", "Settings", Settings],
  ];
  for (const [section, label, icon] of screens) {
    items.push({ id: `go-${section}`, group: "Go to", label, icon, run: () => c.goTo(section) });
  }
  return items;
}
