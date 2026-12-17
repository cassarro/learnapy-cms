import type { Request, RequestHandler } from "express";
import { resolveWorkspaceAccess, type Permission } from "@learnapy/domain";
import { workspaceParamsSchema } from "@learnapy/content-contracts";
import { asyncHandler, forbidden, notFound, parseInput } from "@learnapy/server-core";
import type { AppDeps, WorkspaceContext } from "../context.js";
import { requirePrincipal } from "./authenticate.js";

/**
 * Loads the workspace named in `:workspaceId`, evaluates the caller's effective
 * permissions and rejects with 403 when `permission` is missing. Non-admins get
 * 403 (not 404) for unknown workspaces so existence is not disclosed.
 */
export function requireWorkspacePermission(deps: Pick<AppDeps, "repo" | "audit">, permission: Permission): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const principal = requirePrincipal(req);
    const { workspaceId } = parseInput(workspaceParamsSchema, { workspaceId: req.params["workspaceId"] }, "params");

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
        metadata: { permission, method: req.method, path: req.baseUrl + req.route?.path },
      });
      req.log.warn({ permission, workspaceId }, "authorization denied");
      throw forbidden(`Missing permission ${permission}`);
    }
    req.workspaceContext = { workspace, organisation, access };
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

export function workspaceContext(req: Request): WorkspaceContext {
  if (!req.workspaceContext) throw new Error("requireWorkspacePermission must run before this handler");
  return req.workspaceContext;
}
