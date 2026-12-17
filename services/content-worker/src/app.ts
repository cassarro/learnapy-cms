import express, { Router, type Express } from "express";
import helmet from "helmet";
import { taskEnvelopeSchema, type HealthResponse, type ReadinessResponse, type TaskEnvelope } from "@learnapy/content-contracts";
import { AppError, asyncHandler, correlationId, errorHandler, notFoundHandler, parseInput, requestLogger, type Logger } from "@learnapy/server-core";

export const SERVICE_NAME = "content-worker";

export type TaskHandler = (task: TaskEnvelope, log: Logger) => Promise<void>;

export interface WorkerDeps {
  projectId: string;
  version: string;
  logger: Logger;
  /** Registered task handlers keyed by `taskType`. Empty in Phase 1. */
  handlers: ReadonlyMap<string, TaskHandler>;
  readinessChecks: Record<string, () => Promise<boolean>>;
}

/**
 * Cloud Tasks target. In production this service runs with internal ingress and
 * `--no-allow-unauthenticated`; only the Cloud Tasks service account may invoke it.
 */
export function createWorkerApp(deps: WorkerDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(correlationId());
  app.use(requestLogger(deps.logger, deps.projectId));

  app.get("/healthz", (_req, res) => {
    const body: HealthResponse = { status: "ok", service: SERVICE_NAME, version: deps.version };
    res.json(body);
  });
  app.get(
    "/readyz",
    asyncHandler(async (_req, res) => {
      const entries = await Promise.all(
        Object.entries(deps.readinessChecks).map(async ([k, check]) => [k, (await check().catch(() => false)) ? "ok" : "error"] as const),
      );
      const ready = entries.every(([, v]) => v === "ok");
      const body: ReadinessResponse = { status: ready ? "ready" : "not_ready", checks: Object.fromEntries(entries) };
      res.status(ready ? 200 : 503).json(body);
    }),
  );

  const tasks = Router();
  tasks.use(express.json({ limit: "256kb" }));
  tasks.post(
    "/tasks/:taskType",
    asyncHandler(async (req, res) => {
      const task = parseInput(taskEnvelopeSchema, req.body, "body");
      if (task.taskType !== req.params["taskType"]) {
        throw new AppError("VALIDATION_FAILED", "Path task type does not match envelope taskType");
      }
      const handler = deps.handlers.get(task.taskType);
      if (!handler) throw new AppError("TASK_TYPE_NOT_REGISTERED", `No handler registered for task type ${task.taskType}`);
      const log = req.log.child({ taskId: task.taskId, taskType: task.taskType, attempt: task.attempt });
      await handler(task, log);
      res.status(204).end();
    }),
  );
  app.use(tasks);

  app.use(notFoundHandler());
  app.use(errorHandler());
  return app;
}
