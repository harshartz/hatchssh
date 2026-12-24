import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SettingsView } from "./SettingsView";
import type { AppSettings } from "@/types/nexssh";

const settings = {
  theme: "dark", accentColor: "#5865F2", terminalFontFamily: "monospace", terminalFontSize: 14, terminalScrollback: 1000,
  terminalCopyOnSelect: false, defaultSshPort: 22, defaultTimeoutSecs: 15, defaultKeepAliveSecs: 30, requireMasterPassword: false,
} as AppSettings;
afterEach(cleanup);

it("shows one topic at a time and keeps edits when switching", () => {
  const no = vi.fn();
  render(
    <SettingsView
      settings={settings} vaultStatus={{ initialized: false, unlocked: false, secretCount: 0 }} knownHosts={[]}
      onSave={no} onSetTheme={no} onUnlockVault={no} onLockVault={no} onExportBackup={no} onImportBackup={no}
      onDeleteKnownHost={no} onImportSshConfig={no}
    />
  );
  const topics = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  expect(topics()).toEqual(["Appearance"]);
  for (const name of ["Terminal", "Smart features", "Connections", "Password vault", "Backup", "Known hosts"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(topics()).toEqual([name]);
  }
  fireEvent.click(screen.getByRole("button", { name: "Connections" }));
  fireEvent.change(screen.getByLabelText("Default port"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Backup" }));
  // The bad value is on another topic: say which, and don't lose it.
  expect(screen.getByText("Fix the highlighted values in Connections to save.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Connections" }));
  expect(screen.getByLabelText("Default port")).toHaveValue(0);
});
