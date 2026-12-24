import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCommandHistory, looksSecret, recordCommand, suggestCommand } from "./commandHistory";
import { findOutput, searchTerms } from "./links";
import { retryDelayMs, worthRetrying } from "./reconnect";
import { AlertTracker, predictFull } from "./serverAlerts";
import { describeServer, serverCommands } from "./serverCommands";
import { captureWorkspace } from "./workspaces";
import { withJumpHosts } from "@/components/smart/ImportSshConfigModal";
import { filterPalette, type PaletteItem } from "@/components/smart/CommandPalette";
import type { ImportHost, ServerStats, TerminalTab } from "@/types/nexssh";

describe("command history", () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
      removeItem: (k: string) => void stored.delete(k),
    });
    clearCommandHistory();
  });
  afterEach(() => {
    clearCommandHistory();
    vi.unstubAllGlobals();
  });

  it("suggests the latest matching command of that server only", () => {
    recordCommand("me@a", "docker ps");
    recordCommand("me@a", "docker logs web");
    expect(suggestCommand("me@a", "docker ")).toBe("docker logs web");
    expect(suggestCommand("me@a", "docker p")).toBe("docker ps");
    expect(suggestCommand("me@a", "docker ps")).toBeNull();
    expect(suggestCommand("me@a", "d")).toBeNull();
    expect(suggestCommand("me@b", "docker")).toBeNull();
  });

  it("keeps secrets and hidden commands out", () => {
    for (const c of [
      "export DB_PASSWORD=abc",
      "mysql -u root -pS3cret shop",
      "curl -u me:pw https://x.io",
      "curl -H 'Authorization: Bearer abc'",
      "git clone https://me:tok@git.io/x",
      "deploy --token abc",
      "export GITHUB_TOKEN=x",
      "sshpass -p abc ssh web",
    ]) {
      expect(looksSecret(c), c).toBe(true);
      recordCommand("me@a", c);
      expect(suggestCommand("me@a", c.slice(0, -1))).toBeNull();
    }
    recordCommand("me@a", " hidden command");
    expect(suggestCommand("me@a", "hidden")).toBeNull();
    for (const c of ["docker run -p 80:80 web", "ls -la", "mysql -u root shop"]) expect(looksSecret(c), c).toBe(false);
  });
});

describe("clickable output", () => {
  const kinds = (line: string) => findOutput(line).map((m) => `${m.kind}:${m.text}`);
  it("finds addresses, paths and errors", () => {
    expect(kinds("from 10.0.0.5:22 port")).toEqual(["ip:10.0.0.5"]);
    expect(kinds("cat: /etc/shadow: Permission denied")).toEqual(["path:/etc/shadow", "error:Permission denied"]);
    expect(kinds('open "~/app/config.yml"')).toEqual(["path:~/app/config.yml"]);
    expect(kinds("nginx: [emerg] in /etc/nginx/nginx.conf:12")).toEqual(["path:/etc/nginx/nginx.conf"]);
  });
  it("leaves versions, URLs and ordinary words alone", () => {
    expect(kinds("v1.2.3.4.5 and 999.1.1.1")).toEqual([]);
    expect(kinds("see https://example.com/a/b and/or w/o")).toEqual([]);
    expect(kinds("errors.log 0 terrors")).toEqual([]);
  });
  it("strips private details before a web search", () => {
    const q = searchTerms("2026-12-23T10:00:00 me@web nginx[81234]: bind() to 10.0.0.5:80 failed (98: Address already in use) /srv/client/x");
    expect(q).toContain("Address already in use");
    expect(q).not.toMatch(/10\.0|me@web|client|2026|81234/);
  });
});

describe("reconnecting", () => {
  it("waits longer each time, up to a limit", () => {
    expect([1, 2, 3, 6, 20].map(retryDelayMs)).toEqual([1000, 2000, 5000, 30000, 30000]);
  });
  it("doesn't retry refused logins", () => {
    expect(worthRetrying("SSH operation error: Authentication failed: invalid username or password.")).toBe(false);
    expect(worthRetrying("SSH operation error: Host key verification rejected or timed out.")).toBe(false);
    expect(worthRetrying("SSH operation error: Connection to the server was lost.")).toBe(true);
    expect(worthRetrying("SSH operation error: TCP connection to vault.example.com:22 failed: refused")).toBe(true);
  });
});

