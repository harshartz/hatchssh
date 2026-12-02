import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Server,
  Star,
  FolderTree,
  KeyRound,
  FolderSync,
  Network,
  TerminalSquare,
  FileCode2,
  History,
  Settings,
  Terminal,
} from "lucide-react";
import type { NavSection } from "@/types/nexssh";

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  activeSessionCount: number;
  connectionCount: number;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

export function Sidebar({
  activeSection,
  onSelect,
  activeSessionCount,
  connectionCount,
}: SidebarProps) {
  const navItems: NavItem[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "connections", label: "All Connections", icon: Server, badge: connectionCount },
    { id: "favorites", label: "Favorites", icon: Star },
    { id: "groups", label: "Server Groups", icon: FolderTree },
    { id: "terminal", label: "Terminals", icon: Terminal, badge: activeSessionCount },
    { id: "keys", label: "SSH Keys", icon: KeyRound },
    { id: "sftp", label: "SFTP Manager", icon: FolderSync },
    { id: "tunnels", label: "Port Forwarding", icon: Network },
    { id: "commands", label: "Command Library", icon: TerminalSquare },
    { id: "snippets", label: "Snippets", icon: FileCode2 },
    { id: "history", label: "Session History", icon: History },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-nex-border bg-nex-sidebar">
      <div className="flex items-center gap-3 border-b border-nex-border px-4 py-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-nex-accent/20 via-nex-primary/20 to-nex-secondary/20 ring-1 ring-nex-primary/40">
          <svg viewBox="0 0 64 64" className="h-7 w-7" fill="none">
            <path
              d="M32 6L54 19V45L32 58L10 45V19L32 6Z"
              stroke="#00C2FF"
              strokeWidth="4"
              fill="#151F35"
            />
            <path
              d="M21 25L30 32L21 39M33 39H43"
              stroke="#F8FAFC"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div>
          <div className="text-base font-bold tracking-wider text-nex-text">
            NEX<span className="text-nex-accent">SSH</span>
          </div>
          <div className="text-[11px] text-nex-muted">One Gateway. All Servers.</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label="Primary Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-nex-primary/15 text-nex-text ring-1 ring-nex-primary/40"
                  : "text-nex-muted hover:bg-nex-card/70 hover:text-nex-text"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`h-4 w-4 ${isActive ? "text-nex-accent" : "text-nex-muted"}`}
                />
                {item.label}
              </span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="rounded-full bg-nex-card px-2 py-0.5 text-xs font-semibold text-nex-accent ring-1 ring-nex-border">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-nex-border px-4 py-3 text-xs text-nex-muted">
        <div className="flex items-center justify-between">
          <span>Keyring Security</span>
          <span className="inline-flex items-center gap-1 text-nex-success">
            <span className="h-2 w-2 rounded-full bg-nex-success" />
            Enforced
          </span>
        </div>
      </div>
    </aside>
  );
}
