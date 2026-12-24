import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAutoReconnect } from "./useAutoReconnect";
import type { TerminalTab } from "@/types/nexssh";

const tab = { sessionId: "s1", connectionId: "c", title: "web", host: "h", username: "me", status: "connected" } as TerminalTab;
const LOST = "SSH operation error: Connection to the server was lost.";

describe("useAutoReconnect", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(reachable = true) {
    const o = {
      tabs: [tab],
      setRetry: vi.fn(),
      isReachable: vi.fn().mockResolvedValue(reachable),
      reopen: vi.fn().mockResolvedValue(undefined),
      onReconnected: vi.fn(),
    };
    const { result, rerender } = renderHook(() => useAutoReconnect(o));
    return { o, hook: result.current, rerender };
  }
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("reopens a lost session and reports success", async () => {
    const { o, hook, rerender } = setup();
    hook.onStatus("s1", "connected");
    hook.onStatus("s1", "error", LOST);
    expect(o.setRetry).toHaveBeenLastCalledWith("s1", expect.objectContaining({ attempt: 1 }));
    await wait(1000);
    expect(o.reopen).toHaveBeenCalledTimes(1);
    o.tabs = [{ ...tab, sessionId: "s2", key: "s1" }];
    rerender();
    hook.onStatus("s2", "connected");
    expect(o.onReconnected).toHaveBeenCalledTimes(1);
    await wait(60_000);
    expect(o.reopen).toHaveBeenCalledTimes(1);
  });

  it("keeps waiting while the server is unreachable, and stops when told to", async () => {
    const { o, hook } = setup(false);
    hook.onStatus("s1", "connected");
    hook.onStatus("s1", "error", LOST);
    await wait(1000);
    await wait(2000);
    expect(o.isReachable).toHaveBeenCalledTimes(2);
    expect(o.reopen).not.toHaveBeenCalled();
    hook.cancel("s1");
    await wait(600_000);
    expect(o.isReachable).toHaveBeenCalledTimes(2);
  });

  it("keeps trying when a session that stopped answering is reopened by hand while still offline", async () => {
    const { o, hook, rerender } = setup(false);
    hook.onStatus("s1", "connected");
    hook.cancel("s1");
    o.tabs = [{ ...tab, sessionId: "s2", key: "s1" }];
    rerender();
    hook.onStatus("s2", "error", "SSH operation error: TCP connection to h:22 failed");
    expect(o.setRetry).toHaveBeenLastCalledWith("s1", expect.objectContaining({ attempt: 1 }));
  });

  it("gives up eventually", async () => {
    const { o, hook } = setup(false);
    hook.onStatus("s1", "connected");
    hook.onStatus("s1", "error", LOST);
    await wait(3_600_000);
    expect(o.isReachable.mock.calls.length).toBe(22);
    expect(o.setRetry).toHaveBeenLastCalledWith("s1", undefined);
  });

  it("leaves failed logins, normal exits and first-time failures alone", async () => {
    const { o, hook } = setup();
    hook.onStatus("s1", "error", LOST);
    hook.onStatus("s1", "connected");
    hook.onStatus("s1", "disconnected");
    hook.onStatus("s1", "connected");
    hook.onStatus("s1", "error", "SSH operation error: Authentication failed: invalid username or password.");
    await wait(600_000);
    expect(o.reopen).not.toHaveBeenCalled();
  });
});
