import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Header } from "./Header";
import type { PaneLayout } from "@/lib/paneLayout";
import type { TerminalTab } from "@/types/nexssh";

function renderHeader(layout: PaneLayout, tabs: TerminalTab[] = []) {
  const onLayoutChange = vi.fn();
  render(
    <Header
      tabs={tabs}
      activeTabId={null}
      panes={[null]}
      terminalVisible
      homeActive={false}
      layout={layout}
      theme="dark"
      isFullscreen={false}
      monitorOpen={false}
      broadcast={false}
      onToggleBroadcast={vi.fn()}
      onToggleMonitor={vi.fn()}
      onHome={vi.fn()}
      onSelectTab={vi.fn()}
      onCloseTab={vi.fn()}
      onReconnectTab={vi.fn()}
      onDuplicateTab={vi.fn()}
      onNewTab={vi.fn()}
      onLayoutChange={onLayoutChange}
      onToggleTheme={vi.fn()}
      onOpenPalette={vi.fn()}
      onToggleFullscreen={vi.fn()}
      drag={null}
      onTabPointerDown={vi.fn()}
    />
  );
  return onLayoutChange;
}

describe("Header pane layout picker", () => {
  it("switches to the chosen layout", () => {
    const onLayoutChange = renderHeader("single");
    fireEvent.click(screen.getByRole("radio", { name: "Four panes (2×2)" }));
    expect(onLayoutChange).toHaveBeenCalledWith("grid");
  });

  it("goes back to a single pane when the active split layout is clicked again", () => {
    const onLayoutChange = renderHeader("grid");
    fireEvent.click(screen.getByRole("radio", { name: "Four panes (2×2)" }));
    expect(onLayoutChange).toHaveBeenCalledWith("single");
  });

  it("keeps a single pane when Single is clicked again", () => {
    const onLayoutChange = renderHeader("single");
    fireEvent.click(screen.getByRole("radio", { name: "Single pane" }));
    expect(onLayoutChange).toHaveBeenCalledWith("single");
  });
});

describe("Header tabs", () => {
  it("turns the dot amber, not green, while the server isn't responding", () => {
    const tab = { sessionId: "s1", connectionId: "c", title: "web", host: "h", username: "me", status: "connected" as const };
    const dot = () => screen.getByText("web").previousElementSibling!.className;
    renderHeader("single", [tab]);
    expect(dot()).toContain("bg-nex-success");
    cleanup();
    renderHeader("single", [{ ...tab, unresponsive: true }]);
    expect(dot()).toContain("bg-nex-warning");
    expect(dot()).not.toContain("bg-nex-success");
  });
});
