import type { Request, RequestHandler } from "express";
import { resolvePlatformPermissions, resolveWorkspaceAccess, type Permission, type PlatformPermission } from "@learnapy/domain";
import { workspaceParamsSchema } from "@learnapy/content-contracts";
import { asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps, WorkspaceContext } from "../context.js";
import { requirePrincipal } from "./authenticate.js";

/**
 * Loads a workspace, evaluates the caller's effective permissions and rejects with
 * 403 when `permission` is missing. Non-admins get 403 (not 404) for unknown
 * workspaces so existence is not disclosed. Denials are audited.
 */
export async function authorizeWorkspace(deps: Pick<AppDeps, "repo" | "audit">, req: Request, workspaceId: string, permission: Permission): Promise<WorkspaceContext> {
  const principal = requirePrincipal(req);
  const workspace = await deps.repo.getWorkspace(workspaceId);
  if (!workspace) {
    if (principal.isPlatformAdmin) throw notFound("Workspace not found");
    throw forbidden();
  }
  const [organisation, memberships] = await Promise.all([
    deps.repo.getOrganisation(workspace.organisationId),
    principal.isPlatformAdmin ? Promise.resolve([]) : deps.repo.listActiveMembershipsForUser(principal.uid),
  ]);
  const access = resolveWorkspaceAccess(principal, workspace, organisation, memberships);

  if (!access.permissions.has(permission)) {
    await deps.audit.record({
      action: "authz.denied",
      outcome: "denied",
      actor: { uid: principal.uid, email: principal.email },
      target: { type: "workspace", id: workspace.id },
      organisationId: workspace.organisationId,
      workspaceId: workspace.id,
      correlationId: req.correlationId,
      metadata: { permission, method: req.method, path: req.baseUrl + (req.route?.path ?? "") },
    });
    req.log.warn({ permission, workspaceId }, "authorization denied");
    throw forbidden(`Missing permission ${permission}`);
  }
  return { workspace, organisation, access };
}

export function requireWorkspacePermission(deps: Pick<AppDeps, "repo" | "audit">, permission: Permission): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const { workspaceId } = parseInput(workspaceParamsSchema, { workspaceId: req.params["workspaceId"] }, "params");
    req.workspaceContext = await authorizeWorkspace(deps, req, workspaceId, permission);
    next();
  });
}

/** Global platform permission (platform administrators only). */
export function requirePlatformAdmin(): RequestHandler {
  return (req, _res, next) => {
    if (!requirePrincipal(req).isPlatformAdmin) throw forbidden("Missing permission platform.manage");
    next();
  };
}

export function hasPlatformPermission(req: Request, permission: PlatformPermission): boolean {
  return resolvePlatformPermissions(requirePrincipal(req)).has(permission);
}

/** Global curriculum permission (platform_admin, curriculum_admin, curriculum_reviewer). Denials are audited. */
export function requirePlatformPermission(deps: Pick<AppDeps, "audit">, permission: PlatformPermission): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    if (!hasPlatformPermission(req, permission)) {
      const principal = requirePrincipal(req);
      await deps.audit.record({
        action: "authz.denied",
        outcome: "denied",
        actor: { uid: principal.uid, email: principal.email },
        target: { type: "platform", id: "curriculum" },
        organisationId: null,
        workspaceId: null,
        correlationId: req.correlationId,
        metadata: { permission, method: req.method, path: req.originalUrl.split("?")[0] },
      });
      throw forbidden(`Missing permission ${permission}`);
    }
    next();
  });
}

export function workspaceContext(req: Request): WorkspaceContext {
  if (!req.workspaceContext) throw new Error("requireWorkspacePermission must run before this handler");
  return req.workspaceContext;
}
