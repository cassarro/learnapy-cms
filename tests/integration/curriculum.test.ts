import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import request from "supertest";
import type { Express } from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildDeps, createApp, loadConfig } from "@learnapy/content-api";
import { C, drainJobs, enqueueJob, ingestUpload, loadRegistry, openReviewTask, type EngineContext, type StructuredInterpreter, layoutRulesInterpreter } from "@learnapy/curriculum-engine";
import { createLogger } from "@learnapy/server-core";
import { seedApp, seedEmulators } from "../../scripts/seed/seed.js";
import { engineContext, seedCurriculum } from "../../scripts/seed/curriculum.js";
import { createWorkerApp } from "../../services/content-worker/src/app.js";
import { curriculumTaskHandler, RUN_JOB_TASK, runJobEnvelope } from "../../services/content-worker/src/curriculum.js";
import { PROJECT_ID, signIn } from "../support/emulator.js";

/**
 * Curriculum engine validation scenarios (docs/CURRICULUM-ENGINE.md §14) against the
 * real Auth, Firestore and Storage emulators. A loopback HTTP server stands in for an
 * official publisher that permits automated access; the Malta source itself never
 * allows automated retrieval, which is tested as well.
 */

const ENGINE_DIR = new URL("../../packages/curriculum-engine/", import.meta.url).pathname;
const OFFICIAL_EXCERPT = readFileSync(`${ENGINE_DIR}fixtures/official/maths-y7-track-1.txt`, "utf8");
const SYNTHETIC_V2 = readFileSync(`${ENGINE_DIR}fixtures/synthetic/maths-y7-track-1-v2.txt`, "utf8");
const BANNER = "INTEGRATION TEST COPY - NOT AN OFFICIAL DOCUMENT";
const withBanner = (text: string) => text.replace("=== PAGE 1 ===\n", `=== PAGE 1 ===\n${BANNER}\n`);
const V1 = withBanner(OFFICIAL_EXCERPT);
const V1_FORMATTING = V1.replace("in figures and words.", "in Figures and Words.");
const V2 = withBanner(SYNTHETIC_V2);

const CW = "it-fw--mathematics--stage";
const LEVEL_1 = "it-fw--level-1";
const TRACK_1 = "it-fw--track-1";
const SOURCE = "it-fixture-publisher";
const DELIVERY_TOKEN = "integration-delivery-token-not-a-secret";

// ---------- fixture publisher ----------

interface Served {
  body: string;
  status?: number;
}
const served = new Map<string, Served>();
let indexStatus = 200;
let sendEtags = true;
let requests: string[] = [];
let server: http.Server;
let origin = "";

