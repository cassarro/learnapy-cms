import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { asyncHandler, correlationId, errorHandler, notFoundHandler, requestLogger } from "./http.js";
import { forbidden, parseInput } from "./errors.js";
import { createLogger } from "./logger.js";

function app() {
  const a = express();
  a.use(correlationId());
  a.use(requestLogger(createLogger({ service: "test", version: "0", level: "silent" }), "demo-test"));
  a.use(express.json({ limit: "1kb" }));
  a.get("/forbidden", () => {
    throw forbidden("nope");
  });
  a.post(
    "/validate",
    asyncHandler(async (req, res) => {
      res.json(parseInput(z.object({ name: z.string().min(2) }).strict(), req.body, "body"));
    }),
  );
  a.get(
    "/boom",
    asyncHandler(async () => {
      throw new Error("secret internal detail");
    }),
  );
  a.use(notFoundHandler());
  a.use(errorHandler());
  return a;
}

describe("http foundation", () => {
  it("generates a correlation ID and echoes it in errors", async () => {
    const res = await request(app()).get("/forbidden");
    expect(res.status).toBe(403);
    expect(res.headers["x-correlation-id"]).toMatch(/[0-9a-f-]{36}/);
    expect(res.body.error).toEqual({ code: "FORBIDDEN", message: "nope", correlationId: res.headers["x-correlation-id"] });
  });

  it("propagates a well-formed inbound correlation ID and rejects malformed ones", async () => {
    const ok = await request(app()).get("/forbidden").set("x-correlation-id", "abc12345-trace");
    expect(ok.headers["x-correlation-id"]).toBe("abc12345-trace");
    const bad = await request(app()).get("/forbidden").set("x-correlation-id", "<script>");
    expect(bad.headers["x-correlation-id"]).not.toBe("<script>");
  });

  it("returns structured validation errors", async () => {
    const res = await request(app()).post("/validate").send({ name: "x", extra: true });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  it("handles malformed JSON and oversized bodies", async () => {
    const malformed = await request(app()).post("/validate").set("content-type", "application/json").send("{bad");
    expect(malformed.body.error.code).toBe("VALIDATION_FAILED");
    const large = await request(app()).post("/validate").send({ name: "x".repeat(5000) });
    expect(large.status).toBe(413);
  });

  it("hides internal error details", async () => {
    const res = await request(app()).get("/boom");
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("secret internal detail");
  });

  it("returns 404 envelopes for unknown routes", async () => {
    const res = await request(app()).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});
