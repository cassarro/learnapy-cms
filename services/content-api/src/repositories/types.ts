import type { AuditEvent, AuditOutcome, Membership, Organisation, PlatformRole, Workspace, WorkspaceRole } from "@learnapy/domain";

export interface NewOrganisation {
  name: string;
  slug: string;
  countryCode: string | null;
  createdBy: string;
}

export interface NewWorkspace {
  organisationId: string;
  name: string;
  slug: string;
  description: string;
  defaultLocale: string;
  createdBy: string;
}

export interface MembershipWrite {
  uid: string;
  email: string;
  displayName: string | null;
  workspaceId: string;
  organisationId: string;
  roles: WorkspaceRole[];
  actorUid: string;
}

export interface StudioRepository {
  isPlatformAdmin(uid: string): Promise<boolean>;
  /** Curriculum roles from `platformRoles/{uid}` (never platform_admin). */
  getPlatformRoles(uid: string): Promise<PlatformRole[]>;
  getOrganisation(id: string): Promise<Organisation | null>;
  getOrganisations(ids: string[]): Promise<Organisation[]>;
  listOrganisations(limit: number): Promise<Organisation[]>;
  getWorkspace(id: string): Promise<Workspace | null>;
  getWorkspaces(ids: string[]): Promise<Workspace[]>;
  listWorkspacesForOrganisations(organisationIds: string[]): Promise<Workspace[]>;
  listAllWorkspaces(limit: number): Promise<Workspace[]>;
  listActiveMembershipsForUser(uid: string): Promise<Membership[]>;
  listMembershipsForWorkspace(workspaceId: string, organisationId: string): Promise<Membership[]>;
  getWorkspaceMembership(workspaceId: string, uid: string): Promise<Membership | null>;
  /** Fails with CONFLICT if it already exists. */
  createWorkspaceMembership(input: MembershipWrite): Promise<Membership>;
  updateWorkspaceMembershipRoles(input: MembershipWrite): Promise<Membership>;
  deleteWorkspaceMembership(workspaceId: string, uid: string): Promise<void>;
  /** Fails with CONFLICT on duplicate slug. */
  createOrganisation(input: NewOrganisation): Promise<Organisation>;
  /** Fails with CONFLICT on duplicate slug within the organisation. */
  createWorkspace(input: NewWorkspace): Promise<Workspace>;
}

export interface AuditRecord {
  action: string;
  outcome: AuditOutcome;
  actor: { uid: string; email: string | null };
  target: { type: string; id: string };
  organisationId: string | null;
  workspaceId: string | null;
  correlationId: string;
  metadata?: Record<string, unknown>;
}

export interface AuditRepository {
  record(event: AuditRecord): Promise<void>;
  listForWorkspace(workspaceId: string, limit: number, cursor?: string): Promise<{ events: AuditEvent[]; nextCursor: string | null }>;
}

export interface DirectoryUser {
  uid: string;
  email: string;
  displayName: string | null;
  disabled: boolean;
}

/** Read-only view of the (possibly shared) Firebase Auth user directory. */
export interface UserDirectory {
  findByEmail(email: string): Promise<DirectoryUser | null>;
}
