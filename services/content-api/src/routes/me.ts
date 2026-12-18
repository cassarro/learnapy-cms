import { Router } from "express";
import { effectivePlatformRoles, resolvePlatformPermissions, resolveWorkspaceAccess, sortPlatformPermissions } from "@learnapy/domain";
import type { MeResponse } from "@learnapy/content-contracts";
import { AppError, asyncHandler } from "@learnapy/server-core";
import type { AppDeps } from "../context.js";
import { requirePrincipal } from "../middleware/authenticate.js";
import { toWorkspaceAccessDto } from "./dto.js";

const PLATFORM_ADMIN_WORKSPACE_LIMIT = 500;

export function meRouter(deps: AppDeps): Router {
  const router = Router();

  router.get(
    "/me",
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const memberships = principal.isPlatformAdmin ? [] : await deps.repo.listActiveMembershipsForUser(principal.uid);

      let workspaces;
      if (principal.isPlatformAdmin) {
        workspaces = await deps.repo.listAllWorkspaces(PLATFORM_ADMIN_WORKSPACE_LIMIT);
      } else {
        const workspaceIds = memberships.filter((m) => m.scopeType === "workspace").map((m) => m.scopeId);
        const orgIds = memberships.filter((m) => m.scopeType === "organisation").map((m) => m.scopeId);
        const [direct, viaOrg] = await Promise.all([
          deps.repo.getWorkspaces(workspaceIds),
          deps.repo.listWorkspacesForOrganisations(orgIds),
        ]);
        workspaces = [...new Map([...direct, ...viaOrg].map((w) => [w.id, w])).values()];
      }

      const organisations = new Map(
        (await deps.repo.getOrganisations(workspaces.map((w) => w.organisationId))).map((o) => [o.id, o]),
      );
      const accessible = workspaces
        .map((w) => {
          const org = organisations.get(w.organisationId) ?? null;
          return { w, org, access: resolveWorkspaceAccess(principal, w, org, memberships) };
        })
        .filter(({ access }) => access.permissions.has("workspace.read"))
        .sort((a, b) => a.w.name.localeCompare(b.w.name))
        .map(({ w, org, access }) => toWorkspaceAccessDto(w, org, access));

      const platformRoles = effectivePlatformRoles(principal);
      if (platformRoles.length === 0 && accessible.length === 0) {
        throw new AppError("NO_ACCESS", "Your account has not been granted access to any Content Studio workspace");
      }

      const body: MeResponse = {
        user: {
          uid: principal.uid,
          email: principal.email,
          displayName: principal.identity.displayName,
          emailVerified: principal.identity.emailVerified,
        },
        isPlatformAdmin: principal.isPlatformAdmin,
        platformRoles,
        platformPermissions: sortPlatformPermissions(resolvePlatformPermissions(principal)),
        workspaces: accessible,
      };
      res.json(body);
    }),
  );

  return router;
}
