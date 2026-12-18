import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_ROLES,
  ROLE_PERMISSIONS,
  WORKSPACE_ROLES,
  permissionsForRoles,
  platformPermissionsForRoles,
  sortPermissions,
  sortPlatformPermissions,
  type Permission,
  type Role,
} from "./permissions.js";

// Mirrors docs/SECURITY-MODEL.md §4.2. Changing either requires changing both.
const EXPECTED: Record<Exclude<Role, "platform_admin">, Permission[]> = {
  organisation_admin: [
    "workspace.read", "workspace.manage", "members.read", "members.manage", "audit.read",
    "curriculum.read", "curriculum.manage", "objectives.read", "objectives.manage", "content.read",
    "templates.read", "media.read", "review.read", "publishing.read", "analytics.read",
  ],
  viewer: ["workspace.read", "curriculum.read", "objectives.read", "content.read", "templates.read", "media.read"],
  curriculum_manager: [
    "workspace.read", "workspace.manage", "members.read", "members.manage", "audit.read",
    "curriculum.read", "curriculum.manage", "objectives.read", "objectives.manage", "content.read",
    "templates.read", "templates.manage", "media.read", "review.read", "publishing.read", "analytics.read",
  ],
  content_creator: [
    "workspace.read", "curriculum.read", "objectives.read", "content.read", "content.create", "content.edit",
    "content.submit", "templates.read", "media.read", "media.upload", "ai.generate",
  ],
  educator: [
    "workspace.read", "curriculum.read", "objectives.read", "content.read", "content.create", "content.edit",
    "content.submit", "templates.read", "media.read", "media.upload",
  ],
  content_reviewer: [
    "workspace.read", "curriculum.read", "objectives.read", "content.read", "templates.read", "media.read",
    "review.read", "review.decide",
  ],
  publisher: [
    "workspace.read", "audit.read", "curriculum.read", "objectives.read", "content.read", "templates.read",
    "media.read", "review.read", "publishing.read", "publishing.publish", "analytics.read",
  ],
};

describe("role permission matrix", () => {
  it.each(WORKSPACE_ROLES)("%s matches the documented matrix", (role) => {
    expect(sortPermissions(ROLE_PERMISSIONS[role])).toEqual(sortPermissions(EXPECTED[role]));
  });

  it("platform_admin holds every permission", () => {
    expect(sortPermissions(ROLE_PERMISSIONS.platform_admin)).toEqual([...PERMISSIONS]);
  });

  it("only platform_admin holds platform.manage", () => {
    for (const role of WORKSPACE_ROLES) expect(ROLE_PERMISSIONS[role]).not.toContain("platform.manage");
  });

  it("only reviewers (and admins) can decide reviews; only publishers (and admins) can publish", () => {
    const deciders = WORKSPACE_ROLES.filter((r) => ROLE_PERMISSIONS[r].includes("review.decide"));
    const publishers = WORKSPACE_ROLES.filter((r) => ROLE_PERMISSIONS[r].includes("publishing.publish"));
    expect(deciders).toEqual(["content_reviewer"]);
    expect(publishers).toEqual(["publisher"]);
  });

  it("viewer is strictly read-only", () => {
    expect(ROLE_PERMISSIONS.viewer.every((p) => p.endsWith(".read"))).toBe(true);
  });

  it("unions permissions across roles", () => {
    const perms = permissionsForRoles(["content_reviewer", "publisher"]);
    expect(perms.has("review.decide")).toBe(true);
    expect(perms.has("publishing.publish")).toBe(true);
    expect(perms.has("members.manage")).toBe(false);
  });
});

// Mirrors docs/CURRICULUM-ENGINE.md §4.
describe("platform role permission matrix", () => {
  it("platform_admin holds every platform permission", () => {
    expect(sortPlatformPermissions(PLATFORM_ROLE_PERMISSIONS.platform_admin)).toEqual([...PLATFORM_PERMISSIONS]);
  });

  it("curriculum_admin manages sources and reviews but cannot manage organisations", () => {
    const perms = platformPermissionsForRoles(["curriculum_admin"]);
    expect(sortPlatformPermissions(perms)).toEqual(["canonical.read", "canonical.sources.manage", "canonical.review"]);
  });

  it("curriculum_reviewer reviews but cannot change sources", () => {
    const perms = platformPermissionsForRoles(["curriculum_reviewer"]);
    expect(sortPlatformPermissions(perms)).toEqual(["canonical.read", "canonical.review"]);
  });

  it("no workspace role can be a platform role", () => {
    for (const role of WORKSPACE_ROLES) expect((PLATFORM_ROLES as readonly string[]).includes(role)).toBe(false);
  });
});
