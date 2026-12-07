import { useState } from "react";
import { Check, Copy, Edit2, FileCode2, Plus, Trash2, X } from "lucide-react";
import type { SnippetItem, UpsertSnippetPayload } from "@/types/nexssh";
import { confirmDialog } from "@/components/common/ConfirmDialog";

interface SnippetsViewProps {
  snippets: SnippetItem[];
  onSaveSnippet: (payload: UpsertSnippetPayload) => Promise<void>;
  onDeleteSnippet: (id: string) => Promise<void>;
}

export function SnippetsView({
  snippets,
  onSaveSnippet,
  onDeleteSnippet,
}: SnippetsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("GENERAL");
  const [content, setContent] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setEditingId(undefined);
    setTitle("");
    setCategory("GENERAL");
    setContent("");
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (snippet: SnippetItem) => {
    setEditingId(snippet.id);
    setTitle(snippet.title);
    setCategory(snippet.category);
    setContent(snippet.content);
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!title.trim() || !content.trim()) {
      setError("Title and snippet content are required.");
      return;
    }
    try {
      await onSaveSnippet({
        id: editingId,
        title: title.trim(),
        category: category.trim() || "GENERAL",
        content,
      });
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyContent = async (s: SnippetItem) => {
    await navigator.clipboard?.writeText(s.content).catch(() => undefined);
    setCopiedId(s.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-nex-text">Shell Snippets</h1>
          <p className="text-xs text-nex-muted">
            Store reusable multi-line scripts, diagnostics, and systemd/journald templates.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-nex-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-nex-primary/90"
        >
          <Plus className="h-4 w-4" />
          New Snippet
        </button>
      </div>

      {snippets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-nex-border bg-nex-card/40 p-12 text-center">
          <FileCode2 className="mx-auto mb-3 h-9 w-9 text-nex-accent" />
          <p className="text-sm font-semibold text-nex-text">No Saved Snippets</p>
          <p className="mt-1 text-xs text-nex-muted">
            Save multi-line shell snippets for quick clipboard copy or terminal paste.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {snippets.map((snip) => (
            <div key={snip.id} className="rounded-xl border border-nex-border bg-nex-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-nex-text">{snip.title}</span>
                <span className="rounded bg-nex-bg px-2 py-0.5 text-[12px] font-semibold text-nex-accent">
                  {snip.category}
                </span>
              </div>
              <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-nex-bg p-2.5 font-mono text-xs text-nex-text">
                {snip.content}
              </pre>
              <div className="mt-3 flex justify-end gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => void copyContent(snip)}
                  className="inline-flex items-center gap-1 rounded border border-nex-border px-2 py-1 text-[12px] text-nex-text hover:border-nex-accent"
                >
                  {copiedId === snip.id ? (
                    <Check className="h-3 w-3 text-nex-success" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedId === snip.id ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(snip)}
                  title="Edit snippet"
                  className="rounded p-1 text-nex-muted hover:bg-nex-bg hover:text-nex-text"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await confirmDialog({ title: "Delete snippet?", message: `"${snip.title}" will be permanently removed.`, confirmLabel: "Delete", danger: true })) {
                      void onDeleteSnippet(snip.id);
                    }
                  }}
                  title="Delete snippet"
                  className="rounded p-1 text-nex-muted hover:bg-nex-error/15 hover:text-nex-error"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="nex-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-nex-border bg-nex-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-nex-border px-6 py-4">
              <h2 className="text-base font-bold text-nex-text">
                {editingId ? "Edit Snippet" : "New Shell Snippet"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-nex-muted hover:text-nex-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-6 text-xs">
              {error && (
                <div className="rounded-lg border border-nex-error/40 bg-nex-error/10 px-3 py-2 text-nex-error">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-nex-muted">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Find Large Files"
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-nex-muted">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="DIAGNOSTICS"
                    className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 text-nex-text"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-nex-muted">Snippet Script</label>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="du -ah /var/log | sort -rh | head -n 20"
                  className="w-full rounded-lg border border-nex-border bg-nex-bg px-3 py-2 font-mono text-nex-text"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-nex-border px-6 py-4 text-xs">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-nex-border px-4 py-2 text-nex-muted hover:text-nex-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="rounded-lg bg-nex-primary px-4 py-2 font-semibold text-white hover:bg-nex-primary/90"
              >
                Save Snippet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
