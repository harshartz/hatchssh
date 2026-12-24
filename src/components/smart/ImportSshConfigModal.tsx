import { useEffect, useMemo, useState } from "react";
import { FileDown } from "lucide-react";
import { api } from "@/lib/tauri";
import type { ConnectionProfile, ImportHost } from "@/types/nexssh";
import { Dialog } from "./Dialog";

interface ImportSshConfigModalProps {
  connections: ConnectionProfile[];
  onImport: (hosts: ImportHost[]) => Promise<void>;
  onClose: () => void;
}

const jumpNames = (h: ImportHost) => (h.proxyJump ?? "").split(",").map((j) => j.trim().toLowerCase()).filter(Boolean);

/** `chosen` plus the jump hosts they need, directly or through each other. */
export function withJumpHosts(chosen: Set<string>, hosts: ImportHost[]): Set<string> {
  const all = new Set(chosen);
  for (let grew = true; grew; ) {
    grew = false;
    for (const h of hosts) {
      if (!all.has(h.alias)) continue;
      for (const jump of jumpNames(h)) {
        const needed = hosts.find((x) => x.alias.toLowerCase() === jump);
        if (needed && !all.has(needed.alias)) {
          all.add(needed.alias);
          grew = true;
        }
      }
    }
  }
  return all;
}

export function ImportSshConfigModal({ connections, onImport, onClose }: ImportSshConfigModalProps) {
  const [hosts, setHosts] = useState<ImportHost[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // A jump host is found by its session name, so a server saved under another name is offered again.
  const isSaved = (h: ImportHost) => connections.some((c) => c.name.toLowerCase() === h.alias.toLowerCase());

  useEffect(() => {
    api
      .readSshConfig()
      .then((list) => {
        setHosts(list);
        setChosen(new Set(list.filter((h) => !isSaved(h) && !h.unsupported).map((h) => h.alias)));
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    // Read once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(
    () => (hosts ?? []).filter((h) => withJumpHosts(chosen, hosts ?? []).has(h.alias) && !isSaved(h) && !h.unsupported),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hosts, chosen, connections]
  );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await onImport(selected);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <Dialog
      title="Import from SSH config"
      icon={FileDown}
      wide
      submitLabel={selected.length === 1 ? "Import 1 server" : `Import ${selected.length} servers`}
      submitDisabled={saving || selected.length === 0}
      onSubmit={() => void submit()}
      onClose={onClose}
    >
      {error && <p className="mb-3 text-xs text-nex-error">{error}</p>}
      {hosts === null && !error && <p className="text-xs text-nex-muted">Reading ~/.ssh/config…</p>}
      {hosts?.length === 0 && (
        <p className="text-xs text-nex-muted">No servers found in ~/.ssh/config. Hosts written with wildcards can't be imported.</p>
      )}
      {hosts && hosts.length > 0 && (
        <ul className="divide-y divide-nex-border/60 overflow-hidden rounded-lg border border-nex-border">
          {hosts.map((h) => {
            const saved = isSaved(h);
            const blocked = saved || h.unsupported !== null;
            const checked = selected.includes(h);
            return (
              <li key={h.alias}>
                <label className={`flex items-center gap-3 px-3 py-2 ${blocked ? "opacity-60" : "cursor-pointer hover:bg-nex-sidebar"}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={blocked}
                    onChange={() =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (checked) next.delete(h.alias);
                        else next.add(h.alias);
                        return next;
                      })
                    }
                    className="h-4 w-4 accent-nex-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-nex-text">{h.alias}</span>
                    <span className="block truncate font-mono text-xs text-nex-muted">
                      {h.username}@{h.host}
                      {h.port !== 22 && `:${h.port}`}
                      {h.proxyJump ? ` via ${h.proxyJump}` : h.proxyCommand && " via ProxyCommand"}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-nex-muted">
                    {saved ? "Already saved" : (h.unsupported ?? (h.authMethod === "agent" ? "SSH agent" : "Key"))}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {selected.some((h) => h.proxyJump) && (
        <p className="mt-3 text-xs text-nex-muted">Jump hosts are imported along with the servers that need them.</p>
      )}
    </Dialog>
  );
}
