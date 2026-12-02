import {
  Search,
  Zap,
  Plus,
  Bell,
  Sun,
  Moon,
  Settings,
  Activity,
} from "lucide-react";

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onQuickConnect: () => void;
  onNewConnection: () => void;
  onOpenSettings: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  activeSessionCount: number;
  notificationCount: number;
}

export function Header({
  searchQuery,
  onSearchChange,
  onQuickConnect,
  onNewConnection,
  onOpenSettings,
  theme,
  onToggleTheme,
  activeSessionCount,
  notificationCount,
}: HeaderProps) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-nex-border bg-nex-sidebar/80 px-6 backdrop-blur">
      <div className="relative flex-1 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-nex-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search servers, groups, tags, or commands..."
          className="w-full rounded-lg border border-nex-border bg-nex-bg py-2 pl-10 pr-4 text-sm text-nex-text placeholder:text-nex-muted focus:border-nex-primary focus:outline-none"
        />
      </div>

      <div className="flex items-center gap-2.5">
        <div className="hidden items-center gap-2 rounded-lg border border-nex-border bg-nex-card px-3 py-1.5 text-xs text-nex-muted md:flex">
          <Activity
            className={`h-3.5 w-3.5 ${
              activeSessionCount > 0 ? "text-nex-success" : "text-nex-muted"
            }`}
          />
          <span>
            {activeSessionCount} active {activeSessionCount === 1 ? "session" : "sessions"}
          </span>
        </div>

        <button
          type="button"
          onClick={onQuickConnect}
          className="inline-flex items-center gap-2 rounded-lg border border-nex-border bg-nex-card px-3 py-2 text-xs font-semibold text-nex-text transition hover:border-nex-accent/60 hover:text-nex-accent"
        >
          <Zap className="h-3.5 w-3.5 text-nex-accent" />
          Quick Connect
        </button>

        <button
          type="button"
          onClick={onNewConnection}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-nex-primary/90"
        >
          <Plus className="h-3.5 w-3.5" />
          New Connection
        </button>

        <button
          type="button"
          title="Notifications"
          className="relative rounded-lg border border-nex-border bg-nex-card p-2 text-nex-muted transition hover:text-nex-text"
        >
          <Bell className="h-4 w-4" />
          {notificationCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-nex-secondary text-[10px] font-bold text-white">
              {notificationCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title="Toggle theme"
          className="rounded-lg border border-nex-border bg-nex-card p-2 text-nex-muted transition hover:text-nex-text"
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="rounded-lg border border-nex-border bg-nex-card p-2 text-nex-muted transition hover:text-nex-text"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
