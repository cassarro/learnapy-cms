import { describe, expect, it } from "vitest";
import { canModifyMembership, effectivePlatformRoles, resolvePlatformPermissions, resolveWorkspaceAccess, type Principal } from "./policy.js";
import { PERMISSIONS } from "./permissions.js";

const ws = { id: "ws1", organisationId: "org1", status: "active" as const };
const org = { id: "org1", status: "active" as const };
const alice: Principal = { uid: "alice", email: "alice@example.test", isPlatformAdmin: false };

describe("resolveWorkspaceAccess", () => {
  it("grants nothing without memberships", () => {
    expect(resolveWorkspaceAccess(alice, ws, org, []).permissions.size).toBe(0);
  });

  it("grants workspace-scoped roles", () => {
    const access = resolveWorkspaceAccess(alice, ws, org, [
      { uid: "alice", scopeType: "workspace", scopeId: "ws1", roles: ["content_creator"], status: "active" },
    ]);
    expect(access.roles).toEqual(["content_creator"]);
    expect(access.permissions.has("content.create")).toBe(true);
    expect(access.permissions.has("members.manage")).toBe(false);
  });

  it("grants organisation-scoped roles to every workspace of the organisation", () => {
    const access = resolveWorkspaceAccess(alice, ws, org, [
      { uid: "alice", scopeType: "organisation", scopeId: "org1", roles: ["curriculum_manager"], status: "active" },
    ]);
    expect(access.permissions.has("members.manage")).toBe(true);
  });

  it("ignores memberships for other workspaces, organisations, users, or suspended status", () => {
    const access = resolveWorkspaceAccess(alice, ws, org, [
      { uid: "alice", scopeType: "workspace", scopeId: "ws2", roles: ["curriculum_manager"], status: "active" },
      { uid: "alice", scopeType: "organisation", scopeId: "org2", roles: ["curriculum_manager"], status: "active" },
      { uid: "bob", scopeType: "workspace", scopeId: "ws1", roles: ["curriculum_manager"], status: "active" },
      { uid: "alice", scopeType: "workspace", scopeId: "ws1", roles: ["curriculum_manager"], status: "suspended" },
    ]);
    expect(access.permissions.size).toBe(0);
  });

  it("denies non-admins on archived workspaces and suspended organisations", () => {
    const m = [{ uid: "alice", scopeType: "workspace" as const, scopeId: "ws1", roles: ["publisher" as const], status: "active" as const }];
    expect(resolveWorkspaceAccess(alice, { ...ws, status: "archived" }, org, m).permissions.size).toBe(0);
    expect(resolveWorkspaceAccess(alice, ws, { ...org, status: "suspended" }, m).permissions.size).toBe(0);
    expect(resolveWorkspaceAccess(alice, ws, null, m).permissions.size).toBe(0);
  });

  it("grants platform admins everything", () => {
    const access = resolveWorkspaceAccess({ ...alice, isPlatformAdmin: true }, { ...ws, status: "archived" }, null, []);
    expect(access.permissions.size).toBe(PERMISSIONS.length);
  });
});

describe("platform curriculum roles", () => {
  it("grant canonical permissions but no workspace access", () => {
    const curator: Principal = { ...alice, platformRoles: ["curriculum_admin"] };
    expect([...resolvePlatformPermissions(curator)].sort()).toEqual(["canonical.read", "canonical.review", "canonical.sources.manage"]);
    expect(resolveWorkspaceAccess(curator, ws, org, []).permissions.size).toBe(0);
  });

  it("ignore a stored platform_admin role unless the principal is a platform admin", () => {
    const spoofed: Principal = { ...alice, platformRoles: ["platform_admin"] };
    expect(effectivePlatformRoles(spoofed)).toEqual([]);
    expect(resolvePlatformPermissions(spoofed).has("platform.manage")).toBe(false);
    expect(effectivePlatformRoles({ ...alice, isPlatformAdmin: true })).toEqual(["platform_admin"]);
  });
});

describe("canModifyMembership", () => {
  const manager = resolveWorkspaceAccess(alice, ws, org, [
    { uid: "alice", scopeType: "workspace", scopeId: "ws1", roles: ["curriculum_manager"], status: "active" },
  ]);
  it("allows managers to modify others", () => expect(canModifyMembership("alice", "bob", manager)).toBe(true));
  it("forbids self-modification", () => expect(canModifyMembership("alice", "alice", manager)).toBe(false));
  it("forbids without members.manage", () => {
    const creator = resolveWorkspaceAccess(alice, ws, org, [
      { uid: "alice", scopeType: "workspace", scopeId: "ws1", roles: ["content_creator"], status: "active" },
    ]);
    expect(canModifyMembership("alice", "bob", creator)).toBe(false);
  });
});