function startPublisher(): Promise<void> {
  server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    requests.push(path);
    if (path === "/curriculum/index.html") {
      if (indexStatus !== 200) return void res.writeHead(indexStatus).end("unavailable");
      const links = [...served.keys()].map((p) => `<li><a href="${p}">${p.split("/").pop()}</a></li>`).join("");
      return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<html><body><h2>Year 1</h2><ul>${links}</ul></body></html>`);
    }
    const doc = served.get(path);
    if (!doc) return void res.writeHead(404).end("not found");
    if (doc.status && doc.status !== 200) return void res.writeHead(doc.status).end("error");
    const etag = `"${Buffer.from(doc.body).toString("base64").length}-${doc.body.length}-${doc.body.charCodeAt(200)}"`;
    if (sendEtags && req.headers["if-none-match"] === etag) return void res.writeHead(304).end();
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", ...(sendEtags ? { etag } : {}) }).end(doc.body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
}

function registry() {
  const target = (levelId: string, trackId: string | null) => ({ curriculumWorkspaceId: CW, levelId, trackId, academicYear: "2025/26", language: "en", layoutProfile: "numbered-outcomes-by-strand" });
  return {
    taxonomy: {
      jurisdictions: [{ id: "it", name: "Integration test (synthetic)", countryCode: null, locales: ["en"] }],
      frameworks: [{ id: "it-fw", jurisdictionId: "it", name: "Integration framework", authority: "Learnapy tests", languages: ["en"], website: null }],
      subjects: [{ id: "it-fw--mathematics", frameworkId: "it-fw", slug: "mathematics", names: { en: "Mathematics (integration)" }, order: 1 }],
      stages: [{ id: "it-fw--stage", frameworkId: "it-fw", names: { en: "Stage" }, order: 1 }],
      levels: [1, 2, 3, 4].map((n) => ({ id: `it-fw--level-${n}`, frameworkId: "it-fw", stageId: "it-fw--stage", names: { en: `Level ${n}` }, order: n })),
      tracks: [{ id: TRACK_1, frameworkId: "it-fw", code: "Track 1", names: { en: "Track 1" }, order: 1, description: "Test track" }],
      curriculumWorkspaces: [
        { id: CW, jurisdictionId: "it", frameworkId: "it-fw", subjectId: "it-fw--mathematics", stageId: "it-fw--stage", levelIds: [1, 2, 3, 4].map((n) => `it-fw--level-${n}`), trackIds: [TRACK_1], language: "en", status: "active", coverageRequirements: {} },
      ],
    },
    sources: [
      {
        id: SOURCE,
        name: "Integration fixture publisher",
        authorityName: "Learnapy tests",
        jurisdictionId: "it",
        frameworkId: "it-fw",
        adapter: "html-index",
        sourceUrl: `${origin}/curriculum/index.html`,
        sourceType: "html_index",
        allowedDomains: ["127.0.0.1"],
        supportedSubjects: ["it-fw--mathematics"],
        supportedLevels: [],
        syncStrategy: "incremental",
        syncFrequency: "daily",
        access: { automated: "permitted", reason: "Loopback fixture server used by the integration tests.", evidenceUrl: null, reviewedAt: null, reviewedBy: null },
        licensing: { reuse: "restricted", notes: "Test data.", termsUrl: null },
        enabled: true,
        discovery: {
          maxDepth: 1,
          followLinks: [],
          documentLinks: [{ match: "\\.txt$", format: "text" }],
          classificationRules: [
            { allOf: ["it-maths-level-1"], target: target(LEVEL_1, TRACK_1) },
            { allOf: ["it-duplicate"], target: target("it-fw--level-2", TRACK_1) },
            { allOf: ["it-no-outcomes"], target: target("it-fw--level-3", null) },
          ],
        },
        limits: { requestsPerMinute: 120, requestTimeoutMs: 5000 },
      },
    ],
  };
}

// ---------- harness ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Firestore rows are asserted field by field
type Row = Record<string, any>;

let app: Express;
let ctx: EngineContext;
let clockOffsetMs = 0;
const tokens: Record<string, string> = {};
const USERS = ["admin", "manager", "creator", "viewer", "orgadmin", "curriculum", "curriculum-reviewer", "noaccess"] as const;
type User = (typeof USERS)[number];
const as = (u: User) => ({ authorization: `Bearer ${tokens[u]}` });
const get = (u: User, path: string) => request(app).get(`/v1${path}`).set(as(u));
const post = (u: User, path: string, body?: object) => request(app).post(`/v1${path}`).set(as(u)).send(body ?? {});
const put = (u: User, path: string, body: object) => request(app).put(`/v1${path}`).set(as(u)).send(body);
const MATHS_WS = "/workspaces/ws-primary-maths";

async function sync(): Promise<{ runId: string; run: Row }> {
  const res = await post("curriculum", `/curriculum/admin/sources/${SOURCE}/sync`);
  expect(res.status).toBe(202);
  await drainJobs(ctx);
  const run = (await ctx.db.collection(C.syncRuns).doc(res.body.runId).get()).data()!;
  return { runId: res.body.runId, run };
}

async function changeSetsFor(scopeLevel: string): Promise<Row[]> {
  const snap = await ctx.db.collection(C.changeSets).where("curriculumWorkspaceId", "==", CW).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Row).filter((s) => s["levelId"] === scopeLevel).sort((a, b) => String(a["createdAt"]).localeCompare(String(b["createdAt"])));
}

async function objectivesByCode(): Promise<Map<string, Row>> {
  const snap = await ctx.db.collection(C.objectives).where("curriculumWorkspaceId", "==", CW).where("levelId", "==", LEVEL_1).get();
  const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Row);
  return new Map(all.map((o) => [String(o["current"]["officialCode"]), o]));
}

async function revisionsOf(objectiveId: string): Promise<Row[]> {
  const snap = await ctx.db.collection(C.revisions).where("objectiveId", "==", objectiveId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Row).sort((a, b) => a["revisionNumber"] - b["revisionNumber"]);
}

beforeAll(async () => {
  await startPublisher();
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  served.set("/docs/it-maths-level-1.txt", { body: V1 });
  served.set("/docs/it-duplicate.txt", { body: OFFICIAL_EXCERPT });
  served.set("/docs/it-unclassified.txt", { body: V1.replace(BANNER, `${BANNER} (unclassified copy)`) });
  served.set("/docs/it-no-outcomes.txt", { body: "=== PAGE 1 ===\nIntroduction\nThis page lists no learning outcomes.\n" });

  await seedEmulators({ reset: true });
  await seedCurriculum(seedApp(), { preferLocalPdfs: false });
  ctx = { ...engineContext(seedApp()), allowPrivateHosts: true, now: () => new Date(Date.now() + clockOffsetMs) };
  await loadRegistry(ctx, registry());

  const config = loadConfig({
    APP_ENV: "test",
    PORT: "8998",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8085",
    CORS_ORIGINS: "http://localhost:5173",
    DELIVERY_DEV_TOKEN: DELIVERY_TOKEN,
  });
  app = createApp(buildDeps(config, createLogger({ service: "content-api", version: "test", level: "silent" })));
  for (const u of USERS) tokens[u] = await signIn(`${u}@learnapy.test`);
}, 180_000);

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

// ---------- scenarios ----------

describe("official source access", () => {
  it("refuses automated sync of curriculum.gov.mt and records the blocked attempt", async () => {
    const res = await post("curriculum", "/curriculum/admin/sources/mt-curriculum-gov-mt/sync");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SOURCE_ACCESS_NOT_PERMITTED");
    const runs = await get("curriculum", "/curriculum/admin/sources/mt-curriculum-gov-mt/sync-runs");
    expect(runs.body.runs.some((r: { status: string }) => r.status === "blocked")).toBe(true);
    const jobs = await ctx.db.collection(C.jobs).where("type", "==", "curriculum.sync-source").get();
    expect(jobs.docs.filter((d) => d.data()["payload"]["sourceId"] === "mt-curriculum-gov-mt")).toHaveLength(0);
  });

  it("rejects uploads whose official URL is outside the source's domains", async () => {
    const res = await request(app)
      .post("/v1/curriculum/admin/sources/mt-curriculum-gov-mt/uploads")
      .query({ url: "https://evil.example/syllabus.pdf", title: "Spoofed", curriculumWorkspaceId: "mt-lof--mathematics--years-7-8", levelId: "mt-lof--year-7", trackId: "mt-lof--track-1", layoutProfile: "numbered-outcomes-by-strand" })
      .set(as("curriculum"))
      .set("content-type", "text/plain")
      .send(V1);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");

    const badPattern = await request(app)
      .post("/v1/curriculum/admin/sources/mt-curriculum-gov-mt/uploads")
      .query({ url: "https://curriculum.gov.mt/syllabus.pdf", title: "Bad filter", curriculumWorkspaceId: "mt-lof--science--years-7-8", levelId: "mt-lof--year-7", layoutProfile: "unit-numbered-outcomes", excludeUnitPattern: "CCP(" })
      .set(as("curriculum"))
      .set("content-type", "text/plain")
      .send(V1);
    expect(badPattern.status).toBe(400);
    expect(badPattern.body.error.details[0].path).toContain("excludeUnitPattern");
  });

  it("only lets platform administrators record that automated access is permitted", async () => {
    const body = { access: { automated: "permitted", reason: "Written permission received", evidenceUrl: null } };
    expect((await put("curriculum", "/curriculum/admin/sources/mt-curriculum-gov-mt", body)).status).toBe(403);
  });
});

describe("initial import", () => {
  it("discovers, snapshots, extracts and proposes the first version without applying it", async () => {
    const { run } = await sync();
    expect(run["status"]).toBe("partial"); // the unclassified document is reported
    expect(run["stats"]).toMatchObject({ documentsDiscovered: 4, documentsNew: 2, documentsUnchanged: 1, documentsFailed: 1 });
    const [set] = await changeSetsFor(LEVEL_1);
    expect(set).toMatchObject({ status: "pending_review", material: true, baseVersionId: null });
    expect(set!["summary"]).toEqual({ new: 13 });
    expect((await objectivesByCode()).size).toBe(0); // nothing is live before review
  });

  it("never extracts a byte-identical duplicate of another official document", async () => {
    const docs = await get("curriculum", `/curriculum/admin/sources/${SOURCE}/documents`);
    const dup = docs.body.documents.find((d: { url: string }) => d.url.endsWith("it-duplicate.txt"));
    expect(dup.duplicateOfDocumentId).toBeTruthy();
    expect(await changeSetsFor("it-fw--level-2")).toHaveLength(0);
  });

  it("opens a classification review task for documents no rule matches, and imports nothing", async () => {
    const tasks = await get("curriculum", "/curriculum/admin/review-tasks?status=open&kind=classification_unresolved");
    expect(tasks.body.tasks.some((t: { title: string }) => t.title.includes("it-unclassified"))).toBe(true);
  });

  it("records a failed extraction with a review task and changes no objectives", async () => {
    const tasks = await get("curriculum", "/curriculum/admin/review-tasks?status=open&kind=extraction_failed");
    expect(tasks.body.tasks.some((t: { detail: string }) => t.detail.startsWith("NO_OBJECTIVES"))).toBe(true);
    expect(await changeSetsFor("it-fw--level-3")).toHaveLength(0);
  });

  it("does not let a workspace user see the unapproved candidate", async () => {
    const cat = await get("viewer", "/curriculum/catalog?workspaceId=ws-primary-maths");
    const it = cat.body.curricula.find((c: { id: string }) => c.id === CW);
    expect(it.activeObjectives).toBe(0);
    expect(it.pendingChangeSets).toBeNull();
    expect(cat.body.staff).toBe(false);
  });

  it("lets the reviewer approve; objectives become current with provenance", async () => {
    const [set] = await changeSetsFor(LEVEL_1);
    expect((await post("curriculum-reviewer", `/curriculum/admin/sources/${SOURCE}/sync`)).status).toBe(403);
    const res = await post("curriculum-reviewer", `/curriculum/admin/change-sets/${set!.id}/approve`, { reason: "Initial import checked against the PDF" });
    expect(res.status).toBe(202);
    await drainJobs(ctx);
    const objectives = await objectivesByCode();
    expect(objectives.size).toBe(13);
    const one = objectives.get("1")!;
    expect(one["current"]["officialWording"]).toBe("I can read and write whole numbers to 1000 in figures and words.");
    const [r1] = await revisionsOf(one.id);
    expect(r1).toMatchObject({ revisionNumber: 1, status: "current", sourceVerified: true, extractionVerified: true, approvedBy: "seed-curriculum-reviewer" });
    expect(r1!["sourceRef"]).toMatchObject({ url: `${origin}/docs/it-maths-level-1.txt`, page: 2 });
    expect(r1!["extraction"]).toMatchObject({ provider: "layout-rules" });
  });
});

describe("repeated sync", () => {
  it("uses the ETag and changes nothing when the document is unchanged", async () => {
    requests = [];
    const before = (await changeSetsFor(LEVEL_1)).length;
    const { run } = await sync();
    expect(run["stats"]["documentsUnchanged"]).toBeGreaterThanOrEqual(2);
    expect(run["stats"]["documentsNew"] + run["stats"]["documentsChanged"]).toBe(0);
    expect(await changeSetsFor(LEVEL_1)).toHaveLength(before);
  });

  it("falls back to the content hash when the server sends no ETag", async () => {
    sendEtags = false;
    const before = (await changeSetsFor(LEVEL_1)).length;
    const { run } = await sync();
    expect(run["stats"]["documentsChanged"]).toBe(0);
    expect(await changeSetsFor(LEVEL_1)).toHaveLength(before);
    sendEtags = true;
  });
});

describe("formatting-only change", () => {
  it("is applied automatically as a new revision, flagged as not reviewed", async () => {
    served.set("/docs/it-maths-level-1.txt", { body: V1_FORMATTING });
    const { run } = await sync();
    expect(run["stats"]["documentsChanged"]).toBe(1);
    const sets = await changeSetsFor(LEVEL_1);
    const latest = sets.at(-1)!;
    expect(latest).toMatchObject({ status: "auto_applied", material: false });
    expect(latest["summary"]).toMatchObject({ formatting_only: 1 });
    const one = (await objectivesByCode()).get("1")!;
    const revs = await revisionsOf(one.id);
    expect(revs.map((r) => [r["revisionNumber"], r["status"], r["changeType"]])).toEqual([
      [1, "superseded", "new"],
      [2, "current", "formatting_only"],
    ]);
    expect(revs[1]!["extractionVerified"]).toBe(false);
  });
});

describe("same URL, changed content", () => {
  let changeSetId = "";
  const ids: Record<string, string> = {};

  it("prepares synthetic aligned content in an organisation workspace", async () => {
    const links = await get("manager", `${MATHS_WS}/curriculum-links`);
    expect((await put("manager", `${MATHS_WS}/curriculum-links`, { curriculumWorkspaceIds: [...links.body.curriculumWorkspaceIds, CW] })).status).toBe(200);
    const objectives = await objectivesByCode();
    for (const code of ["3", "4", "6", "35"]) ids[code] = objectives.get(code)!.id;
    const created = await post("creator", `${MATHS_WS}/learning-packages`, { title: "Integration lesson", kind: "lesson", curriculumWorkspaceId: CW, levelId: LEVEL_1, trackId: TRACK_1 });
    expect(created.status).toBe(201);
    ids["pkg"] = created.body.package.id;
    const aligned = await put("creator", `${MATHS_WS}/learning-packages/${ids["pkg"]}/alignments`, {
      alignments: [
        { objectiveId: ids["3"]!, strength: "full" },
        { objectiveId: ids["4"]!, strength: "full" },
        { objectiveId: ids["6"]!, strength: "full" },
      ],
    });
    expect(aligned.status).toBe(200);
  });

  it("detects new, modified, renumbered, removed and unresolved objectives deterministically", async () => {
    served.set("/docs/it-maths-level-1.txt", { body: V2 });
    const { run } = await sync();
    expect(run["stats"]["documentsChanged"]).toBe(1);
    const latest = (await changeSetsFor(LEVEL_1)).at(-1)!;
    changeSetId = latest.id;
    expect(latest).toMatchObject({ status: "pending_review", material: true });
    expect(latest["summary"]).toMatchObject({ modified: 1, renumbered: 1, new: 1, removed: 1, unresolved: 1 });

    const detail = await get("curriculum-reviewer", `/curriculum/admin/change-sets/${changeSetId}`);
    const byType = (t: string) => detail.body.changes.filter((c: { type: string }) => c.type === t);
    expect(byType("modified")[0].objectiveId).toBe(ids["3"]);
    expect(byType("removed")[0].objectiveId).toBe(ids["4"]);
    expect(byType("renumbered")[0]).toMatchObject({ objectiveId: ids["6"], before: { officialCode: "6" }, after: { officialCode: "7" } });
    expect(byType("new")[0].after.officialCode).toBe("11");
    expect(byType("unresolved")[0].objectiveId).toBe(ids["35"]);
    for (const c of detail.body.changes) expect(c.explanation.length).toBeGreaterThan(5);
  });

  it("keeps the approved version live until a reviewer decides", async () => {
    const objectives = await objectivesByCode();
    expect(objectives.get("3")!["current"]["officialWording"]).toContain("up to 1000.");
    expect(objectives.get("4")!["status"]).toBe("active");
    expect(objectives.has("11")).toBe(false);
  });

  it("refuses approval while an unresolved change is undecided", async () => {
    const res = await post("curriculum-reviewer", `/curriculum/admin/change-sets/${changeSetId}/approve`, {});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("UNRESOLVED_CHANGES");
  });

  it("does not let curriculum readers or workspace roles approve", async () => {
    for (const u of ["manager", "viewer", "orgadmin", "noaccess"] as const) {
      expect((await post(u, `/curriculum/admin/change-sets/${changeSetId}/approve`, {})).status).toBe(403);
    }
  });

  it("applies the approved changes, preserves history and flags affected content", async () => {
    const detail = await get("curriculum-reviewer", `/curriculum/admin/change-sets/${changeSetId}`);
    const unresolved = detail.body.changes.find((c: { type: string }) => c.type === "unresolved");
    const res = await post("curriculum-reviewer", `/curriculum/admin/change-sets/${changeSetId}/approve`, { decisions: { [unresolved.index]: { decision: "accepted" } }, reason: "Checked" });
    expect(res.status).toBe(202);
    await drainJobs(ctx);

    const objectives = await objectivesByCode();
    const three = [...objectives.values()].find((o) => o.id === ids["3"])!;
    expect(three["current"]["officialWording"]).toContain("10 000");
    const revs = await revisionsOf(ids["3"]!);
    expect(revs.map((r) => [r["revisionNumber"], r["status"]])).toEqual([
      [1, "superseded"],
      [2, "current"],
    ]);
    expect(revs[0]!["officialWording"]).toContain("up to 1000."); // historical revision is untouched

    expect([...objectives.values()].find((o) => o.id === ids["4"])!["status"]).toBe("withdrawn");
    const six = [...objectives.values()].find((o) => o.id === ids["6"])!;
    expect(six["current"]["officialCode"]).toBe("7"); // stable ID survives renumbering
    expect(objectives.has("11")).toBe(true);

    const pkgs = await get("manager", `${MATHS_WS}/learning-packages`);
    const pkg = pkgs.body.packages.find((p: { id: string }) => p.id === ids["pkg"]);
    const status = (o: string) => pkg.alignments.find((a: { objectiveId: string }) => a.objectiveId === ids[o]).status;
    expect(status("3")).toBe("review_required");
    expect(status("4")).toBe("outdated");
    expect(status("6")).toBe("aligned");
    const reviews = await get("manager", `${MATHS_WS}/alignment-reviews`);
    expect(reviews.body.tasks.some((t: { refs: { packageId?: string } }) => t.refs.packageId === ids["pkg"])).toBe(true);

    const coverage = await get("manager", `${MATHS_WS}/coverage?curriculumWorkspaceId=${CW}`);
    const row = coverage.body.coverage[0].rows.find((r: { levelId: string }) => r.levelId === LEVEL_1);
    expect(row.affectedByChanges).toBeGreaterThan(0);
  });

  it("publishes the applied change set on the delivery feed", async () => {
    const res = await request(app).get("/delivery/v1/objective-changes").query({ since: "2000-01-01T00:00:00.000Z", curriculumWorkspaceId: CW }).set("authorization", `Bearer ${DELIVERY_TOKEN}`);
    expect(res.status).toBe(200);
    const set = res.body.changeSets.find((s: { changeSetId: string }) => s.changeSetId === changeSetId);
    expect(set.changes.map((c: { type: string }) => c.type).sort()).toEqual(expect.arrayContaining(["modified", "new", "removed", "renumbered"]));
    const modified = set.changes.find((c: { objectiveId: string; type: string }) => c.objectiveId === ids["3"] && c.type === "modified");
    expect(modified.fromRevisionId).toBe(`${ids["3"]}--r1`);
    expect(["retain", "retain_and_flag"]).toContain(modified.progressPolicy);
  });

  it("keeps historical revision IDs resolvable so learner progress against them is preserved", async () => {
    const res = await request(app).get(`/delivery/v1/objectives/${ids["3"]}`).set("authorization", `Bearer ${DELIVERY_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.objective.objectiveId).toBe(ids["3"]);
    expect(res.body.objective.revisionId).toBe(`${ids["3"]}--r2`);
    expect(res.body.revisions.map((r: { revisionId: string; status: string }) => [r.revisionId, r.status])).toEqual([
      [`${ids["3"]}--r1`, "superseded"],
      [`${ids["3"]}--r2`, "current"],
    ]);
    const removed = await request(app).get(`/delivery/v1/objectives/${ids["4"]}`).set("authorization", `Bearer ${DELIVERY_TOKEN}`);
    expect(removed.status).toBe(200);
    expect(removed.body.objective.status).toBe("withdrawn");
    expect(removed.body.revisions.length).toBeGreaterThan(0);
  });

  it("rolls back to the previous version without deleting the rolled-back revision", async () => {
    expect((await post("manager", `/curriculum/admin/change-sets/${changeSetId}/rollback`, { reason: "Wrong document" })).status).toBe(403);
    const res = await post("curriculum-reviewer", `/curriculum/admin/change-sets/${changeSetId}/rollback`, { reason: "Published in error" });
    expect(res.status).toBe(204);
    await drainJobs(ctx);
    const objectives = await objectivesByCode();
    const three = [...objectives.values()].find((o) => o.id === ids["3"])!;
    expect(three["current"]["officialWording"]).toContain("up to 1000.");
    expect(three["currentRevisionId"]).toBe(`${ids["3"]}--r1`);
    expect((await revisionsOf(ids["3"]!)).map((r) => r["status"])).toEqual(["current", "rolled_back"]);
    expect([...objectives.values()].find((o) => o.id === ids["4"])!["status"]).toBe("active");
    expect(objectives.get("11")!["status"]).toBe("withdrawn");

    const versions = await get("curriculum", `/curriculum/workspaces/${CW}/versions`);
    const statuses = versions.body.versions.filter((v: { levelId: string }) => v.levelId === LEVEL_1).map((v: { status: string }) => v.status);
    expect(statuses.filter((s: string) => s === "current")).toHaveLength(1);
    expect(statuses).toContain("rolled_back");

    // Workspace readers and the delivery API never see the rolled-back wording.
    const view = await get("viewer", `/curriculum/objectives/${ids["3"]}?workspaceId=ws-primary-maths`);
    expect(view.status).toBe(200);
    expect(view.body.revisions.map((r: { status: string }) => r.status)).not.toContain("rolled_back");
    const delivered = await request(app).get(`/delivery/v1/objectives/${ids["3"]}`).set("authorization", `Bearer ${DELIVERY_TOKEN}`);
    expect(delivered.body.revisions.map((r: { status: string }) => r.status)).not.toContain("rolled_back");
  });
});

