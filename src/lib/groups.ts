import type { ConnectionProfile, ServerGroup } from "@/types/nexssh";

/** Preset colors offered when creating a group (hex, as the backend requires). */
export const GROUP_COLORS = [
  "#5865F2",
  "#00C2FF",
  "#22C55E",
  "#F59E0B",
  "#EF4444",
  "#EC4899",
  "#A855F7",
  "#64748B",
];

export interface GroupBucket {
  group: ServerGroup;
  connections: ConnectionProfile[];
}

/**
 * Split connections into one bucket per group (sorted by group name) plus the
 * ungrouped rest. Connections pointing at a group that no longer exists count
 * as ungrouped. Order of connections inside each bucket is preserved.
 */
export function bucketByGroup(
  groups: ServerGroup[],
  connections: ConnectionProfile[]
): { buckets: GroupBucket[]; ungrouped: ConnectionProfile[] } {
  const byId = new Map<string, GroupBucket>();
  const buckets = groups
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((group) => {
      const bucket = { group, connections: [] as ConnectionProfile[] };
      byId.set(group.id, bucket);
      return bucket;
    });
  const ungrouped: ConnectionProfile[] = [];
  for (const c of connections) {
    const bucket = c.groupId ? byId.get(c.groupId) : undefined;
    if (bucket) bucket.connections.push(c);
    else ungrouped.push(c);
  }
  return { buckets, ungrouped };
}
