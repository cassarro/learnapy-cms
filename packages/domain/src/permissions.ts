import { z } from "zod";

export const PERMISSIONS = [
  "platform.manage",
  "workspace.read",
  "workspace.manage",
  "members.read",
  "members.manage",
  "audit.read",
  "curriculum.read",
  "curriculum.manage",
  "objectives.read",
  "objectives.manage",
  "content.read",
  "content.create",
  "content.edit",
  "content.submit",
  "templates.read",
  "templates.manage",
  "media.read",
  "media.upload",
  "review.read",
  "review.decide",
  "publishing.read",
  "publishing.publish",
  "ai.generate",
  "analytics.read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export const permissionSchema = z.enum(PERMISSIONS);

/** Roles grantable on an organisation or workspace membership. */
export const WORKSPACE_ROLES = [
  "curriculum_manager",
  "content_creator",
  "educator",
  "content_reviewer",
  "publisher",
] as const;

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const workspaceRoleSchema = z.enum(WORKSPACE_ROLES);

/** `platform_admin` is global only and never assignable through a membership. */
export type Role = WorkspaceRole | "platform_admin";

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: "Platform Administrator",
  curriculum_manager: "Curriculum Manager",
  content_creator: "Content Creator",
  educator: "Educator",
  content_reviewer: "Content Reviewer",
  publisher: "Publisher",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  platform_admin: "Operates the Studio: organisations, workspaces and global access.",
  curriculum_manager: "Leads a workspace: curriculum, objectives, templates and team membership.",
  content_creator: "Authors content and uses AI-assisted generation.",
  educator: "Practising teacher contributing or adapting content.",
  content_reviewer: "Reviews content for accuracy, alignment and suitability.",
  publisher: "Publishes approved content releases to the Learning App.",
};

const READ_BASE: Permission[] = [
  "workspace.read",
  "curriculum.read",
  "objectives.read",
  "content.read",
  "templates.read",
  "media.read",
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  platform_admin: PERMISSIONS,
  curriculum_manager: [
    ...READ_BASE,
    "workspace.manage",
    "members.read",
    "members.manage",
    "audit.read",
    "curriculum.manage",
    "objectives.manage",
    "templates.manage",
    "review.read",
    "publishing.read",
    "analytics.read",
  ],
  content_creator: [...READ_BASE, "content.create", "content.edit", "content.submit", "media.upload", "ai.generate"],
  educator: [...READ_BASE, "content.create", "content.edit", "content.submit", "media.upload"],
  content_reviewer: [...READ_BASE, "review.read", "review.decide"],
  publisher: [...READ_BASE, "review.read", "publishing.read", "publishing.publish", "analytics.read", "audit.read"],
};

export function permissionsForRoles(roles: Iterable<Role>): Set<Permission> {
  const result = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) result.add(permission);
  }
  return result;
}

/** Stable ordering for API responses. */
export function sortPermissions(permissions: Iterable<Permission>): Permission[] {
  const set = new Set(permissions);
  return PERMISSIONS.filter((p) => set.has(p));
}
