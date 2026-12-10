import { describe, expect, it } from "vitest";
import type { ConnectionProfile, ServerGroup } from "@/types/nexssh";
import { bucketByGroup } from "./groups";

function conn(name: string, extra: Partial<ConnectionProfile> = {}): ConnectionProfile {
  return {
    id: name,
    name,
    host: `${name}.example.com`,
    port: 22,
    username: "ops",
    authMethod: "password",
    secretRef: null,
    sshKeyId: null,
    identityFile: null,
    groupId: null,
    tags: [],
    isFavorite: false,
    connectTimeoutSecs: 15,
    keepAliveIntervalSecs: 30,
    sshOptions: "",
    notes: "",
    lastStatus: "unknown",
    lastConnectedAt: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
  };
}


function group(id: string, name: string): ServerGroup {
  return { id, name, parentId: null, color: "#5865F2", icon: "", createdAt: "" };
}

describe("bucketByGroup", () => {
  it("puts each connection in its group, sorted by group name", () => {
    const { buckets, ungrouped } = bucketByGroup(
      [group("p", "Prod"), group("d", "Dev")],
      [conn("a", { groupId: "p" }), conn("b"), conn("c", { groupId: "d" }), conn("e", { groupId: "p" })]
    );
    expect(buckets.map((b) => b.group.name)).toEqual(["Dev", "Prod"]);
    expect(buckets[1].connections.map((c) => c.name)).toEqual(["a", "e"]);
    expect(ungrouped.map((c) => c.name)).toEqual(["b"]);
  });

  it("keeps empty groups and treats unknown group ids as ungrouped", () => {
    const { buckets, ungrouped } = bucketByGroup([group("x", "Empty")], [conn("a", { groupId: "gone" })]);
    expect(buckets[0].connections).toEqual([]);
    expect(ungrouped.map((c) => c.name)).toEqual(["a"]);
  });
});
