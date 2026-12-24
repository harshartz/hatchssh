import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Search } from "lucide-react";

export interface PaletteItem {
  id: string;
  group: string;
  label: string;
  detail?: string;
  icon: LucideIcon;
  shortcut?: string;
  /** Extra words to find it by. */
  keywords?: string;
  run: () => void;
}

const MAX_RESULTS = 60;

/** Items containing every word of the query; label matches come first, then the original order. */
export function filterPalette(items: PaletteItem[], query: string): PaletteItem[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  const score = (item: PaletteItem): number => {
    const label = item.label.toLowerCase();
    const all = `${label} ${item.detail ?? ""} ${item.group} ${item.keywords ?? ""}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return -1;
    if (label.startsWith(words[0])) return 0;
    return words.every((w) => label.includes(w)) ? 1 : 2;
  };
  return items
    .map((item, i) => ({ item, i, s: score(item) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.item);
}

interface CommandPaletteProps {
  items: PaletteItem[];
  initialQuery?: string;
  onClose: () => void;
}

/** One search box for servers, open sessions, snippets, commands and app actions. */
export function CommandPalette({ items, initialQuery = "", onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const results = useMemo(() => filterPalette(items, query).slice(0, MAX_RESULTS), [items, query]);

  useEffect(() => {
    // Hand focus back (usually to the terminal) when the palette closes.
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      // Unless the chosen action has already put it somewhere else, such as a dialog.
      if (!document.activeElement || document.activeElement === document.body) previous?.focus?.();
    };
  }, []);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = (step: number) => {
      e.preventDefault();
      setSelected((i) => (results.length ? (i + step + results.length) % results.length : 0));
    };
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") move(1);
    else if (e.key === "ArrowUp") move(-1);
    else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[selected]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        className="w-full max-w-xl animate-pop-in overflow-hidden rounded-xl border border-nex-border bg-nex-card shadow-2xl"
      >
        <div className="flex items-center gap-2.5 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-nex-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search servers, commands and actions"
            aria-label="Search servers, commands and actions"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={results[selected] ? `palette-${results[selected].id}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-sm text-nex-text outline-none placeholder:text-nex-muted"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        {results.length === 0 ? (
          <p className="border-t border-nex-border px-4 py-4 text-xs text-nex-muted">Nothing matches “{query.trim()}”.</p>
        ) : (
          <ul ref={listRef} id="palette-results" role="listbox" className="max-h-[52vh] overflow-y-auto border-t border-nex-border py-1.5">
            {results.map((item, i) => {
              const Icon = item.icon;
              return (
                <li key={item.id} role="presentation">
                  {item.group !== results[i - 1]?.group && (
                    <div className="px-4 pb-1 pt-2 text-[11px] font-semibold text-nex-muted">{item.group}</div>
                  )}
                  <div
                    id={`palette-${item.id}`}
                    role="option"
                    aria-selected={i === selected}
                    onMouseMove={() => setSelected(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(item);
                    }}
                    className={`mx-1.5 flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-nex-text ${
                      i === selected ? "bg-nex-primary/15" : ""
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${i === selected ? "text-nex-primary" : "text-nex-muted"}`} />
                    <span className="shrink-0 truncate font-medium">{item.label}</span>
                    {item.detail && <span className="min-w-0 truncate font-mono text-xs text-nex-muted">{item.detail}</span>}
                    {item.shortcut && <kbd className="ml-auto shrink-0 pl-2 font-mono text-[11px] text-nex-muted">{item.shortcut}</kbd>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