describe("server alerts", () => {
  const MIN = 60_000;
  const sample = (min: number, o: { cpu?: number; mem?: number; disk?: number } = {}): ServerStats =>
    ({
      cpuTotal: min * 1000,
      cpuIdle: min * 1000 * (1 - (o.cpu ?? 10) / 100),
      memTotalKb: 100,
      memAvailableKb: 100 - (o.mem ?? 10),
      netRxBytes: 0,
      netTxBytes: 0,
      disks: [{ filesystem: "x", mount: "/", totalKb: 1000, usedKb: o.disk ?? 100 }],
      processes: [{ pid: 1, user: "me", cpu: 99, mem: 50, command: "node" }],
      sampledAtMs: min * MIN,
    }) as unknown as ServerStats;

  it("waits for sustained CPU load and reports it once", () => {
    const t = new AlertTracker();
    const got = [1, 2, 3, 4, 5, 6].map((m) => t.add(sample(m, { cpu: 95 })).length);
    expect(got).toEqual([0, 0, 0, 1, 0, 0]);
  });

  it("fires again only after the value has clearly dropped", () => {
    const t = new AlertTracker();
    const titles = [92, 89, 92, 80, 92].map((disk, m) => t.add(sample(m, { disk: disk * 10 })).map((a) => a.title));
    expect(titles).toEqual([["/ is 92% full"], [], [], [], ["/ is 92% full"]]);
  });

  it("predicts a full disk only from a steady climb", () => {
    const pts = (f: (i: number) => number) => Array.from({ length: 7 }, (_, i) => ({ at: i * 5 * MIN, usedKb: f(i) }));
    // 10 KB every 5 minutes with 400 KB left: 200 minutes.
    expect(predictFull(pts((i) => 540 + i * 10), 1000)).toBeCloseTo(200 * MIN, -3);
    expect(predictFull(pts(() => 500), 1000)).toBeNull();
    expect(predictFull(pts((i) => (i === 6 ? 700 : 500)), 1000)).toBeNull();
    // Too far ahead for half an hour of watching.
    expect(predictFull(pts((i) => 500 + i * 0.1), 1000)).toBeNull();
    expect(predictFull(pts((i) => 500 + i * 10).slice(0, 3), 1000)).toBeNull();
  });
});

describe("servers, workspaces and import", () => {
  it("describes a server and offers matching commands", () => {
    const info = { osId: "ubuntu", osName: "Ubuntu 24.04.1 LTS", tools: ["docker", "apt", "git"] };
    expect(describeServer(info)).toBe("Ubuntu 24.04 · Docker");
    expect(serverCommands(info).map((c) => c.command)).toEqual(expect.arrayContaining(["docker ps", "apt list --upgradable"]));
  });

  it("saves panes by server and leaves out one-off sessions", () => {
    const tab = (sessionId: string, connectionId: string) => ({ sessionId, connectionId }) as TerminalTab;
    const w = captureWorkspace("x", [tab("1", "a"), tab("2", ""), tab("3", "b")], { layout: "columns", panes: ["1", "2"], focused: 0 });
    expect(w).toMatchObject({ layout: "columns", panes: ["a", null], others: ["b"] });
  });

  it("brings along jump hosts", () => {
    const h = (alias: string, proxyJump: string | null = null) => ({ alias, proxyJump }) as ImportHost;
    const hosts = [h("db", "Bastion"), h("bastion", "edge"), h("edge"), h("web")];
    expect([...withJumpHosts(new Set(["db"]), hosts)].sort()).toEqual(["bastion", "db", "edge"]);
  });

  it("finds palette items by any word, labels first", () => {
    const item = (label: string, detail = "") => ({ id: label, group: "g", label, detail }) as PaletteItem;
    const items = [item("Show logs", "docker logs"), item("Docker containers")];
    expect(filterPalette(items, "docker").map((i) => i.label)).toEqual(["Docker containers", "Show logs"]);
    expect(filterPalette(items, "logs show")).toHaveLength(1);
    expect(filterPalette(items, "zzz")).toEqual([]);
  });
});
