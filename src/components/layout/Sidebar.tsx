import { useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  FileCode2,
  FolderSync,
  History,
  KeyRound,
  Network,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  TerminalSquare,
  Trash2,
  Zap,
} from "lucide-react";
import { Logo } from "./Logo";
import type { ConnectionProfile, NavSection } from "@/types/nexssh";

interface SidebarProps {
  connections: ConnectionProfile[];
  /** Connection ids that currently have an open terminal tab. */
  openConnectionIds: Set<string>;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onConnect: (profile: ConnectionProfile) => void;
  onQuickConnect: () => void;
  onNewSession: () => void;
  onEdit: (profile: ConnectionProfile) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}

const TOOLS: { id: NavSection; label: string; icon: LucideIcon }[] = [
  { id: "sftp", label: "SFTP Manager", icon: FolderSync },
  { id: "keys", label: "SSH Keys", icon: KeyRound },
  { id: "tunnels", label: "Port Forwarding", icon: Network },
  { id: "commands", label: "Command Library", icon: TerminalSquare },
  { id: "snippets", label: "Snippets", icon: FileCode2 },
  { id: "history", label: "Session History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

function matches(c: ConnectionProfile, q: string) {
  return (
    c.name.toLowerCase().includes(q) ||
    c.host.toLowerCase().includes(q) ||
    c.username.toLowerCase().includes(q) ||
    c.tags.some((t) => t.toLowerCase().includes(q))
  );
}

export function Sidebar({
  connections,
  openConnectionIds,
  activeSection,
  onSelectSection,
  onConnect,
  onQuickConnect,
  onNewSession,
  onEdit,
  onDelete,
  onToggleFavorite,
}: SidebarProps) {
  const [query, setQuery] = useState("");

  const { favorites, others } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (q ? connections.filter((c) => matches(c, q)) : connections)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      favorites: list.filter((c) => c.isFavorite),
      others: list.filter((c) => !c.isFavorite),
    };
  }, [connections, query]);

  const renderItem = (c: ConnectionProfile) => {
    const open = openConnectionIds.has(c.id);
    return (
      <li key={c.id} className="group relative">
        <button
          type="button"
          onClick={() => onConnect(c)}
          title={`Connect to ${c.username}@${c.host}:${c.port}`}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-nex-card"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              open
                ? "bg-nex-accent"
                : c.lastStatus === "online"
                  ? "bg-nex-success"
                  : c.lastStatus === "offline"
                    ? "bg-nex-error"
                    : "bg-nex-muted/40"
            }`}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-nex-text">{c.name}</span>
            <span className="block truncate font-mono text-[11px] text-nex-muted">
              {c.username}@{c.host}
            </span>
          </span>
        </button>
        <div className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-nex-card pl-1 group-focus-within:flex group-hover:flex">
          <button
            type="button"
            onClick={() => onToggleFavorite(c.id)}
            aria-label={c.isFavorite ? `Unfavorite ${c.name}` : `Favorite ${c.name}`}
            className="rounded p-1 text-nex-muted hover:text-nex-warning"
          >
            <Star className={`h-3.5 w-3.5 ${c.isFavorite ? "fill-nex-warning text-nex-warning" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => onEdit(c)}
            aria-label={`Edit ${c.name}`}
            className="rounded p-1 text-nex-muted hover:text-nex-text"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(c.id)}
            aria-label={`Delete ${c.name}`}
            className="rounded p-1 text-nex-muted hover:text-nex-error"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </li>
    );
  };

  const sectionLabel = (text: string) => (
    <div className="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-nex-muted/80">
      {text}
    </div>
  );

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-nex-border bg-nex-sidebar">
      <div className="flex items-center justify-between px-4 pb-3 pt-4">
        <button
          type="button"
          onClick={() => onSelectSection("home")}
          className="flex items-center gap-2.5"
          aria-label="Home"
        >
          <Logo className="h-7 w-7" />
          <span className="text-[15px] font-bold tracking-wide text-nex-text">
            NEX<span className="text-nex-accent">SSH</span>
          </span>
        </button>
        <button
          type="button"
          onClick={onNewSession}
          aria-label="New session"
          title="New saved session"
          className="rounded-lg p-1.5 text-nex-muted transition hover:bg-nex-card hover:text-nex-text"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2 px-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-nex-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sessions"
            aria-label="Search sessions"
            className="w-full rounded-lg border border-nex-border bg-nex-bg py-1.5 pl-8 pr-3 text-sm text-nex-text placeholder:text-nex-muted/70 focus:border-nex-primary focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={onQuickConnect}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-nex-primary py-2 text-sm font-semibold text-white transition hover:bg-nex-primary/90"
        >
          <Zap className="h-4 w-4" />
          Quick Connect
        </button>
      </div>

      <nav className="mt-1 flex-1 overflow-y-auto px-2 pb-2" aria-label="Saved sessions">
        {connections.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs leading-relaxed text-nex-muted">
            No saved sessions yet.
            <br />
            Use Quick Connect and tick “Save this session”.
          </p>
        ) : favorites.length + others.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-nex-muted">No sessions match “{query}”.</p>
        ) : (
          <>
            {favorites.length > 0 && (
              <>
                {sectionLabel("Favorites")}
                <ul>{favorites.map(renderItem)}</ul>
              </>
            )}
            {others.length > 0 && (
              <>
                {sectionLabel(favorites.length > 0 ? "Sessions" : `Sessions · ${others.length}`)}
                <ul>{others.map(renderItem)}</ul>
              </>
            )}
          </>
        )}
      </nav>

      <div
        className="flex items-center justify-between border-t border-nex-border px-3 py-2"
        role="toolbar"
        aria-label="Tools"
      >
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelectSection(id)}
            aria-label={label}
            title={label}
            className={`rounded-lg p-2 transition ${
              activeSection === id
                ? "bg-nex-primary/15 text-nex-primary"
                : "text-nex-muted hover:bg-nex-card hover:text-nex-text"
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
    </aside>
  );
}
