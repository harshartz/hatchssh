import { useCallback, useState } from "react";
import { PANE_COUNT, type PaneLayout, type PaneState } from "@/lib/paneLayout";
import type { TerminalTab } from "@/types/nexssh";

/** A set of saved servers and how they are laid out, reopened together. */
export interface Workspace {
  id: string;
  name: string;
  layout: PaneLayout;
  /** Saved connection in each pane (null = empty). */
  panes: (string | null)[];
  /** Saved connections open in tabs that aren't in a pane. */
  others: string[];
}

const STORAGE_KEY = "nexssh.workspaces";

function isWorkspace(w: unknown): w is Workspace {
  const v = w as Workspace;
  return (
    typeof v?.id === "string" &&
    typeof v.name === "string" &&
    v.layout in PANE_COUNT &&
    Array.isArray(v.panes) &&
    v.panes.length === PANE_COUNT[v.layout] &&
    Array.isArray(v.others)
  );
}

export function loadWorkspaces(): Workspace[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isWorkspace) : [];
  } catch {
    return [];
  }
}

function storeWorkspaces(list: Workspace[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Storage unavailable: kept until the app restarts.
  }
}

/** Add workspaces from a backup; they replace ones with the same name. */
export function mergeWorkspaces(data: unknown): void {
  if (!Array.isArray(data)) return;
  const added = data.filter(isWorkspace);
  const names = new Set(added.map((w) => w.name.toLowerCase()));
  storeWorkspaces([...loadWorkspaces().filter((w) => !names.has(w.name.toLowerCase())), ...added]);
}

/** Describe what is open now. One-off Quick Connect sessions have nothing saved to reopen. */
export function captureWorkspace(name: string, tabs: TerminalTab[], state: PaneState): Workspace {
  const saved = (sessionId: string | null) => tabs.find((t) => t.sessionId === sessionId)?.connectionId || null;
  return {
    id: crypto.randomUUID(),
    name,
    layout: state.layout,
    panes: state.panes.map(saved),
    others: tabs.filter((t) => t.connectionId && !state.panes.includes(t.sessionId)).map((t) => t.connectionId),
  };
}

export function useWorkspaces() {
  const [workspaces, setWorkspaces] = useState(loadWorkspaces);
  const store = useCallback((change: (list: Workspace[]) => Workspace[]) => {
    setWorkspaces((prev) => {
      const next = change(prev);
      storeWorkspaces(next);
      return next;
    });
  }, []);
  /** Saving under an existing name replaces it. */
  const save = useCallback(
    (w: Workspace) => store((list) => [...list.filter((x) => x.name.toLowerCase() !== w.name.toLowerCase()), w]),
    [store]
  );
  const remove = useCallback((id: string) => store((list) => list.filter((w) => w.id !== id)), [store]);
  /** Read them again after a backup was restored. */
  const reload = useCallback(() => setWorkspaces(loadWorkspaces()), []);
  return { workspaces, save, remove, reload };
}
