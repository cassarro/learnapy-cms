import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@learnapy/server-core";
import { createApp } from "./app.js";
import type { AppDeps } from "./context.js";
import type { VerifiedIdentity } from "./auth/token-verifier.js";
import type { StudioRepository } from "./repositories/types.js";

const VALID = "valid-token-0123456789abcdef";
const UNVERIFIED = "unverified-token-0123456789abcdef";

function deps(overrides: Partial<AppDeps> = {}, platformRoles: string[] = []): AppDeps {
  const identities: Record<string, VerifiedIdentity> = {
    [VALID]: { uid: "u1", email: "u1@example.test", emailVerified: true, displayName: null },
    [UNVERIFIED]: { uid: "u2", email: "u2@example.test", emailVerified: false, displayName: null },
  };
  const repo = {
    isPlatformAdmin: vi.fn(async () => false),
    getPlatformRoles: vi.fn(async () => platformRoles),
    listActiveMembershipsForUser: vi.fn(async () => []),
    getWorkspaces: vi.fn(async () => []),
    listWorkspacesForOrganisations: vi.fn(async () => []),
    getOrganisations: vi.fn(async () => []),
    getWorkspace: vi.fn(async () => null),
  } as unknown as StudioRepository;
  return {
    config: {
      APP_ENV: "test",
      FIREBASE_PROJECT_ID: "demo-test",
      CORS_ORIGINS: ["http://localhost:5173"],
      REQUIRE_EMAIL_VERIFIED: true,
      SERVICE_VERSION: "test",
    },
    logger: createLogger({ service: "content-api", version: "test", level: "silent" }),
    verifier: {
      verify: async (token) => {
        const identity = identities[token];
        if (!identity) throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
        return identity;
      },
    },
    repo,
    audit: { record: vi.fn(async () => {}), listForWorkspace: vi.fn() },
    directory: { findByEmail: vi.fn(async () => null) },
    readinessChecks: { firestore: async () => true },
    ...overrides,
  };
}

describe("content-api app", () => {
  it("serves liveness without auth", async () => {
    const res = await request(createApp(deps())).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", service: "content-api", version: "test" });
  });

  it("reports readiness and failure", async () => {
    expect((await request(createApp(deps())).get("/readyz")).status).toBe(200);
    const res = await request(createApp(deps({ readinessChecks: { firestore: async () => false } }))).get("/readyz");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "not_ready", checks: { firestore: "error" } });
  });

  it("sets security headers", async () => {
    const res = await request(createApp(deps())).get("/healthz");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it.each([
    ["no header", undefined],
    ["wrong scheme", `Basic ${VALID}`],
    ["garbage token", "Bearer not-a-real-token-but-long-enough"],
  ])("rejects %s with 401", async (_label, header) => {
    const req = request(createApp(deps())).get("/v1/me");
    if (header) req.set("authorization", header);
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects unverified emails", async () => {
    const res = await request(createApp(deps())).get("/v1/me").set("authorization", `Bearer ${UNVERIFIED}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("returns NO_ACCESS for authenticated users without memberships", async () => {
    const res = await request(createApp(deps())).get("/api/v1/me").set("authorization", `Bearer ${VALID}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("NO_ACCESS");
  });

  it("lets curriculum staff without memberships in, with platform permissions but no workspaces", async () => {
    const res = await request(createApp(deps({}, ["curriculum_reviewer"]))).get("/v1/me").set("authorization", `Bearer ${VALID}`);
    expect(res.status).toBe(200);
    expect(res.body.platformRoles).toEqual(["curriculum_reviewer"]);
    expect(res.body.platformPermissions).toContain("canonical.review");
    expect(res.body.platformPermissions).not.toContain("canonical.sources.manage");
    expect(res.body.workspaces).toEqual([]);
  });

  it("does not open organisation administration to curriculum staff", async () => {
    const res = await request(createApp(deps({}, ["curriculum_admin"]))).get("/v1/platform/organisations").set("authorization", `Bearer ${VALID}`);
    expect(res.status).toBe(403);
  });

  it("returns 403 (not 404) for unknown workspaces to non-admins", async () => {
    const res = await request(createApp(deps())).get("/v1/workspaces/missing").set("authorization", `Bearer ${VALID}`);
    expect(res.status).toBe(403);
  });

  it("forbids platform routes to non-admins", async () => {
    const res = await request(createApp(deps())).get("/v1/platform/organisations").set("authorization", `Bearer ${VALID}`);
    expect(res.status).toBe(403);
  });

  it("only allows configured CORS origins", async () => {
    const allowed = await request(createApp(deps())).options("/v1/me").set("origin", "http://localhost:5173").set("access-control-request-method", "GET");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const denied = await request(createApp(deps())).options("/v1/me").set("origin", "https://evil.example").set("access-control-request-method", "GET");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
