import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ServerStats, TerminalTab } from "@/types/nexssh";

const getServerStats = vi.fn();
vi.mock("@/lib/tauri", () => ({ api: { getServerStats: (id: string) => getServerStats(id) } }));

const { MonitorPanel } = await import("./MonitorPanel");

function stats(hostname: string): ServerStats {
  return {
    hostname,
    kernel: "6.8",
    os: "Ubuntu 24.04",
    uptimeSecs: 3600,
    cpuCount: 4,
    cpuTotal: 1000,
    cpuIdle: 500,
    load: [0.5, 0.4, 0.3],
    memTotalKb: 1000,
    memAvailableKb: 250,
    swapTotalKb: 0,
    swapFreeKb: 0,
    netRxBytes: 0,
    netTxBytes: 0,
    disks: [],
    processes: [],
    sampledAtMs: 0,
  };
}

function tab(id: string, host: string): TerminalTab {
  return { sessionId: id, connectionId: id, title: host, host, username: "root", status: "connected" };
}

afterEach(() => {
  cleanup();
  getServerStats.mockReset();
});

describe("MonitorPanel", () => {
  it("monitors every server in a split view at once", async () => {
    getServerStats.mockImplementation(async (id: string) => stats(id === "a" ? "web-1" : "db-1"));
    render(
      <MonitorPanel
        tabs={[tab("a", "10.0.0.1"), tab("b", "10.0.0.2")]}
        focusedId="a"
        onFocusSession={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(await screen.findByText("web-1")).toBeTruthy();
    expect(await screen.findByText("db-1")).toBeTruthy();
    expect(screen.getByText("2 servers in split view")).toBeTruthy();
    expect(getServerStats).toHaveBeenCalledWith("a");
    expect(getServerStats).toHaveBeenCalledWith("b");
  });

  it("focuses a server's pane when its card is clicked, and opens its details", async () => {
    getServerStats.mockImplementation(async (id: string) => stats(id === "a" ? "web-1" : "db-1"));
    const onFocusSession = vi.fn();
    render(
      <MonitorPanel
        tabs={[tab("a", "10.0.0.1"), tab("b", "10.0.0.2")]}
        focusedId="a"
        onFocusSession={onFocusSession}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(await screen.findByText("db-1"));
    expect(onFocusSession).toHaveBeenCalledWith("b");

    fireEvent.click(screen.getByRole("button", { name: "Details for 10.0.0.2" }));
    expect(await screen.findByText("Ubuntu 24.04")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All servers" }));
    expect(screen.getByText("2 servers in split view")).toBeTruthy();
  });

  it("shows one server in detail when there is a single pane", async () => {
    getServerStats.mockResolvedValue(stats("web-1"));
    render(<MonitorPanel tabs={[tab("a", "10.0.0.1")]} focusedId="a" onFocusSession={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText("web-1")).toBeTruthy();
    expect(screen.getByText("Ubuntu 24.04")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "All servers" })).toBeNull();
  });
});
