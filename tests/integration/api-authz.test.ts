import request from "supertest";
import type { Express } from "express";
import { beforeAll, describe, expect, it } from "vitest";
import { getAuth } from "firebase-admin/auth";
import { buildDeps, createApp, loadConfig } from "@learnapy/content-api";
import { createLogger } from "@learnapy/server-core";
import { seedEmulators } from "../../scripts/seed/seed.js";
import { foreignProjectToken, PROJECT_ID, signIn } from "../support/emulator.js";

/**
 * Authentication and authorisation tests against the real Auth + Firestore
 * emulators. Every protected endpoint is exercised with allowed and denied roles.
 */

let app: Express;
const tokens: Record<string, string> = {};
const USERS = ["admin", "manager", "creator", "educator", "reviewer", "publisher", "noaccess", "unverified"] as const;
type UserKey = (typeof USERS)[number];

const as = (user: UserKey) => ({ authorization: `Bearer ${tokens[user]}` });
const MATHS = "/v1/workspaces/ws-primary-maths";

beforeAll(async () => {
  await seedEmulators({ reset: true });
  const config = loadConfig({
    APP_ENV: "test",
    PORT: "8999",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8085",
    CORS_ORIGINS: "http://localhost:5173",
  });
  app = createApp(buildDeps(config, createLogger({ service: "content-api", version: "test", level: "silent" })));
  for (const u of USERS) tokens[u] = await signIn(`${u}@learnapy.test`);
});

describe("health", () => {
  it("is ready when Firestore is reachable", async () => {
    const res = await request(app).get("/readyz");
    expect(res.status).toBe(200);
    expect(res.body.checks.firestore).toBe("ok");
  });
});

