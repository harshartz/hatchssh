import { describe, expect, it } from "vitest";
import type { ServerStats } from "@/types/nexssh";
import {
  computeRates,
  formatBytes,
  formatUptime,
  memoryPercent,
  pushHistory,
  usageLevel,
} from "./monitor";

const base: ServerStats = {
  hostname: "h",
  kernel: "k",
  os: "o",
  uptimeSecs: 0,
  cpuCount: 2,
  cpuTotal: 1000,
  cpuIdle: 800,
  load: [0, 0, 0],
  memTotalKb: 1000,
  memAvailableKb: 250,
  swapTotalKb: 0,
  swapFreeKb: 0,
  netRxBytes: 10_000,
  netTxBytes: 5_000,
  disks: [],
  processes: [],
  sampledAtMs: 1_000,
};

describe("monitor math", () => {
  it("has no rates for the first sample", () => {
    expect(computeRates(null, base)).toEqual({ cpuPercent: null, rxBytesPerSec: null, txBytesPerSec: null });
  });

  it("derives CPU and network rates from two samples", () => {
    const next = { ...base, cpuTotal: 1200, cpuIdle: 850, netRxBytes: 14_000, netTxBytes: 6_000, sampledAtMs: 3_000 };
    expect(computeRates(base, next)).toEqual({ cpuPercent: 75, rxBytesPerSec: 2000, txBytesPerSec: 500 });
  });

  it("treats counter resets as unknown", () => {
    const next = { ...base, netRxBytes: 10, sampledAtMs: 3_000 };
    expect(computeRates(base, next).rxBytesPerSec).toBeNull();
  });

  it("computes memory usage and levels", () => {
    expect(memoryPercent(base)).toBe(75);
    expect(usageLevel(79)).toBe("ok");
    expect(usageLevel(85)).toBe("high");
    expect(usageLevel(95)).toBe("critical");
  });

  it("formats bytes and uptime", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatUptime(93784)).toBe("1d 2h");
    expect(formatUptime(3700)).toBe("1h 1m");
  });

  it("keeps a bounded history", () => {
    expect(pushHistory([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
    expect(pushHistory([1], 2, 3)).toEqual([1, 2]);
  });
});