describe("source outages", () => {
  it("marks a missing document unavailable but never withdraws its objectives", async () => {
    served.set("/docs/it-maths-level-1.txt", { body: V2, status: 404 });
    const activeBefore = [...(await objectivesByCode()).values()].filter((o) => o["status"] === "active").length;
    const { run } = await sync();
    expect(run["status"]).toBe("partial");
    expect(run["stats"]["documentsUnavailable"]).toBe(1);
    const docs = await get("curriculum", `/curriculum/admin/sources/${SOURCE}/documents`);
    expect(docs.body.documents.find((d: { url: string }) => d.url.endsWith("it-maths-level-1.txt")).status).toBe("unavailable");
    expect([...(await objectivesByCode()).values()].filter((o) => o["status"] === "active")).toHaveLength(activeBefore);
  });

  it("treats an unreachable index as an outage, not a withdrawal", async () => {
    indexStatus = 503;
    const before = (await changeSetsFor(LEVEL_1)).length;
    const { run } = await sync();
    expect(run["status"]).toBe("failed");
    const source = await get("curriculum", `/curriculum/admin/sources/${SOURCE}`);
    expect(["degraded", "failing"]).toContain(source.body.source.status);
    expect(await changeSetsFor(LEVEL_1)).toHaveLength(before);
    indexStatus = 200;
  });
});

