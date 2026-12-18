import { Router } from "express";
import type { HealthResponse, ReadinessResponse } from "@learnapy/content-contracts";
import { asyncHandler } from "@learnapy/server-core";

export function healthRouter(service: string, version: string, checks: Record<string, () => Promise<boolean>>): Router {
  const router = Router();

  router.get("/healthz", (_req, res) => {
    const body: HealthResponse = { status: "ok", service, version };
    res.json(body);
  });

  router.get(
    "/readyz",
    asyncHandler(async (_req, res) => {
      const entries = await Promise.all(
        Object.entries(checks).map(async ([name, check]) => [name, (await check().catch(() => false)) ? "ok" : "error"] as const),
      );
      const results = Object.fromEntries(entries);
      const ready = entries.every(([, v]) => v === "ok");
      const body: ReadinessResponse = { status: ready ? "ready" : "not_ready", checks: results };
      res.status(ready ? 200 : 503).json(body);
    }),
  );

  return router;
}
