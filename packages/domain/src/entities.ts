import { z } from "zod";
import { workspaceRoleSchema } from "./permissions.js";

export const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "Must contain only letters, digits, '_' or '-'");

export const slugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, digits and single hyphens only");

export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2 code, e.g. MT");
export const localeSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/, "BCP-47 locale, e.g. en-MT");

export const organisationStatusSchema = z.enum(["active", "suspended"]);
export const workspaceStatusSchema = z.enum(["active", "archived"]);
export const membershipStatusSchema = z.enum(["active", "suspended"]);
export const scopeTypeSchema = z.enum(["organisation", "workspace"]);

export type OrganisationStatus = z.infer<typeof organisationStatusSchema>;
export type WorkspaceStatus = z.infer<typeof workspaceStatusSchema>;
export type MembershipStatus = z.infer<typeof membershipStatusSchema>;
export type ScopeType = z.infer<typeof scopeTypeSchema>;

export const organisationSchema = z.object({
  id: idSchema,
  name: z.string().min(2).max(120),
  slug: slugSchema,
  countryCode: countryCodeSchema.nullable(),
  status: organisationStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string(),
});
export type Organisation = z.infer<typeof organisationSchema>;

export const workspaceSchema = z.object({
  id: idSchema,
  organisationId: idSchema,
  name: z.string().min(2).max(120),
  slug: slugSchema,
  description: z.string().max(500),
  defaultLocale: localeSchema,
  status: workspaceStatusSchema,
  /** Canonical curricula selected for this workspace (Phase 2). */
  curriculumWorkspaceIds: z.array(idSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string(),
});
export type Workspace = z.infer<typeof workspaceSchema>;

export const membershipSchema = z.object({
  id: z.string(),
  uid: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  scopeType: scopeTypeSchema,
  scopeId: idSchema,
  organisationId: idSchema,
  roles: z.array(workspaceRoleSchema).min(1),
  status: membershipStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  createdBy: z.string(),
  updatedBy: z.string(),
});
export type Membership = z.infer<typeof membershipSchema>;

export function membershipId(scopeType: ScopeType, scopeId: string, uid: string): string {
  return `${scopeType}_${scopeId}_${uid}`;
}

export const auditOutcomeSchema = z.enum(["success", "denied", "failure"]);
export const auditEventSchema = z.object({
  id: z.string(),
  occurredAt: z.string(),
  action: z.string(),
  outcome: auditOutcomeSchema,
  actor: z.object({ uid: z.string(), email: z.string().nullable() }),
  target: z.object({ type: z.string(), id: z.string() }),
  organisationId: z.string().nullable(),
  workspaceId: z.string().nullable(),
  correlationId: z.string(),
  metadata: z.record(z.string(), z.unknown()),
});
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type AuditOutcome = z.infer<typeof auditOutcomeSchema>;
