import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Star } from "lucide-react";
import { rankConnections } from "@/lib/sessions";
import type { ConnectionProfile } from "@/types/nexssh";

const MAX_RESULTS = 8;

interface SessionSearchProps {
  connections: ConnectionProfile[];
  /** Connection ids that already have an open terminal tab. */
  openConnectionIds: Set<string>;
  /** `forceNew` opens another session even if one is already open. */
  onConnect: (profile: ConnectionProfile, forceNew: boolean) => void;
  onClose: () => void;
}

/** Compact saved-session finder pinned to the top centre (opened with Ctrl+F in full screen). */
export function SessionSearch({ connections, openConnectionIds, onConnect, onClose }: SessionSearchProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const results = useMemo(
    () => rankConnections(connections, query).slice(0, MAX_RESULTS),
    [connections, query]
  );

  useEffect(() => {
    // Hand focus back (usually to the terminal) when the finder closes.
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => setSelected(0), [query]);

  useEffect(() => {
    listRef.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const choose = (profile: ConnectionProfile | undefined, forceNew: boolean) => {
    if (!profile) return;
    onClose();
    onConnect(profile, forceNew);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Ctrl+F (close) and other app shortcuts bubble up to the App-level handler.
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key.toLowerCase() === "n")) {
      e.preventDefault();
      setSelected((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key.toLowerCase() === "p")) {
      e.preventDefault();
      setSelected((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[selected], e.shiftKey);
    }
  };

  return (
    // Centred with flexbox, not a translate: the pop-in animation owns `transform`.
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-3"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label="Find a saved session"
        className="w-full max-w-md animate-pop-in overflow-hidden rounded-xl border border-nex-border bg-nex-card shadow-2xl"
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-nex-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search saved sessions…"
            aria-label="Search saved sessions"
            aria-controls="session-search-results"
            aria-activedescendant={results[selected] ? `session-search-${results[selected].id}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-sm text-nex-text outline-none placeholder:text-nex-muted"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd className="shrink-0 rounded bg-nex-sidebar px-1.5 font-mono text-[11px] text-nex-muted ring-1 ring-nex-border">
            Esc
          </kbd>
        </div>

        {connections.length === 0 ? (
          <p className="border-t border-nex-border px-3 py-3 text-xs text-nex-muted">No saved sessions yet.</p>
        ) : results.length === 0 ? (
          <p className="border-t border-nex-border px-3 py-3 text-xs text-nex-muted">
            No sessions match “{query.trim()}”.
          </p>
        ) : (
          <ul
            ref={listRef}
            id="session-search-results"
            role="listbox"
            className="max-h-80 overflow-y-auto border-t border-nex-border py-1"
          >
            {results.map((c, i) => {
              const open = openConnectionIds.has(c.id);
              return (
                <li
                  key={c.id}
                  id={`session-search-${c.id}`}
                  data-session-card
                  // Results cascade in; later ones skip the delay so long lists never feel slow.
                  style={{ animationDelay: `${Math.min(i, 8) * 18}ms` }}
                  role="option"
                  aria-selected={i === selected}
                  onMouseMove={() => setSelected(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(c, e.shiftKey);
                  }}
                  className={`mx-1 flex animate-row-in cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                    i === selected ? "bg-nex-primary/15 text-nex-text" : "text-nex-text/90"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${open ? "bg-nex-success" : "bg-nex-border"}`}
                    title={open ? "Open" : undefined}
                  />
                  <span className="truncate font-medium">{c.name}</span>
                  {c.isFavorite && <Star className="h-3 w-3 shrink-0 fill-nex-warning text-nex-warning" />}
                  <span className="ml-auto truncate pl-2 font-mono text-xs text-nex-muted">
                    {c.username}@{c.host}
                    {c.port !== 22 ? `:${c.port}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex gap-3 border-t border-nex-border bg-nex-sidebar/60 px-3 py-1.5 text-[11px] text-nex-muted">
          <span>
            <kbd className="font-mono">↑↓</kbd> select
          </span>
          <span>
            <kbd className="font-mono">Enter</kbd> connect
          </span>
          <span>
            <kbd className="font-mono">Shift+Enter</kbd> new session
          </span>
        </div>
      </div>
    </div>
  );
}
