import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { App } from "./App";
import { HostKeyModal } from "@/components/security/HostKeyModal";
import { MasterPasswordModal } from "@/components/security/MasterPasswordModal";
import { parseHostInput } from "@/components/connections/QuickConnectForm";
import { ConfirmHost, confirmDialog } from "@/components/common/ConfirmDialog";

describe("ConfirmDialog", () => {
  it("resolves true on confirm and false on Escape", async () => {
    render(<ConfirmHost />);
    let first: Promise<boolean>;
    act(() => {
      first = confirmDialog({ title: "Close session?", message: "web is connected", confirmLabel: "Close session", danger: true });
    });
    const dialog = screen.getByRole("alertdialog", { name: "Close session?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close session" }));
    await expect(first!).resolves.toBe(true);

    let second: Promise<boolean>;
    act(() => {
      second = confirmDialog({ title: "Delete?" });
    });
    expect(screen.getByRole("alertdialog", { name: "Delete?" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await expect(second!).resolves.toBe(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("parseHostInput", () => {
  it("splits user, host, and port", () => {
    expect(parseHostInput("root@10.0.0.5:2222")).toEqual({ host: "10.0.0.5", username: "root", port: 2222 });
    expect(parseHostInput("example.com")).toEqual({ host: "example.com", username: undefined, port: undefined });
    expect(parseHostInput("me@[::1]:22")).toEqual({ host: "::1", username: "me", port: 22 });
    expect(parseHostInput("fe80::1")).toEqual({ host: "fe80::1", username: undefined, port: undefined });
  });
});

describe("Hatch Application Shell", () => {
  it("renders the session sidebar and home quick-connect screen", () => {
    render(<App />);
    expect(screen.getByRole("searchbox", { name: "Search sessions" })).toBeInTheDocument();
    expect(screen.getByText(/No saved sessions yet/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Connect to a server" })).toBeInTheDocument();
  });

  it("closes and reopens the sidebar, remembering the choice", async () => {
    // Newer Node versions shadow jsdom's localStorage with one that needs a file, so use our own.
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    });
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Close sidebar" }));
    await waitFor(() => expect(screen.queryByRole("searchbox", { name: "Search sessions" })).not.toBeInTheDocument());

    unmount();
    render(<App />);
    expect(screen.queryByRole("searchbox", { name: "Search sessions" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open sidebar" }));
    expect(screen.getByRole("searchbox", { name: "Search sessions" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "S", ctrlKey: true, shiftKey: true });
    expect(screen.getByRole("button", { name: "Open sidebar" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "S", ctrlKey: true, shiftKey: true });
    expect(screen.getByRole("button", { name: "Close sidebar" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("opens the command palette with Ctrl+K and runs the chosen action", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    const search = within(dialog).getByRole("combobox");
    fireEvent.change(search, { target: { value: "ssh keys" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(await screen.findByText("SSH Key Vault")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
  });

  it("validates the quick connect form and toggles Save & Connect", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Quick Connect$/i }));
    const dialog = screen.getByRole("dialog", { name: "Quick Connect" });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Connect$/ }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Enter a host or IP address.");

    // Save, Save & Connect and Connect are all offered; Save validates too.
    expect(within(dialog).getByRole("button", { name: /Save & Connect/ })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Save$/ }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Enter a host or IP address.");
  });

  it("reveals and hides the password with the eye button", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Quick Connect$/i }));
    const dialog = screen.getByRole("dialog", { name: "Quick Connect" });
    const field = dialog.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(field, { target: { value: "hunter2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show password" }));
    expect(field.type).toBe("text");
    expect(field.value).toBe("hunter2");
    fireEvent.click(within(dialog).getByRole("button", { name: "Hide password" }));
    expect(field.type).toBe("password");
  });

  it("switches to light mode by toggling the root class", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Switch to light mode/i }));
    expect(document.documentElement.classList.contains("light")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Switch to dark mode/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("opens the full New Session modal and validates required fields", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "New session" }));
    const heading = screen.getByText("New SSH Connection");
    const modal = heading.closest("div.rounded-2xl") as HTMLElement;
    expect(within(modal).getByRole("button", { name: /Save & Connect/ })).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole("button", { name: /^Save$/i }));
    expect(screen.getByText("Connection Name is required.")).toBeInTheDocument();
  });

  it("navigates across tool views from the sidebar toolbar", () => {
    render(<App />);
    const tools = screen.getByRole("toolbar", { name: "Tools" });

    fireEvent.click(within(tools).getByRole("button", { name: "SSH Keys" }));
    expect(screen.getByText("SSH Key Vault")).toBeInTheDocument();

    fireEvent.click(within(tools).getByRole("button", { name: "Port Forwarding" }));
    expect(screen.getByText("SSH Port Forwarding & SOCKS Tunnels")).toBeInTheDocument();

    fireEvent.click(within(tools).getByRole("button", { name: "Command Library" }));
    expect(screen.getByRole("heading", { name: "Command Library" })).toBeInTheDocument();

    fireEvent.click(within(tools).getByRole("button", { name: "Snippets" }));
    expect(screen.getByText("Shell Snippets")).toBeInTheDocument();

    fireEvent.click(within(tools).getByRole("button", { name: "Settings" }));
    expect(screen.getAllByRole("heading", { name: "Settings" }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Smart features" }));
    const guard = screen.getByRole("switch", { name: "Ask before dangerous commands" });
    expect(guard).toHaveAttribute("aria-checked", "true");
    fireEvent.click(guard);
    expect(guard).toHaveAttribute("aria-checked", "false");
    fireEvent.click(guard);
  });

  it("renders HostKeyModal MITM warning for changed fingerprints", () => {
    const onDecision = vi.fn();
    render(
      <HostKeyModal
        prompt={{
          requestId: "req-1",
          host: "10.0.1.5",
          port: 22,
          algorithm: "ssh-ed25519",
          fingerprint: "SHA256:newkey",
          status: "changed",
          previousFingerprint: "SHA256:oldkey",
        }}
        onDecision={onDecision}
      />
    );
    expect(screen.getByText(/REMOTE HOST IDENTIFICATION HAS CHANGED/i)).toBeInTheDocument();
    expect(screen.getByText(/Previous Fingerprint: SHA256:oldkey/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Reject & Abort/i }));
    expect(onDecision).toHaveBeenCalledWith(false);
  });

  it("validates MasterPasswordModal empty submission", () => {
    const onUnlock = vi.fn().mockResolvedValue(undefined);
    render(<MasterPasswordModal onUnlock={onUnlock} />);
    fireEvent.click(screen.getByRole("button", { name: /Unlock Hatch/i }));
    expect(screen.getByText("Master password is required.")).toBeInTheDocument();
    expect(onUnlock).not.toHaveBeenCalled();
  });
});
