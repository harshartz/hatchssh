import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = {
  loadLearnedCommands: vi.fn(),
  saveLearnedCommands: vi.fn(),
  clearLearnedCommands: vi.fn(),
};
vi.mock("@/lib/tauri", () => ({ api, isTauriRuntime: () => true }));

const DAY = 24 * 60 * 60 * 1000;

describe("learned commands and backup state", () => {
  let store: Record<string, string>;
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    // A plain object with the methods on its prototype, so Object.keys() lists the entries.
    store = Object.create({
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
    }) as Record<string, string>;
    vi.stubGlobal("localStorage", store);
    api.loadLearnedCommands.mockReset().mockResolvedValue(null);
    api.saveLearnedCommands.mockReset().mockResolvedValue(undefined);
    api.clearLearnedCommands.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const saved = () => JSON.parse(api.saveLearnedCommands.mock.lastCall![0]);

  it("moves unencrypted commands from earlier versions, then removes them", async () => {
    store["nexssh.commands.me@a"] = JSON.stringify(["docker ps", "uptime"]);
    const h = await import("./commandHistory");
    await h.loadCommandHistory();
    expect(saved()["me@a"].map((e: [string]) => e[0])).toEqual(["docker ps", "uptime"]);
    expect(Object.keys(store)).toEqual([]);
    expect(h.suggestCommand("me@a", "dock")).toBe("docker ps");
  });

  it("never overwrites stored commands it could not read", async () => {
    store["nexssh.commands.me@a"] = JSON.stringify(["docker ps"]);
    api.loadLearnedCommands.mockRejectedValue(new Error("no key"));
    const h = await import("./commandHistory");
    await h.loadCommandHistory();
    h.recordCommand("me@a", "uptime");
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.saveLearnedCommands).not.toHaveBeenCalled();
    expect(h.isCommandHistorySaved()).toBe(false);
    expect(Object.keys(store)).toHaveLength(1);
    expect(h.suggestCommand("me@a", "upt")).toBe("uptime");
    // The vault is unlocked later: what was run meanwhile joins what was stored.
    api.loadLearnedCommands.mockResolvedValue(JSON.stringify({ "me@a": [["ls -la", Date.now()]] }));
    await h.loadCommandHistory();
    expect(saved()["me@a"].map((e: [string]) => e[0]).sort()).toEqual(["docker ps", "ls -la", "uptime"]);
  });

  it("forgets commands not used for 90 days", async () => {
    const list = [["old one", Date.now() - 91 * DAY], ["new one", Date.now() - 5 * DAY]];
    api.loadLearnedCommands.mockResolvedValue(JSON.stringify({ "me@a": list }));
    const h = await import("./commandHistory");
    await h.loadCommandHistory();
    expect(h.suggestCommand("me@a", "old")).toBeNull();
    expect(h.suggestCommand("me@a", "new")).toBe("new one");
  });

  it("restores workspaces, switches and commands from a backup", async () => {
    const h = await import("./commandHistory");
    const prefs = await import("./prefs");
    const { collectClientState, restoreClientState } = await import("./clientState");
    const { loadWorkspaces } = await import("./workspaces");
    await h.loadCommandHistory();
    h.recordCommand("me@a", "docker ps");
    prefs.setSmart("suggestions", false);
    const workspace = { id: "1", name: "Mine", layout: "single", panes: ["c1"], others: [] };
    store["nexssh.workspaces"] = JSON.stringify([workspace]);
    const backup = JSON.parse(JSON.stringify(collectClientState()));

    delete store["nexssh.workspaces"];
    prefs.setSmart("suggestions", true);
    await h.clearCommandHistory();
    expect(h.suggestCommand("me@a", "dock")).toBeNull();
    restoreClientState(backup);
    expect(loadWorkspaces()).toEqual([workspace]);
    expect(prefs.isSmartOn("suggestions")).toBe(false);
    expect(h.suggestCommand("me@a", "dock")).toBe("docker ps");
    // Backups from before this was included, or damaged ones.
    for (const bad of [null, undefined, "x", { workspaces: 3, smart: [], commands: { a: "b" } }]) restoreClientState(bad);
    expect(loadWorkspaces()).toEqual([workspace]);
  });
});
