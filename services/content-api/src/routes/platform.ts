import { Router } from "express";
import {
  createOrganisationRequestSchema,
  createWorkspaceRequestSchema,
  organisationParamsSchema,
  type OrganisationsResponse,
} from "@learnapy/content-contracts";
import { asyncHandler, parseInput } from "@learnapy/server-core";
import type { AppDeps } from "../context.js";
import { requirePrincipal } from "../middleware/authenticate.js";
import { requirePlatformAdmin } from "../middleware/authorize.js";

const ORGANISATION_LIMIT = 200;

export function platformRouter(deps: AppDeps): Router {
  const router = Router();
  router.use("/platform", requirePlatformAdmin());

  router.get(
    "/platform/organisations",
    asyncHandler(async (_req, res) => {
      const organisations = await deps.repo.listOrganisations(ORGANISATION_LIMIT);
      const workspaces = await deps.repo.listWorkspacesForOrganisations(organisations.map((o) => o.id));
      const body: OrganisationsResponse = {
        organisations: organisations.map((o) => ({
          ...o,
          workspaces: workspaces.filter((w) => w.organisationId === o.id).sort((a, b) => a.name.localeCompare(b.name)),
        })),
      };
      res.json(body);
    }),
  );

  router.post(
    "/platform/organisations",
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const input = parseInput(createOrganisationRequestSchema, req.body, "body");
      const organisation = await deps.repo.createOrganisation({ ...input, createdBy: principal.uid });
      await deps.audit.record({
        action: "organisation.created",
        outcome: "success",
        actor: { uid: principal.uid, email: principal.email },
        target: { type: "organisation", id: organisation.id },
        organisationId: organisation.id,
        workspaceId: null,
        correlationId: req.correlationId,
        metadata: { slug: organisation.slug },
      });
      res.status(201).json({ organisation });
    }),
  );

  router.post(
    "/platform/organisations/:organisationId/workspaces",
    asyncHandler(async (req, res) => {
      const principal = requirePrincipal(req);
      const { organisationId } = parseInput(organisationParamsSchema, req.params, "params");
      const input = parseInput(createWorkspaceRequestSchema, req.body, "body");
      const workspace = await deps.repo.createWorkspace({ ...input, organisationId, createdBy: principal.uid });
      await deps.audit.record({
        action: "workspace.created",
        outcome: "success",
        actor: { uid: principal.uid, email: principal.email },
        target: { type: "workspace", id: workspace.id },
        organisationId,
        workspaceId: workspace.id,
        correlationId: req.correlationId,
        metadata: { slug: workspace.slug },
      });
      res.status(201).json({ workspace });
    }),
  );

  return router;
}
