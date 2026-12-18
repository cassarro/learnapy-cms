import { sortPermissions, type Membership, type Organisation, type Workspace, type WorkspaceAccess } from "@learnapy/domain";
import type { MemberDto, WorkspaceAccessDto } from "@learnapy/content-contracts";

export function toWorkspaceAccessDto(workspace: Workspace, organisation: Organisation | null, access: WorkspaceAccess): WorkspaceAccessDto {
  return {
    workspace,
    organisation: organisation
      ? { id: organisation.id, name: organisation.name, slug: organisation.slug, status: organisation.status }
      : { id: workspace.organisationId, name: "Unknown organisation", slug: "unknown", status: "suspended" },
    roles: access.roles,
    permissions: sortPermissions(access.permissions),
  };
}

export function toMemberDto(m: Membership): MemberDto {
  return {
    uid: m.uid,
    email: m.email,
    displayName: m.displayName,
    roles: m.roles,
    scopeType: m.scopeType,
    scopeId: m.scopeId,
    status: m.status,
    updatedAt: m.updatedAt,
  };
}
