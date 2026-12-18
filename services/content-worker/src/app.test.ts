import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@learnapy/server-core";
import { createWorkerApp, type TaskHandler } from "./app.js";

const logger = createLogger({ service: "content-worker", version: "test", level: "silent" });
const task = { taskId: "t1", taskType: "test.echo", workspaceId: "ws1", requestedBy: "u1", payload: {} };

function app(handlers = new Map<string, TaskHandler>()) {
  return createWorkerApp({ projectId: "demo-test", version: "test", logger, handlers, readinessChecks: { firestore: async () => true } });
}

describe("content-worker", () => {
  it("serves health and readiness", async () => {
    expect((await request(app()).get("/healthz")).body.service).toBe("content-worker");
    expect((await request(app()).get("/readyz")).body.status).toBe("ready");
  });

  it("rejects unregistered task types (no handlers exist in Phase 1)", async () => {
    const res = await request(app()).post("/tasks/test.echo").send(task);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("TASK_TYPE_NOT_REGISTERED");
  });

  it("validates the task envelope", async () => {
    const res = await request(app()).post("/tasks/test.echo").send({ ...task, taskId: "" });
    expect(res.status).toBe(400);
  });

  it("dispatches to a registered handler", async () => {
    const handler = vi.fn(async () => {});
    const res = await request(app(new Map([["test.echo", handler]]))).post("/tasks/test.echo").send(task);
    expect(res.status).toBe(204);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("rejects mismatched path and envelope task types", async () => {
    const res = await request(app(new Map([["test.echo", vi.fn()]]))).post("/tasks/other.type").send(task);
    expect(res.status).toBe(400);
  });
});
