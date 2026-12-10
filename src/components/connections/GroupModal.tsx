import { useEffect, useRef, useState } from "react";
import { Check, FolderPlus, X } from "lucide-react";
import { GROUP_COLORS } from "@/lib/groups";
import type { ServerGroup } from "@/types/nexssh";

interface GroupModalProps {
  /** Group being edited; null creates a new one. */
  initial: ServerGroup | null;
  onClose: () => void;
  onSave: (name: string, color: string) => Promise<void>;
}

export function GroupModal({ initial, onClose, onSave }: GroupModalProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? GROUP_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the group a name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(name.trim(), color);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <form
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-nex-border bg-nex-card shadow-2xl"
        aria-label={initial ? "Edit group" : "New group"}
      >
        <div className="flex items-center justify-between border-b border-nex-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="h-5 w-5 text-nex-accent" />
            <h2 className="text-base font-bold text-nex-text">{initial ? "Edit group" : "New group"}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-nex-muted hover:text-nex-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="group-name" className="mb-1.5 block text-xs font-medium text-nex-muted">
              Name
            </label>
            <input
              id="group-name"
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Production"
              className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text focus:border-nex-primary focus:outline-none"
            />
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-medium text-nex-muted">Color</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Group color">
              {GROUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={c}
                  onClick={() => setColor(c)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-nex-card transition ${
                    color === c ? "ring-2 ring-nex-text" : "hover:scale-110"
                  }`}
                  style={{ backgroundColor: c }}
                >
                  {color === c && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-xs text-nex-error">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-nex-border px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-nex-border px-4 py-2 text-xs font-semibold text-nex-muted hover:text-nex-text"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-nex-primary px-4 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90 disabled:opacity-50"
          >
            {initial ? "Save" : "Create group"}
          </button>
        </div>
      </form>
    </div>
  );
}
