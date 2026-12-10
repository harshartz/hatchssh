import { describe, expect, it } from "vitest";
import type { TerminalTab } from "@/types/nexssh";
import { broadcastTargets, isTerminalReport } from "./broadcast";

function tab(sessionId: string, status: TerminalTab["status"] = "connected"): TerminalTab {
  return { sessionId, connectionId: sessionId, title: sessionId, host: "h", username: "u", status };
}

describe("isTerminalReport", () => {
  it("flags replies xterm sends by itself", () => {
    for (const s of [
      "\x1b[?1;2c",
      "\x1b[>0;276;0c",
      "\x1b[0n",
      "\x1b[12;40R",
      "\x1b[I",
      "\x1b[O",
      "\x1b[<0;10;5M",
      "\x1b[<0;10;5m",
      "\x1b[M !!",
      "\x1b]11;rgb:0000/0000/0000\x07",
      "\x1b]10;rgb:ffff/ffff/ffff\x1b\\",
    ]) {
      expect(isTerminalReport(s), JSON.stringify(s)).toBe(true);
    }
  });

  it("lets typed keys and pastes through", () => {
    for (const s of ["l", "ls -la\r", "\r", "\x03", "\x1b[A", "\x1b[1;5C", "\x1b[3~", "\x1bOP", "\x1b[200~paste\x1b[201~"]) {
      expect(isTerminalReport(s), JSON.stringify(s)).toBe(false);
    }
  });
});

describe("broadcastTargets", () => {
  it("returns other connected, visible, opted-in panes", () => {
    const tabs = [tab("a"), tab("b"), tab("c", "error"), tab("d"), tab("hidden")];
    expect(broadcastTargets(["a", "b", "c", null, "d"], tabs, "a", new Set(["d"]))).toEqual(["b"]);
  });
});
