import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TunnelsView } from "./TunnelsView";
import { SshKeysView } from "./SshKeysView";
import type { ConnectionProfile, SshKeyRecord, TunnelProfile } from "@/types/nexssh";

const connections = [{ id: "c1", name: "web", host: "10.0.0.1", username: "me" }] as ConnectionProfile[];
const tunnel: TunnelProfile = {
  id: "t1", connectionId: "c1", name: "Postgres", forwardingType: "local", localHost: "127.0.0.1", localPort: 5433,
  remoteHost: "db", remotePort: 5432, autoStart: false, isActive: false, status: "stopped", message: null,
};
afterEach(cleanup);

describe("TunnelsView", () => {
  const show = (t: Partial<TunnelProfile>) => {
    const props = {
      onSaveTunnel: vi.fn().mockResolvedValue(undefined), onDeleteTunnel: vi.fn(),
      onStartTunnel: vi.fn().mockResolvedValue(undefined), onStopTunnel: vi.fn().mockResolvedValue(undefined),
    };
    render(<TunnelsView tunnels={[{ ...tunnel, ...t }]} connections={connections} {...props} />);
    return props;
  };

  it("starts a stopped tunnel and stops a running one", () => {
    const p = show({});
    fireEvent.click(screen.getByRole("button", { name: "Start Postgres" }));
    expect(p.onStartTunnel).toHaveBeenCalledWith("t1");
    cleanup();
    const q = show({ status: "reconnecting", isActive: true, message: "Connection lost" });
    expect(screen.getByText("Connection lost")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop Postgres" }));
    expect(q.onStopTunnel).toHaveBeenCalledWith("t1");
  });

  it("saves whether it starts with the session", async () => {
    const p = show({});
    fireEvent.click(screen.getByTitle("Edit tunnel"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Start when I connect to this server" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Tunnel" }));
    await waitFor(() => expect(p.onSaveTunnel).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", autoStart: true })));
  });
});

describe("SshKeysView", () => {
  const key = { id: "k1", name: "Laptop", algorithm: "ed25519", fingerprint: "SHA256:x", publicKey: "ssh-ed25519 A", description: "", hasPassphrase: false, createdAt: "" } as SshKeyRecord;

  it("creates a key and adds one to a server, showing why it failed", async () => {
    const onGenerateKey = vi.fn().mockResolvedValue(undefined);
    const onInstallKey = vi.fn().mockRejectedValueOnce(new Error("refused")).mockResolvedValue(undefined);
    render(
      <SshKeysView keys={[key]} connections={connections} onSaveKey={vi.fn()} onDeleteKey={vi.fn()} onGenerateKey={onGenerateKey} onInstallKey={onInstallKey} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Create Key" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Work " } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(onGenerateKey).toHaveBeenCalledWith(expect.objectContaining({ name: "Work", algorithm: "ed25519" })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Add to Server" }));
    fireEvent.change(screen.getByLabelText("Server"), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    expect(await screen.findByText("refused")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onInstallKey).toHaveBeenLastCalledWith(key, connections[0], true);
  });
});
