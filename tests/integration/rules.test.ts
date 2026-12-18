import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, collection, getDocs, deleteDoc } from "firebase/firestore";
import { ref, getBytes, uploadString } from "firebase/storage";
import { PROJECT_ID } from "../support/emulator.js";

/** Browsers must never read or write CMS data directly (deny-by-default). */

let env: RulesTestEnvironment;

function hostPort(value: string | undefined, fallback: number) {
  const [host, port] = (value ?? `127.0.0.1:${fallback}`).split(":");
  return { host: host ?? "127.0.0.1", port: Number(port ?? fallback) };
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync("infrastructure/firebase/firestore.rules", "utf8"), ...hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8085) },
    storage: { rules: readFileSync("infrastructure/firebase/storage.rules", "utf8"), ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199) },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "platformAdmins/rules-admin"), { uid: "rules-admin" });
    await setDoc(doc(ctx.firestore(), "memberships/workspace_ws-rules_rules-user"), { uid: "rules-user", roles: ["curriculum_manager"] });
  });
});

afterAll(async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), "platformAdmins/rules-admin"));
    await deleteDoc(doc(ctx.firestore(), "memberships/workspace_ws-rules_rules-user"));
  });
  await env.cleanup();
});

const COLLECTIONS = [
  "organisations",
  "workspaces",
  "memberships",
  "platformAdmins",
  "auditEvents",
  "userProfiles",
  // Curriculum engine (Phase 2): served only through the API, never to browsers or the PWA directly.
  "platformRoles",
  "curriculumSources",
  "curriculumDocuments",
  "curriculumDocumentVersions",
  "learningObjectives",
  "objectiveRevisions",
  "curriculumVersions",
  "curriculumChangeSets",
  "curriculumJobs",
  "curriculumEvents",
  "learningPackages",
  "contentAlignments",
  "coverageSnapshots",
  "supplementaryObjectives",
];

describe("Firestore rules", () => {
  it.each(COLLECTIONS)("denies unauthenticated reads and writes on %s", async (name) => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(db, name)));
    await assertFails(setDoc(doc(db, `${name}/x`), { a: 1 }));
  });

  it.each(COLLECTIONS)("denies authenticated reads and writes on %s", async (name) => {
    const db = env.authenticatedContext("rules-user", { email_verified: true }).firestore();
    await assertFails(getDocs(collection(db, name)));
    await assertFails(setDoc(doc(db, `${name}/x`), { a: 1 }));
  });

  it("denies a user reading their own membership or self-granting admin", async () => {
    const db = env.authenticatedContext("rules-user").firestore();
    await assertFails(getDoc(doc(db, "memberships/workspace_ws-rules_rules-user")));
    await assertFails(setDoc(doc(db, "platformAdmins/rules-user"), { uid: "rules-user" }));
  });

  it("denies even platform administrators direct client access", async () => {
    const db = env.authenticatedContext("rules-admin").firestore();
    await assertFails(getDoc(doc(db, "platformAdmins/rules-admin")));
  });
});

describe("Storage rules", () => {
  it("denies unauthenticated and authenticated access", async () => {
    const anon = env.unauthenticatedContext().storage();
    const user = env.authenticatedContext("rules-user").storage();
    await assertFails(uploadString(ref(anon, "media/x.txt"), "x"));
    await assertFails(uploadString(ref(user, "media/x.txt"), "x"));
    await assertFails(getBytes(ref(user, "published/release.json")));
    await assertFails(getBytes(ref(user, "curriculum-snapshots/any")));
    await assertFails(uploadString(ref(user, "curriculum-snapshots/any"), "x"));
  });
});
