import type { Membership, Organisation, Workspace } from "./entities.js";
import {
  PERMISSIONS,
  permissionsForRoles,
  platformPermissionsForRoles,
  type Permission,
  type PlatformPermission,
  type PlatformRole,
  type WorkspaceRole,
} from "./permissions.js";

export interface Principal {
  uid: string;
  email: string | null;
  isPlatformAdmin: boolean;
  /** Global curriculum roles from `platformRoles/{uid}`; `platform_admin` is implied by `isPlatformAdmin`. */
  platformRoles?: readonly PlatformRole[];
}

export function effectivePlatformRoles(principal: Principal): PlatformRole[] {
  const roles = new Set<PlatformRole>(principal.platformRoles ?? []);
  if (principal.isPlatformAdmin) roles.add("platform_admin");
  else roles.delete("platform_admin");
  return [...roles];
}

export function resolvePlatformPermissions(principal: Principal): Set<PlatformPermission> {
  return platformPermissionsForRoles(effectivePlatformRoles(principal));
}

export interface WorkspaceAccess {
  roles: WorkspaceRole[];
  permissions: Set<Permission>;
}

/**
 * Effective access of a principal on one workspace.
 * Platform admins get every permission. Otherwise the union of roles from
 * active memberships scoped to the workspace or its organisation. Archived
 * workspaces and suspended organisations grant nothing to non-admins.
 */
export function resolveWorkspaceAccess(
  principal: Principal,
  workspace: Pick<Workspace, "id" | "organisationId" | "status">,
  organisation: Pick<Organisation, "id" | "status"> | null,
  memberships: readonly Pick<Membership, "uid" | "scopeType" | "scopeId" | "roles" | "status">[],
): WorkspaceAccess {
  if (principal.isPlatformAdmin) {
    return { roles: [], permissions: new Set(PERMISSIONS) };
  }
  if (workspace.status !== "active" || organisation?.status !== "active") {
    return { roles: [], permissions: new Set() };
  }
  const roles = new Set<WorkspaceRole>();
  for (const m of memberships) {
    if (m.uid !== principal.uid || m.status !== "active") continue;
    const applies =
      (m.scopeType === "workspace" && m.scopeId === workspace.id) ||
      (m.scopeType === "organisation" && m.scopeId === workspace.organisationId);
    if (applies) m.roles.forEach((r) => roles.add(r));
  }
  return { roles: [...roles], permissions: permissionsForRoles(roles) };
}

export function hasPermission(access: WorkspaceAccess, permission: Permission): boolean {
  return access.permissions.has(permission);
}

/** Whether `actorUid` may change the membership of `targetUid` (no self-modification). */
export function canModifyMembership(actorUid: string, targetUid: string, access: WorkspaceAccess): boolean {
  return actorUid !== targetUid && access.permissions.has("members.manage");
}