describe("authentication", () => {
  it("rejects requests without a token", async () => {
    const res = await request(app).get("/v1/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.body.error.correlationId).toBe(res.headers["x-correlation-id"]);
  });

  it("rejects garbage tokens", async () => {
    const res = await request(app).get("/v1/me").set("authorization", "Bearer abc.def.ghi-not-a-real-token");
    expect(res.status).toBe(401);
  });

  it("rejects tokens issued for another Firebase project", async () => {
    const res = await request(app).get("/v1/me").set("authorization", `Bearer ${foreignProjectToken()}`);
    expect(res.status).toBe(401);
  });

  it("rejects users whose email is not verified", async () => {
    const res = await request(app).get("/v1/me").set(as("unverified"));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("rejects authenticated users without any CMS membership", async () => {
    const res = await request(app).get("/v1/me").set(as("noaccess"));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("NO_ACCESS");
  });
});

describe("GET /v1/me", () => {
  it("returns every workspace for platform administrators", async () => {
    const res = await request(app).get("/v1/me").set(as("admin"));
    expect(res.status).toBe(200);
    expect(res.body.isPlatformAdmin).toBe(true);
    expect(res.body.workspaces.map((w: { workspace: { id: string } }) => w.workspace.id).sort()).toEqual([
      "ws-other-org",
      "ws-primary-maths",
      "ws-primary-science",
    ]);
  });

  it("returns only granted workspaces with role-derived permissions", async () => {
    const res = await request(app).get("/v1/me").set(as("creator"));
    expect(res.status).toBe(200);
    expect(res.body.isPlatformAdmin).toBe(false);
    expect(res.body.workspaces).toHaveLength(1);
    expect(res.body.workspaces[0].roles).toEqual(["content_creator"]);
    expect(res.body.workspaces[0].permissions).toContain("content.create");
    expect(res.body.workspaces[0].permissions).not.toContain("members.manage");
  });

  it("expands organisation-scoped memberships to the organisation's workspaces only", async () => {
    const res = await request(app).get("/v1/me").set(as("publisher"));
    const ids = res.body.workspaces.map((w: { workspace: { id: string } }) => w.workspace.id).sort();
    expect(ids).toEqual(["ws-primary-maths", "ws-primary-science"]);
  });
});

describe("workspace access", () => {
  it.each([
    ["creator", MATHS, 200],
    ["creator", "/v1/workspaces/ws-primary-science", 403],
    ["manager", "/v1/workspaces/ws-other-org", 403],
    ["publisher", "/v1/workspaces/ws-primary-science", 200],
    ["publisher", "/v1/workspaces/ws-other-org", 403],
    ["manager", "/v1/workspaces/does-not-exist", 403],
    ["admin", "/v1/workspaces/does-not-exist", 404],
    ["admin", "/v1/workspaces/ws-other-org", 200],
  ] as const)("%s GET %s -> %i", async (user, path, status) => {
    expect((await request(app).get(path).set(as(user))).status).toBe(status);
  });

  it("rejects malformed workspace IDs", async () => {
    const res = await request(app).get("/v1/workspaces/bad%20id").set(as("admin"));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("members", () => {
  it.each([
    ["manager", 200],
    ["admin", 200],
    ["creator", 403],
    ["educator", 403],
    ["reviewer", 403],
    ["publisher", 403],
  ] as const)("%s can list members -> %i", async (user, status) => {
    expect((await request(app).get(`${MATHS}/members`).set(as(user))).status).toBe(status);
  });

  it("lists organisation-scoped members alongside workspace members", async () => {
    const res = await request(app).get(`${MATHS}/members`).set(as("manager"));
    const publisher = res.body.members.find((m: { uid: string }) => m.uid === "seed-publisher");
    expect(publisher.scopeType).toBe("organisation");
  });

  it.each(["creator", "educator", "reviewer", "publisher"] as const)("%s cannot add members", async (user) => {
    const res = await request(app).post(`${MATHS}/members`).set(as(user)).send({ email: "noaccess@learnapy.test", roles: ["educator"] });
    expect(res.status).toBe(403);
  });

  it("supports the full grant → change → revoke lifecycle, effective immediately", async () => {
    const add = await request(app).post(`${MATHS}/members`).set(as("manager")).send({ email: "NoAccess@learnapy.test", roles: ["educator"] });
    expect(add.status).toBe(201);
    expect(add.body.member).toMatchObject({ uid: "seed-noaccess", roles: ["educator"], scopeType: "workspace" });

    const me = await request(app).get("/v1/me").set(as("noaccess"));
    expect(me.status).toBe(200);
    expect(me.body.workspaces[0].workspace.id).toBe("ws-primary-maths");

    const dup = await request(app).post(`${MATHS}/members`).set(as("manager")).send({ email: "noaccess@learnapy.test", roles: ["educator"] });
    expect(dup.status).toBe(409);

    const update = await request(app).put(`${MATHS}/members/seed-noaccess`).set(as("manager")).send({ roles: ["content_reviewer", "educator"] });
    expect(update.status).toBe(200);
    expect(update.body.member.roles).toEqual(["content_reviewer", "educator"]);

    const del = await request(app).delete(`${MATHS}/members/seed-noaccess`).set(as("manager"));
    expect(del.status).toBe(204);
    expect((await request(app).get("/v1/me").set(as("noaccess"))).status).toBe(403);
  });

  it("prevents changing or removing your own membership", async () => {
    expect((await request(app).put(`${MATHS}/members/seed-manager`).set(as("manager")).send({ roles: ["publisher"] })).status).toBe(403);
    expect((await request(app).delete(`${MATHS}/members/seed-manager`).set(as("manager"))).status).toBe(403);
    expect(
      (await request(app).post(`${MATHS}/members`).set(as("manager")).send({ email: "manager@learnapy.test", roles: ["publisher"] })).status,
    ).toBe(403);
  });

  it("never allows platform_admin to be granted through a membership", async () => {
    const res = await request(app).put(`${MATHS}/members/seed-creator`).set(as("manager")).send({ roles: ["platform_admin"] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("rejects unknown fields (mass assignment)", async () => {
    const res = await request(app).put(`${MATHS}/members/seed-creator`).set(as("manager")).send({ roles: ["educator"], status: "active", uid: "x" });
    expect(res.status).toBe(400);
  });

  it("returns 404 for emails without a Learnapy account", async () => {
    const res = await request(app).post(`${MATHS}/members`).set(as("manager")).send({ email: "nobody@learnapy.test", roles: ["educator"] });
    expect(res.status).toBe(404);
  });

  it("does not let a workspace manager manage another organisation's workspace", async () => {
    const res = await request(app).post("/v1/workspaces/ws-other-org/members").set(as("manager")).send({ email: "creator@learnapy.test", roles: ["educator"] });
    expect(res.status).toBe(403);
  });
});

describe("audit log", () => {
  it.each([
    ["manager", 200],
    ["publisher", 200],
    ["creator", 403],
    ["reviewer", 403],
  ] as const)("%s can read audit events -> %i", async (user, status) => {
    expect((await request(app).get(`${MATHS}/audit-events`).set(as(user))).status).toBe(status);
  });

  it("records membership changes and authorisation denials with actor and correlation ID", async () => {
    await request(app).get(`${MATHS}/members`).set(as("reviewer")).set("x-correlation-id", "test-denial-0001");
    const res = await request(app).get(`${MATHS}/audit-events?limit=100`).set(as("manager"));
    const actions = res.body.events.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["membership.created", "membership.roles_updated", "membership.removed", "authz.denied"]));
    const denial = res.body.events.find((e: { correlationId: string }) => e.correlationId === "test-denial-0001");
    expect(denial).toMatchObject({ outcome: "denied", actor: { uid: "seed-reviewer" }, metadata: { permission: "members.read" } });
  });

  it("paginates with a cursor", async () => {
    const first = await request(app).get(`${MATHS}/audit-events?limit=2`).set(as("manager"));
    expect(first.body.events).toHaveLength(2);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await request(app).get(`${MATHS}/audit-events?limit=2&cursor=${first.body.nextCursor}`).set(as("manager"));
    expect(second.body.events[0].id).not.toBe(first.body.events[0].id);
  });
});

describe("platform administration", () => {
  it.each(["manager", "creator", "publisher"] as const)("%s cannot access platform routes", async (user) => {
    expect((await request(app).get("/v1/platform/organisations").set(as(user))).status).toBe(403);
    expect((await request(app).post("/v1/platform/organisations").set(as(user)).send({ name: "X Org", slug: "x-org" })).status).toBe(403);
  });

  it("lets platform admins create organisations and workspaces", async () => {
    const org = await request(app).post("/v1/platform/organisations").set(as("admin")).send({ name: "Integration Org", slug: "integration-org", countryCode: "MT" });
    expect(org.status).toBe(201);
    const dup = await request(app).post("/v1/platform/organisations").set(as("admin")).send({ name: "Again", slug: "integration-org" });
    expect(dup.status).toBe(409);

    const ws = await request(app)
      .post(`/v1/platform/organisations/${org.body.organisation.id}/workspaces`)
      .set(as("admin"))
      .send({ name: "Integration Workspace", slug: "integration-ws", defaultLocale: "mt-MT" });
    expect(ws.status).toBe(201);

    const list = await request(app).get("/v1/platform/organisations").set(as("admin"));
    const created = list.body.organisations.find((o: { id: string }) => o.id === org.body.organisation.id);
    expect(created.workspaces.map((w: { slug: string }) => w.slug)).toEqual(["integration-ws"]);
  });

  it("validates platform input", async () => {
    const res = await request(app).post("/v1/platform/organisations").set(as("admin")).send({ name: "Bad", slug: "Not A Slug" });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe("body.slug");
  });
});

describe("session revocation", () => {
  it("rejects tokens after refresh tokens are revoked", async () => {
    const token = await signIn("educator@learnapy.test");
    expect((await request(app).get("/v1/me").set("authorization", `Bearer ${token}`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 1100));
    await getAuth().revokeRefreshTokens("seed-educator");
    expect((await request(app).get("/v1/me").set("authorization", `Bearer ${token}`)).status).toBe(401);
  });

  it("rejects tokens of disabled users", async () => {
    const token = await signIn("reviewer@learnapy.test");
    await getAuth().updateUser("seed-reviewer", { disabled: true });
    try {
      expect((await request(app).get("/v1/me").set("authorization", `Bearer ${token}`)).status).toBe(401);
    } finally {
      await getAuth().updateUser("seed-reviewer", { disabled: false });
    }
  });
});
