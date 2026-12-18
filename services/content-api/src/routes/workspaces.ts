import { Router, type Request } from "express";
import { canModifyMembership } from "@learnapy/domain";
import {
  addMemberRequestSchema,
  auditEventsQuerySchema,
  memberParamsSchema,
  updateMemberRequestSchema,
  type AuditEventsResponse,
  type MemberResponse,
  type MembersResponse,
  type WorkspaceResponse,
} from "@learnapy/content-contracts";
import { AppError, asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps } from "../context.js";
import { requirePrincipal } from "../middleware/authenticate.js";
import { requireWorkspacePermission, workspaceContext } from "../middleware/authorize.js";
import type { AuditRecord } from "../repositories/types.js";
import { toMemberDto, toWorkspaceAccessDto } from "./dto.js";

export function workspacesRouter(deps: AppDeps): Router {
  const router = Router();

  const audit = (req: Request, entry: Omit<AuditRecord, "actor" | "correlationId" | "organisationId" | "workspaceId">) => {
    const principal = requirePrincipal(req);
    const { workspace } = workspaceContext(req);
    return deps.audit.record({
      ...entry,
      actor: { uid: principal.uid, email: principal.email },
      organisationId: workspace.organisationId,
      workspaceId: workspace.id,
      correlationId: req.correlationId,
    });
  };

  router.get(
    "/workspaces/:workspaceId",
    requireWorkspacePermission(deps, "workspace.read"),
    (req, res) => {
      const { workspace, organisation, access } = workspaceContext(req);
      const body: WorkspaceResponse = toWorkspaceAccessDto(workspace, organisation, access);
      res.json(body);
    },
  );

  router.get(
    "/workspaces/:workspaceId/members",
    requireWorkspacePermission(deps, "members.read"),
    asyncHandler(async (req, res) => {
      const { workspace } = workspaceContext(req);
      const members = await deps.repo.listMembershipsForWorkspace(workspace.id, workspace.organisationId);
      const body: MembersResponse = { members: members.map(toMemberDto) };
      res.json(body);
    }),
  );

  router.post(
    "/workspaces/:workspaceId/members",
    requireWorkspacePermission(deps, "members.manage"),
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const { workspace, access } = workspaceContext(req);
      const input = parseInput(addMemberRequestSchema, req.body, "body");

      const user = await deps.directory.findByEmail(input.email);
      if (!user) throw notFound("No Learnapy account exists for this email address");
      if (user.disabled) throw new AppError("CONFLICT", "This account is disabled");
      if (!canModifyMembership(principal.uid, user.uid, access)) throw forbidden("You cannot change your own membership");

      const membership = await deps.repo.createWorkspaceMembership({
        uid: user.uid,
        email: user.email.toLowerCase(),
        displayName: user.displayName,
        workspaceId: workspace.id,
        organisationId: workspace.organisationId,
        roles: input.roles,
        actorUid: principal.uid,
      });
      await audit(req, {
        action: "membership.created",
        outcome: "success",
        target: { type: "membership", id: membership.id },
        metadata: { memberUid: user.uid, roles: input.roles },
      });
      const body: MemberResponse = { member: toMemberDto(membership) };
      res.status(201).json(body);
    }),
  );

  router.put(
    "/workspaces/:workspaceId/members/:uid",
    requireWorkspacePermission(deps, "members.manage"),
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const { workspace, access } = workspaceContext(req);
      const { uid } = parseInput(memberParamsSchema, req.params, "params");
      const input = parseInput(updateMemberRequestSchema, req.body, "body");
      if (!canModifyMembership(principal.uid, uid, access)) throw forbidden("You cannot change your own membership");

      const existing = await deps.repo.getWorkspaceMembership(workspace.id, uid);
      if (!existing) throw notFound("Membership not found");
      const membership = await deps.repo.updateWorkspaceMembershipRoles({
        uid,
        email: existing.email,
        displayName: existing.displayName,
        workspaceId: workspace.id,
        organisationId: workspace.organisationId,
        roles: input.roles,
        actorUid: principal.uid,
      });
      await audit(req, {
        action: "membership.roles_updated",
        outcome: "success",
        target: { type: "membership", id: membership.id },
        metadata: { memberUid: uid, previousRoles: existing.roles, roles: input.roles },
      });
      const body: MemberResponse = { member: toMemberDto(membership) };
      res.json(body);
    }),
  );

  router.delete(
    "/workspaces/:workspaceId/members/:uid",
    requireWorkspacePermission(deps, "members.manage"),
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const { workspace, access } = workspaceContext(req);
      const { uid } = parseInput(memberParamsSchema, req.params, "params");
      if (!canModifyMembership(principal.uid, uid, access)) throw forbidden("You cannot change your own membership");

      const existing = await deps.repo.getWorkspaceMembership(workspace.id, uid);
      if (!existing) throw notFound("Membership not found");
      await deps.repo.deleteWorkspaceMembership(workspace.id, uid);
      await audit(req, {
        action: "membership.removed",
        outcome: "success",
        target: { type: "membership", id: existing.id },
        metadata: { memberUid: uid, roles: existing.roles },
      });
      res.status(204).end();
    }),
  );

  router.get(
    "/workspaces/:workspaceId/audit-events",
    requireWorkspacePermission(deps, "audit.read"),
    asyncHandler(async (req, res) => {
      const { workspace } = workspaceContext(req);
      const query = parseInput(auditEventsQuerySchema, req.query, "query");
      const body: AuditEventsResponse = await deps.audit.listForWorkspace(workspace.id, query.limit, query.cursor);
      res.json(body);
    }),
  );

  return router;
}
