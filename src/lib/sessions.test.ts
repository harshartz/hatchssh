import { describe, expect, it } from "vitest";
import type { ConnectionProfile } from "@/types/nexssh";
import { rankConnections } from "./sessions";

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

const names = (list: ConnectionProfile[]) => list.map((c) => c.name);

describe("rankConnections", () => {
  const all = [
    conn("db-replica", { tags: ["prod"] }),
    conn("web-01", { lastConnectedAt: "2026-12-01T00:00:00Z" }),
    conn("app-db", { isFavorite: true }),
    conn("web-02", { lastConnectedAt: "2026-12-07T00:00:00Z" }),
  ];

  it("orders by favorite, then recency, then name with no query", () => {
    expect(names(rankConnections(all, ""))).toEqual(["app-db", "web-02", "web-01", "db-replica"]);
  });

  it("puts name-prefix matches first", () => {
    expect(names(rankConnections(all, "db"))).toEqual(["db-replica", "app-db"]);
  });

  it("matches host, user and tags case-insensitively", () => {
    expect(names(rankConnections(all, "PROD"))).toEqual(["db-replica"]);
    expect(names(rankConnections(all, "web-01.example"))).toEqual(["web-01"]);
    expect(rankConnections(all, "nomatch")).toEqual([]);
  });
});