describe("failed job recovery", () => {
  it("retries a provider failure with backoff and succeeds once the provider recovers", async () => {
    let healthy = false;
    const flaky: StructuredInterpreter = {
      provider: "integration-flaky",
      model: "flaky@1",
      async interpret(input) {
        if (!healthy) throw new Error("provider unavailable");
        return layoutRulesInterpreter().interpret(input);
      },
    };
    const flakyCtx: EngineContext = { ...ctx, interpreter: flaky };
    const out = await ingestUpload(flakyCtx, {
      sourceId: SOURCE,
      url: `${origin}/docs/uploaded-level-4.txt`,
      title: "Uploaded level 4",
      bytes: new TextEncoder().encode(V1.replace(BANNER, `${BANNER} (level 4)`)),
      contentType: "text/plain",
      classification: { curriculumWorkspaceId: CW, levelId: "it-fw--level-4", trackId: TRACK_1, academicYear: null, language: "en", layoutProfile: "numbered-outcomes-by-strand", layoutOptions: {} },
      uploadedBy: "seed-curriculum-admin",
      requestId: "it-flaky-upload",
    });
    await drainJobs(flakyCtx);
    const jobId = `curriculum.extract-document--${out.versionId}`;
    let job = (await ctx.db.collection(C.jobs).doc(jobId).get()).data()!;
    expect(job).toMatchObject({ status: "failed", attempts: 1 });
    expect(job["lastError"]).toContain("provider unavailable");
    expect(await changeSetsFor("it-fw--level-4")).toHaveLength(0);

    healthy = true;
    clockOffsetMs += 31_000; // past the first backoff step
    await drainJobs(flakyCtx);
    job = (await ctx.db.collection(C.jobs).doc(jobId).get()).data()!;
    expect(job).toMatchObject({ status: "succeeded", attempts: 2 });
    expect((await changeSetsFor("it-fw--level-4"))[0]).toMatchObject({ status: "pending_review" });
  });

  it("reclaims a job whose worker crashed mid-run once its lease expires", async () => {
    const jobId = await enqueueJob(ctx, "curriculum.recompute-coverage", "it-crashed", { workspaceId: "ws-primary-maths", curriculumWorkspaceId: CW });
    await ctx.db.collection(C.jobs).doc(jobId).update({ status: "running", attempts: 1, leaseUntil: new Date(Date.now() - 1000).toISOString() });
    await drainJobs(ctx);
    expect((await ctx.db.collection(C.jobs).doc(jobId).get()).data()).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("stops permanent failures, opens a task and lets an admin retry", async () => {
    const jobId = await enqueueJob(ctx, "curriculum.extract-document", "it-missing-version", { versionId: "does-not-exist" });
    await drainJobs(ctx);
    expect((await ctx.db.collection(C.jobs).doc(jobId).get()).data()!["status"]).toBe("dead");
    const health = await get("curriculum", "/curriculum/admin/health");
    expect(health.status).toBe(200);
    expect((await post("viewer", `/curriculum/admin/jobs/${jobId}/retry`)).status).toBe(403);
    expect((await post("curriculum", `/curriculum/admin/jobs/${jobId}/retry`)).status).toBe(202);
    expect((await ctx.db.collection(C.jobs).doc(jobId).get()).data()).toMatchObject({ status: "queued", attempts: 0 });
  });
});

describe("authorisation and isolation", () => {
  it.each(["/curriculum/admin/sources", "/curriculum/admin/change-sets", "/curriculum/admin/health", "/curriculum/admin/jobs"])("forbids %s to workspace roles", async (path) => {
    for (const u of ["manager", "viewer", "orgadmin", "noaccess"] as const) expect((await get(u, path)).status).toBe(403);
    expect((await get("curriculum-reviewer", path)).status).toBe(200);
  });

  it("forbids uploads and source changes to curriculum reviewers", async () => {
    expect((await put("curriculum-reviewer", `/curriculum/admin/sources/${SOURCE}`, { enabled: false })).status).toBe(403);
    const res = await request(app).post(`/v1/curriculum/admin/sources/${SOURCE}/uploads`).query({ url: `${origin}/x.txt`, title: "x", curriculumWorkspaceId: CW, levelId: LEVEL_1, layoutProfile: "numbered-outcomes-by-strand" }).set(as("curriculum-reviewer")).set("content-type", "text/plain").send(V1);
    expect(res.status).toBe(403);
  });

  it("requires a workspace the reader belongs to for non-staff reads", async () => {
    expect((await get("viewer", `/curriculum/workspaces/${CW}/objectives`)).status).toBe(403);
    expect((await get("viewer", `/curriculum/workspaces/${CW}/objectives?workspaceId=ws-other-org`)).status).toBe(403);
    expect((await get("viewer", `/curriculum/workspaces/${CW}/objectives?workspaceId=ws-primary-maths`)).status).toBe(200);
    expect((await get("noaccess", `/curriculum/catalog?workspaceId=ws-primary-maths`)).status).toBe(403);
  });

  it("keeps organisation content, alignments and reviews inside their organisation", async () => {
    expect((await get("manager", "/workspaces/ws-other-org/learning-packages")).status).toBe(403);
    expect((await get("manager", "/workspaces/ws-other-org/coverage")).status).toBe(403);
    expect((await put("admin", "/workspaces/ws-other-org/curriculum-links", { curriculumWorkspaceIds: [CW] })).status).toBe(200);
    const created = await post("admin", "/workspaces/ws-other-org/learning-packages", { title: "Other org lesson", kind: "lesson", curriculumWorkspaceId: CW, levelId: LEVEL_1, trackId: TRACK_1 });
    expect(created.status).toBe(201);
    const mine = await get("manager", `${MATHS_WS}/learning-packages`);
    expect(mine.body.packages.map((p: { id: string }) => p.id)).not.toContain(created.body.package.id);
    const foreignTask = "align--it-foreign-task";
    await openReviewTask(ctx, foreignTask, {
      kind: "alignment_review",
      priority: "normal",
      title: "Other organisation review",
      detail: "Belongs to ws-other-org",
      refs: { packageId: created.body.package.id },
      organisationId: "org-synthetic-other",
      workspaceId: "ws-other-org",
    });
    expect((await post("creator", `${MATHS_WS}/alignment-reviews/${foreignTask}/resolve`, { resolution: "confirm" })).status).toBe(404);
    expect((await ctx.db.collection(C.reviewTasks).doc(foreignTask).get()).data()!["status"]).toBe("open");
    const ours = await get("creator", `${MATHS_WS}/alignment-reviews`);
    expect(ours.body.tasks.map((t: { id: string }) => t.id)).not.toContain(foreignTask);
  });

  it("lets only curriculum managers change a workspace's curriculum selection", async () => {
    expect((await put("viewer", `${MATHS_WS}/curriculum-links`, { curriculumWorkspaceIds: [] })).status).toBe(403);
    expect((await put("manager", `${MATHS_WS}/curriculum-links`, { curriculumWorkspaceIds: ["does-not-exist"] })).status).toBe(400);
  });

  it("protects the delivery API with its own credentials", async () => {
    expect((await request(app).get("/delivery/v1/curricula")).status).toBe(401);
    expect((await request(app).get("/delivery/v1/curricula").set(as("admin"))).status).toBe(401);
    const ok = await request(app).get("/delivery/v1/curricula").set("authorization", `Bearer ${DELIVERY_TOKEN}`);
    expect(ok.status).toBe(200);
    expect(ok.body.curricula.map((c: { id: string }) => c.id)).toContain("mt-lof--mathematics--years-7-8");
  });
});

describe("scheduling, budgets and worker dispatch", () => {
  const level4Active = async () =>
    (await ctx.db.collection(C.objectives).where("curriculumWorkspaceId", "==", CW).where("levelId", "==", "it-fw--level-4").where("status", "==", "active").get()).size;

  it("holds a future-dated approval until its effective date, then the scheduler tick promotes it", async () => {
    const [set] = await changeSetsFor("it-fw--level-4");
    expect(set).toMatchObject({ status: "pending_review" });
    const effectiveFrom = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const res = await post("curriculum-reviewer", `/curriculum/admin/change-sets/${set!.id}/approve`, { effectiveFrom, reason: "Applies from next term" });
    expect(res.status).toBe(202);
    await drainJobs(ctx);
    const version = async () => (await ctx.db.collection(C.versions).doc(String(set!["candidateVersionId"])).get()).data()!;
    expect(await version()).toMatchObject({ status: "future", effectiveFrom });
    expect(await level4Active()).toBe(0);

    clockOffsetMs += 3 * 86_400_000;
    await enqueueJob(ctx, "curriculum.scheduler-tick", "it-promote", {});
    await drainJobs(ctx);
    expect((await version())["status"]).toBe("current");
    expect(await level4Active()).toBe(13);
  });

  it("defers extraction once the daily budget is spent, without using up attempts", async () => {
    const budgetCtx: EngineContext = { ...ctx, dailyExtractionBudget: 0 };
    const out = await ingestUpload(budgetCtx, {
      sourceId: SOURCE,
      url: `${origin}/docs/uploaded-budget.txt`,
      title: "Uploaded over budget",
      bytes: new TextEncoder().encode(V1.replace(BANNER, `${BANNER} (budget)`)),
      contentType: "text/plain",
      classification: { curriculumWorkspaceId: CW, levelId: "it-fw--level-3", trackId: TRACK_1, academicYear: null, language: "en", layoutProfile: "numbered-outcomes-by-strand", layoutOptions: {} },
      uploadedBy: "seed-curriculum-admin",
      requestId: "it-budget-upload",
    });
    await drainJobs(budgetCtx);
    const job = (await ctx.db.collection(C.jobs).doc(`curriculum.extract-document--${out.versionId}`).get()).data()!;
    expect(job).toMatchObject({ status: "queued", attempts: 0 });
    expect(job["lastError"]).toMatch(/budget/i);
    expect(String(job["runAfter"]) > ctx.now().toISOString()).toBe(true);
    expect(await changeSetsFor("it-fw--level-3")).toHaveLength(0);
  });

  it("runs a queued job when Cloud Tasks calls the worker's task endpoint", async () => {
    const worker = createWorkerApp({
      projectId: PROJECT_ID,
      version: "test",
      logger: createLogger({ service: "content-worker", version: "test", level: "silent" }),
      handlers: new Map([[RUN_JOB_TASK, curriculumTaskHandler(ctx)]]),
      readinessChecks: {},
    });
    const envelope = (jobId: string) => runJobEnvelope(jobId);

    const ok = await enqueueJob(ctx, "curriculum.recompute-coverage", "it-cloud-tasks", { workspaceId: "ws-primary-maths", curriculumWorkspaceId: CW });
    expect((await request(worker).post(`/tasks/${RUN_JOB_TASK}`).send(envelope(ok))).status).toBe(204);
    expect((await ctx.db.collection(C.jobs).doc(ok).get()).data()).toMatchObject({ status: "succeeded", attempts: 1 });

    // A permanent failure is final, so Cloud Tasks is told not to retry; the job is dead with its error recorded.
    const bad = await enqueueJob(ctx, "curriculum.extract-document", "it-cloud-tasks-missing", { versionId: "does-not-exist" });
    expect((await request(worker).post(`/tasks/${RUN_JOB_TASK}`).send(envelope(bad))).status).toBe(204);
    expect((await ctx.db.collection(C.jobs).doc(bad).get()).data()!["status"]).toBe("dead");
  });
});
