/**
 * Split-pane layout model for the terminal workspace.
 *
 * Each pane slot shows at most one session, and a session is shown in at most one
 * pane (one xterm instance per SSH session). Up to four panes (2x2).
 */

export type PaneLayout = "single" | "columns" | "rows" | "three" | "grid";

export interface PaneState {
  layout: PaneLayout;
  /** Session id shown in each slot, or null for an empty pane. */
  panes: (string | null)[];
  focused: number;
}

export const PANE_COUNT: Record<PaneLayout, number> = {
  single: 1,
  columns: 2,
  rows: 2,
  three: 3,
  grid: 4,
};

/** CSS grid placement for each slot of a layout. */
export const PANE_GRID: Record<
  PaneLayout,
  { cols: number; rows: number; cells: { column: string; row: string }[] }
> = {
  single: { cols: 1, rows: 1, cells: [{ column: "1", row: "1" }] },
  columns: {
    cols: 2,
    rows: 1,
    cells: [
      { column: "1", row: "1" },
      { column: "2", row: "1" },
    ],
  },
  rows: {
    cols: 1,
    rows: 2,
    cells: [
      { column: "1", row: "1" },
      { column: "1", row: "2" },
    ],
  },
  three: {
    cols: 2,
    rows: 2,
    cells: [
      { column: "1", row: "1 / span 2" },
      { column: "2", row: "1" },
      { column: "2", row: "2" },
    ],
  },
  grid: {
    cols: 2,
    rows: 2,
    cells: [
      { column: "1", row: "1" },
      { column: "2", row: "1" },
      { column: "1", row: "2" },
      { column: "2", row: "2" },
    ],
  },
};

export const INITIAL_PANES: PaneState = { layout: "single", panes: [null], focused: 0 };

export function activeSession(state: PaneState): string | null {
  return state.panes[state.focused] ?? null;
}

/**
 * Switch layout, keeping current assignments. New slots are filled with open
 * sessions that are not on screen yet, so splitting immediately shows work.
 */
export function setLayout(state: PaneState, layout: PaneLayout, tabIds: string[]): PaneState {
  const count = PANE_COUNT[layout];
  // Keep the focused session on screen when shrinking.
  const ordered =
    state.focused < count
      ? state.panes
      : [state.panes[state.focused], ...state.panes.filter((_, i) => i !== state.focused)];
  const panes = ordered.slice(0, count);
  while (panes.length < count) panes.push(null);

  const hidden = tabIds.filter((id) => !panes.includes(id));
  for (let i = 0; i < panes.length && hidden.length > 0; i++) {
    if (panes[i] === null) panes[i] = hidden.shift() ?? null;
  }
  return { layout, panes, focused: Math.min(state.focused < count ? state.focused : 0, count - 1) };
}

/** Show a session: focus its pane if already visible, otherwise put it in the focused pane. */
export function showSession(state: PaneState, sessionId: string): PaneState {
  const at = state.panes.indexOf(sessionId);
  if (at !== -1) return { ...state, focused: at };
  return placeSession(state, sessionId, state.focused);
}

/** Put a session into a specific pane (swapping it out of any other pane). */
export function placeSession(state: PaneState, sessionId: string, slot: number): PaneState {
  const target = Math.max(0, Math.min(slot, state.panes.length - 1));
  const panes = state.panes.map((id) => (id === sessionId ? null : id));
  panes[target] = sessionId;
  return { ...state, panes, focused: target };
}

/**
 * Place a newly opened session: into `slot` when given, otherwise the focused
 * pane if empty, then the first empty pane, then the focused pane.
 */
export function addSession(state: PaneState, sessionId: string, slot?: number): PaneState {
  if (slot !== undefined) return placeSession(state, sessionId, slot);
  if (state.panes[state.focused] === null) return placeSession(state, sessionId, state.focused);
  const empty = state.panes.indexOf(null);
  return placeSession(state, sessionId, empty !== -1 ? empty : state.focused);
}

/** A session reconnected under a new id: it keeps its pane. */
export function replaceSession(state: PaneState, oldId: string, newId: string): PaneState {
  return { ...state, panes: state.panes.map((id) => (id === oldId ? newId : id)) };
}

/** Remove a closed session, backfilling its pane with an off-screen session if any. */
export function removeSession(state: PaneState, sessionId: string, remainingTabIds: string[]): PaneState {
  const hidden = remainingTabIds.filter((id) => !state.panes.includes(id));
  const panes = state.panes.map((id) => (id === sessionId ? (hidden.pop() ?? null) : id));
  return { ...state, panes };
}

export function focusPane(state: PaneState, slot: number): PaneState {
  if (slot < 0 || slot >= state.panes.length || slot === state.focused) return state;
  return { ...state, focused: slot };
}

/**
 * Drag a session into a pane. If the session was already on screen, the pane's
 * previous occupant swaps into the slot it left; otherwise that occupant goes
 * off screen (its tab stays open). The target pane gets focus.
 */
export function moveSessionToPane(state: PaneState, sessionId: string, slot: number): PaneState {
  if (slot < 0 || slot >= state.panes.length) return state;
  const from = state.panes.indexOf(sessionId);
  const panes = state.panes.slice();
  const displaced = panes[slot];
  panes[slot] = sessionId;
  if (from !== -1 && from !== slot) panes[from] = displaced;
  return { ...state, panes, focused: slot };
}

/**
 * Move an item to an insertion point. `toIndex` counts gaps in the original
 * list: 0 is before the first item, `items.length` after the last.
 */
export function moveItem<T>(items: T[], from: number, toIndex: number): T[] {
  if (from < 0 || from >= items.length) return items;
  const insertAt = Math.max(0, Math.min(items.length, toIndex)) - (toIndex > from ? 1 : 0);
  if (insertAt === from) return items;
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(insertAt, 0, item);
  return next;
}
