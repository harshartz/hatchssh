import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import {
  ChevronRight,
  FolderInput,
  FolderPlus,
  Play,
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
import { ContextMenu, type ContextMenuEntry } from "@/components/common/ContextMenu";
import { bucketByGroup } from "@/lib/groups";
import { matchesConnection } from "@/lib/sessions";
import type { ConnectionProfile, NavSection, ServerGroup } from "@/types/nexssh";

const COLLAPSED_KEY = "nexssh.collapsedGroups";

function loadCollapsed(): Set<string> {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

interface SidebarProps {
  connections: ConnectionProfile[];
  groups: ServerGroup[];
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
  onNewGroup: () => void;
  onEditGroup: (group: ServerGroup) => void;
  onDeleteGroup: (group: ServerGroup) => void;
  onMoveToGroup: (profile: ConnectionProfile, groupId: string | null) => void;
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

export function Sidebar({
  connections,
  groups,
  openConnectionIds,
  activeSection,
  onSelectSection,
  onConnect,
  onQuickConnect,
  onNewSession,
  onEdit,
  onDelete,
  onToggleFavorite,
  onNewGroup,
  onEditGroup,
  onDeleteGroup,
  onMoveToGroup,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  // The session just favourited, so its star can pop (cleared after the animation).
  const [poppedStar, setPoppedStar] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuEntry[] } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
    } catch {
      // Storage unavailable: collapse state just won't persist.
    }
  }, [collapsed]);

  const searching = query.trim() !== "";

  const { favorites, buckets, ungrouped, matchCount } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (q ? connections.filter((c) => matchesConnection(c, q)) : connections)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    const split = bucketByGroup(groups, list);
    return {
      favorites: list.filter((c) => c.isFavorite),
      // While searching, hide groups with no hits so results stay compact.
      buckets: q ? split.buckets.filter((b) => b.connections.length > 0) : split.buckets,
      ungrouped: split.ungrouped,
      matchCount: list.length,
    };
  }, [connections, groups, query]);

  const toggleGroup = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openItemMenu = (e: React.MouseEvent, c: ConnectionProfile) => {
    e.preventDefault();
    const moves: ContextMenuEntry[] = groups
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((g) => g.id !== c.groupId)
      .map((g) => ({
        label: `Move to ${g.name}`,
        icon: FolderInput,
        onSelect: () => onMoveToGroup(c, g.id),
      }));
    if (c.groupId) {
      moves.push({ label: "Remove from group", icon: FolderInput, onSelect: () => onMoveToGroup(c, null) });
    }
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "Connect", icon: Play, onSelect: () => onConnect(c) },
        { label: "Edit", icon: Pencil, onSelect: () => onEdit(c) },
        {
          label: c.isFavorite ? "Remove from favorites" : "Add to favorites",
          icon: Star,
          onSelect: () => onToggleFavorite(c.id),
        },
        ...(moves.length ? (["separator", ...moves] as ContextMenuEntry[]) : []),
        "separator",
        { label: "New group…", icon: FolderPlus, onSelect: onNewGroup },
        "separator",
        { label: "Delete", icon: Trash2, danger: true, onSelect: () => onDelete(c.id) },
      ],
    });
  };

  const openGroupMenu = (e: React.MouseEvent, g: ServerGroup) => {
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "Rename / recolor", icon: Pencil, onSelect: () => onEditGroup(g) },
        { label: "New group…", icon: FolderPlus, onSelect: onNewGroup },
        "separator",
        { label: "Delete group", icon: Trash2, danger: true, onSelect: () => onDeleteGroup(g) },
      ],
    });
  };

  const renderItem = (c: ConnectionProfile) => {
    const open = openConnectionIds.has(c.id);
    return (
      <li key={c.id} className="group relative animate-row-in">
        <button
          type="button"
          data-session-card
          onClick={() => onConnect(c)}
          onContextMenu={(e) => openItemMenu(e, c)}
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
            <span className="block truncate font-mono text-[12px] text-nex-muted">
              {c.username}@{c.host}
            </span>
          </span>
        </button>
        <div className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-nex-card pl-1 group-focus-within:flex group-hover:flex">
          <button
            type="button"
            onClick={() => {
              if (!c.isFavorite) {
                setPoppedStar(c.id);
                window.setTimeout(() => setPoppedStar((id) => (id === c.id ? null : id)), 600);
              }
              onToggleFavorite(c.id);
            }}
            aria-label={c.isFavorite ? `Unfavorite ${c.name}` : `Favorite ${c.name}`}
            className="relative rounded p-1 text-nex-muted hover:text-nex-warning"
          >
            {poppedStar === c.id && <span className="star-burst" aria-hidden="true" />}
            <Star
              className={`h-3.5 w-3.5 ${c.isFavorite ? "fill-nex-warning text-nex-warning" : ""} ${
                poppedStar === c.id ? "star-pop" : ""
              }`}
            />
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
    <div className="px-2.5 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wider text-nex-muted/80">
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
          <span className="text-[16px] font-bold tracking-wide text-nex-text">
            Hatch
          </span>
        </button>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onNewGroup}
            aria-label="New group"
            title="New group"
            className="rounded-lg p-1.5 text-nex-muted transition hover:bg-nex-card hover:text-nex-text"
          >
            <FolderPlus className="h-4 w-4" />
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
        ) : matchCount === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-nex-muted">No sessions match “{query}”.</p>
        ) : (
          <>
            {favorites.length > 0 && (
              <>
                {sectionLabel("Favorites")}
                <ul>{favorites.map(renderItem)}</ul>
              </>
            )}
            {buckets.length > 0 && sectionLabel("Groups")}
            {buckets.map(({ group: g, connections: members }) => {
              const isOpen = searching || !collapsed.has(g.id);
              return (
                <div key={g.id} className="mb-0.5">
                  <div className="group relative">
                    <button
                      type="button"
                      onClick={() => toggleGroup(g.id)}
                      onContextMenu={(e) => openGroupMenu(e, g)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-nex-card"
                    >
                      <ChevronRight
                        className={`h-3.5 w-3.5 shrink-0 text-nex-muted transition-transform ${
                          isOpen ? "rotate-90" : ""
                        }`}
                      />
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: g.color }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-nex-text">
                        {g.name}
                      </span>
                      <span className="rounded-full bg-nex-card px-1.5 text-[11px] tabular-nums text-nex-muted group-hover:invisible">
                        {members.length}
                      </span>
                    </button>
                    <div className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-nex-card pl-1 group-focus-within:flex group-hover:flex">
                      <button
                        type="button"
                        onClick={() => onEditGroup(g)}
                        aria-label={`Edit group ${g.name}`}
                        className="rounded p-1 text-nex-muted hover:text-nex-text"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGroup(g)}
                        aria-label={`Delete group ${g.name}`}
                        className="rounded p-1 text-nex-muted hover:text-nex-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul
                      key="members"
                      className="ml-[15px] overflow-hidden border-l pl-1.5"
                      style={{ borderColor: `${g.color}55` }}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {members.length === 0 ? (
                        <li className="px-2.5 py-1.5 text-[12px] italic text-nex-muted/80">
                          Empty — right-click a session to move it here
                        </li>
                      ) : (
                        members.map(renderItem)
                      )}
                    </motion.ul>
                  )}
                  </AnimatePresence>
                </div>
              );
            })}
            {ungrouped.length > 0 && (
              <>
                {sectionLabel(
                  buckets.length > 0 ? `Ungrouped · ${ungrouped.length}` : `Sessions · ${ungrouped.length}`
                )}
                <ul>{ungrouped.map(renderItem)}</ul>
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
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </aside>
  );
}
