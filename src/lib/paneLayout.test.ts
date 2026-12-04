import { describe, expect, it } from "vitest";
import {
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
