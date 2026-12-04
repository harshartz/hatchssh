import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { App } from "./App";
import { HostKeyModal } from "@/components/security/HostKeyModal";
import { MasterPasswordModal } from "@/components/security/MasterPasswordModal";

describe("NEXSSH Application Shell", () => {
  it("renders sidebar branding and dashboard metrics", () => {
    render(<App />);
    expect(screen.getByText(/One Gateway\. All Servers\./i)).toBeInTheDocument();
    expect(screen.getByText("Infrastructure Overview")).toBeInTheDocument();
    expect(screen.getByText("Total Servers")).toBeInTheDocument();
  });

  it("opens the New Connection modal and validates required fields", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /New Connection/i }));
    expect(screen.getByText("New SSH Connection")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    expect(screen.getByText("Connection Name is required.")).toBeInTheDocument();
  });

  it("navigates across Key Vault, Tunnels, Commands, Snippets, and Settings views", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /SSH Keys/i }));
    expect(screen.getByText("SSH Key Vault")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Port Forwarding/i }));
    expect(screen.getByText("SSH Port Forwarding & SOCKS Tunnels")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Command Library/i }));
    expect(screen.getByRole("heading", { name: "Command Library" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Snippets/i }));
    expect(screen.getByText("Shell Snippets")).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Primary Navigation" });
    fireEvent.click(within(nav).getByRole("button", { name: "Settings" }));
    expect(screen.getByText("Application Settings")).toBeInTheDocument();
    expect(screen.getByText(/Encrypted Workspace Backup/i)).toBeInTheDocument();
    expect(screen.getByText(/Trusted SSH Known Hosts/i)).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: /Unlock NEXSSH/i }));
    expect(screen.getByText("Master password is required.")).toBeInTheDocument();
    expect(onUnlock).not.toHaveBeenCalled();
  });
});
