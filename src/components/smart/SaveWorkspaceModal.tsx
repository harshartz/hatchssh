import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { Dialog } from "./Dialog";

interface SaveWorkspaceModalProps {
  /** Open sessions that will be saved, and one-off ones that can't be. */
  savedCount: number;
  skippedCount: number;
  existingNames: string[];
  onSave: (name: string) => void;
  onClose: () => void;
}

export function SaveWorkspaceModal({ savedCount, skippedCount, existingNames, onSave, onClose }: SaveWorkspaceModalProps) {
  const [name, setName] = useState("");
  const replaces = existingNames.some((n) => n.toLowerCase() === name.trim().toLowerCase());
  return (
    <Dialog
      title="Save workspace"
      icon={LayoutGrid}
      submitLabel={replaces ? "Replace" : "Save workspace"}
      submitDisabled={!name.trim()}
      onSubmit={() => {
        onSave(name.trim());
        onClose();
      }}
      onClose={onClose}
    >
      <label htmlFor="workspace-name" className="mb-1.5 block text-xs font-medium text-nex-muted">
        Name
      </label>
      <input
        id="workspace-name"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Production web servers"
        className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-sm text-nex-text focus:border-nex-primary focus:outline-none"
      />
      <p className="mt-3 text-xs leading-relaxed text-nex-muted">
        Saves {savedCount} {savedCount === 1 ? "server" : "servers"} and the pane layout.
        {skippedCount > 0 &&
          ` ${skippedCount} Quick Connect ${skippedCount === 1 ? "session is" : "sessions are"} left out because ${skippedCount === 1 ? "it isn't" : "they aren't"} saved.`}
        {replaces && " A workspace with this name already exists and will be replaced."}
      </p>
    </Dialog>
  );
}
