import { z } from "zod";
import {
  auditEventSchema,
  countryCodeSchema,
  idSchema,
  localeSchema,
  membershipStatusSchema,
  organisationSchema,
  permissionSchema,
  platformPermissionSchema,
  platformRoleSchema,
  scopeTypeSchema,
  slugSchema,
  workspaceRoleSchema,
  workspaceSchema,
} from "@learnapy/domain";

/** Studio API v1. Only additive, backwards-compatible changes are allowed (docs/ARCHITECTURE.md §7). */
export const API_VERSION = "v1";

export const workspaceParamsSchema = z.object({ workspaceId: idSchema }).strict();
export const memberParamsSchema = z.object({ workspaceId: idSchema, uid: idSchema }).strict();
export const organisationParamsSchema = z.object({ organisationId: idSchema }).strict();

const organisationRefSchema = organisationSchema.pick({ id: true, name: true, slug: true, status: true });

export const workspaceAccessSchema = z.object({
  workspace: workspaceSchema,
  organisation: organisationRefSchema,
  roles: z.array(workspaceRoleSchema),
  permissions: z.array(permissionSchema),
});
export type WorkspaceAccessDto = z.infer<typeof workspaceAccessSchema>;

export const meResponseSchema = z.object({
  user: z.object({
    uid: z.string(),
    email: z.string().nullable(),
    displayName: z.string().nullable(),
    emailVerified: z.boolean(),
  }),
  isPlatformAdmin: z.boolean(),
  /** Global curriculum roles (Phase 2, additive). */
  platformRoles: z.array(platformRoleSchema).default([]),
  platformPermissions: z.array(platformPermissionSchema).default([]),
  workspaces: z.array(workspaceAccessSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const workspaceResponseSchema = workspaceAccessSchema;
export type WorkspaceResponse = WorkspaceAccessDto;

export const memberSchema = z.object({
  uid: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  roles: z.array(workspaceRoleSchema),
  scopeType: scopeTypeSchema,
  scopeId: z.string(),
  status: membershipStatusSchema,
  updatedAt: z.string(),
});
export type MemberDto = z.infer<typeof memberSchema>;

export const membersResponseSchema = z.object({ members: z.array(memberSchema) });
export type MembersResponse = z.infer<typeof membersResponseSchema>;

const rolesInput = z
  .array(workspaceRoleSchema)
  .min(1, "Select at least one role")
  .max(5)
  .transform((roles) => [...new Set(roles)]);

export const addMemberRequestSchema = z
  .object({
    email: z.email().max(254).transform((e) => e.toLowerCase()),
    roles: rolesInput,
  })
  .strict();
export type AddMemberRequest = z.input<typeof addMemberRequestSchema>;

export const updateMemberRequestSchema = z.object({ roles: rolesInput }).strict();
export type UpdateMemberRequest = z.input<typeof updateMemberRequestSchema>;

export const memberResponseSchema = z.object({ member: memberSchema });
export type MemberResponse = z.infer<typeof memberResponseSchema>;

export const auditEventsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: idSchema.optional(),
  })
  .strict();
export type AuditEventsQuery = z.infer<typeof auditEventsQuerySchema>;

export const auditEventsResponseSchema = z.object({
  events: z.array(auditEventSchema),
  nextCursor: z.string().nullable(),
});
export type AuditEventsResponse = z.infer<typeof auditEventsResponseSchema>;

export const createOrganisationRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema,
    countryCode: countryCodeSchema.nullable().default(null),
  })
  .strict();
export type CreateOrganisationRequest = z.input<typeof createOrganisationRequestSchema>;

export const createWorkspaceRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema,
    description: z.string().trim().max(500).default(""),
    defaultLocale: localeSchema,
  })
  .strict();
export type CreateWorkspaceRequest = z.input<typeof createWorkspaceRequestSchema>;

export const organisationWithWorkspacesSchema = organisationSchema.extend({
  workspaces: z.array(workspaceSchema),
});
export type OrganisationWithWorkspaces = z.infer<typeof organisationWithWorkspacesSchema>;

export const organisationsResponseSchema = z.object({ organisations: z.array(organisationWithWorkspacesSchema) });
export type OrganisationsResponse = z.infer<typeof organisationsResponseSchema>;

export const organisationResponseSchema = z.object({ organisation: organisationSchema });
export const workspaceCreatedResponseSchema = z.object({ workspace: workspaceSchema });

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readinessResponseSchema = z.object({
  status: z.enum(["ready", "not_ready"]),
  checks: z.record(z.string(), z.enum(["ok", "error"])),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
