import { describe, expect, it } from "vitest";
import {
  moveItem,
  moveSessionToPane,
  INITIAL_PANES,
  activeSession,
  addSession,
  placeSession,
  removeSession,
  setLayout,
  showSession,
  type PaneState,
} from "./paneLayout";

const grid = (panes: (string | null)[], focused = 0): PaneState => ({ layout: "grid", panes, focused });

describe("paneLayout", () => {
  it("fills empty panes with new sessions before replacing the focused one", () => {
    let s = setLayout(INITIAL_PANES, "grid", []);
    expect(s.panes).toEqual([null, null, null, null]);
    for (const id of ["a", "b", "c", "d"]) s = addSession(s, id);
    expect(s.panes).toEqual(["a", "b", "c", "d"]);
    expect(activeSession(s)).toBe("d");
    // All four panes busy: a fifth session replaces the focused pane, never a fifth pane.
    s = addSession(s, "e");
    expect(s.panes).toEqual(["a", "b", "c", "e"]);
  });

  it("places a session into an explicit pane", () => {
    const s = addSession(grid(["a", null, null, null]), "b", 2);
    expect(s.panes).toEqual(["a", null, "b", null]);
    expect(s.focused).toBe(2);
  });

  it("splitting shows already-open sessions in the new panes", () => {
    const s = setLayout({ layout: "single", panes: ["a"], focused: 0 }, "grid", ["a", "b", "c"]);
    expect(s.panes).toEqual(["a", "b", "c", null]);
  });

  it("shrinking keeps the focused session on screen", () => {
    const s = setLayout(grid(["a", "b", "c", "d"], 3), "single", ["a", "b", "c", "d"]);
    expect(s.panes).toEqual(["d"]);
    expect(s.focused).toBe(0);
  });

  it("never shows one session in two panes", () => {
    const s = placeSession(grid(["a", "b", null, null]), "a", 3);
    expect(s.panes).toEqual([null, "b", null, "a"]);
    expect(showSession(s, "b").focused).toBe(1);
  });

  it("backfills a closed pane with an off-screen session", () => {
    const s = removeSession({ layout: "columns", panes: ["a", "b"], focused: 0 }, "a", ["b", "c"]);
    expect(s.panes).toEqual(["c", "b"]);
    const empty = removeSession({ layout: "columns", panes: ["a", "b"], focused: 0 }, "a", ["b"]);
    expect(empty.panes).toEqual([null, "b"]);
  });
});

describe("moveSessionToPane", () => {
  const base = { layout: "grid" as const, panes: ["a", "b", null, "c"], focused: 0 };

  it("swaps two on-screen sessions", () => {
    expect(moveSessionToPane(base, "a", 3)).toEqual({ ...base, panes: ["c", "b", null, "a"], focused: 3 });
  });

  it("moves into an empty pane, leaving the old one empty", () => {
    expect(moveSessionToPane(base, "b", 2).panes).toEqual(["a", null, "b", "c"]);
  });

  it("brings an off-screen session in, pushing the occupant off screen", () => {
    expect(moveSessionToPane(base, "z", 1).panes).toEqual(["a", "z", null, "c"]);
  });

  it("ignores out-of-range slots", () => {
    expect(moveSessionToPane(base, "a", 9)).toBe(base);
  });
});

describe("moveItem", () => {
  const list = ["a", "b", "c", "d"];
  it("moves forward and backward by insertion point", () => {
    expect(moveItem(list, 0, 2)).toEqual(["b", "a", "c", "d"]);
    expect(moveItem(list, 0, 4)).toEqual(["b", "c", "d", "a"]);
    expect(moveItem(list, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(list, 2, 1)).toEqual(["a", "c", "b", "d"]);
  });
  it("returns the same list when nothing moves", () => {
    expect(moveItem(list, 1, 1)).toBe(list);
    expect(moveItem(list, 1, 2)).toBe(list);
  });
});
