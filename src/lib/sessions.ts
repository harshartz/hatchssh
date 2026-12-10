import type { ConnectionProfile } from "@/types/nexssh";

/** Case-insensitive match on name, host, username or any tag. `q` must be lowercase. */
export function matchesConnection(c: ConnectionProfile, q: string): boolean {
  return (
    c.name.toLowerCase().includes(q) ||
    c.host.toLowerCase().includes(q) ||
    c.username.toLowerCase().includes(q) ||
    c.tags.some((t) => t.toLowerCase().includes(q))
  );
}

/**
 * Saved sessions matching `query`, best first: names starting with the query,
 * then favorites, then most recently connected, then alphabetical.
 */
export function rankConnections(connections: ConnectionProfile[], query: string): ConnectionProfile[] {
  const q = query.trim().toLowerCase();
  const prefix = (c: ConnectionProfile) => (q && c.name.toLowerCase().startsWith(q) ? 0 : 1);
  return connections
    .filter((c) => !q || matchesConnection(c, q))
    .sort(
      (a, b) =>
        prefix(a) - prefix(b) ||
        Number(b.isFavorite) - Number(a.isFavorite) ||
        (b.lastConnectedAt ?? "").localeCompare(a.lastConnectedAt ?? "") ||
        a.name.localeCompare(b.name)
    );
}
