import { getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { membershipId } from "@learnapy/domain";
import { SEED_ORGANISATIONS, SEED_PASSWORD, SEED_PROJECT_ID, SEED_USERS, SEED_WORKSPACES } from "./data.js";

export const EMULATOR_DEFAULTS = {
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085",
  FIREBASE_STORAGE_EMULATOR_HOST: "127.0.0.1:9199",
};

/** Point the Admin SDK at the emulators and refuse to run against anything else. */
export function ensureEmulatorEnv(projectId = SEED_PROJECT_ID): void {
  for (const [k, v] of Object.entries(EMULATOR_DEFAULTS)) process.env[k] ??= v;
  if (!projectId.startsWith("demo-")) throw new Error(`Refusing to seed non-demo project "${projectId}"`);
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("Refusing to seed without Auth and Firestore emulator hosts");
  }
}

export async function waitForEmulators(timeoutMs = 120_000): Promise<void> {
  ensureEmulatorEnv();
  const urls = [`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/`, `http://${process.env.FIRESTORE_EMULATOR_HOST}/`, `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/`];
  const deadline = Date.now() + timeoutMs;
  for (const url of urls) {
    for (;;) {
      try {
        // Any HTTP response means the emulator is listening (Storage answers 501 at its root).
        await fetch(url);
        break;
      } catch {
        // not up yet
      }
      if (Date.now() > deadline) throw new Error(`Timed out waiting for emulator at ${url}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

export async function resetEmulators(projectId = SEED_PROJECT_ID): Promise<void> {
  ensureEmulatorEnv(projectId);
  const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const fs = process.env.FIRESTORE_EMULATOR_HOST;
  await fetch(`http://${auth}/emulator/v1/projects/${projectId}/accounts`, { method: "DELETE" });
  await fetch(`http://${fs}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: "DELETE" });
  const storage = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  if (storage) await fetch(`http://${storage}/internal/reset`, { method: "POST" }).catch(() => undefined);
}

export function seedApp(projectId = SEED_PROJECT_ID): App {
  return getApps().find((a) => a.name === "seed") ?? initializeApp({ projectId }, "seed");
}

export async function seedEmulators(opts: { reset?: boolean; projectId?: string } = {}): Promise<void> {
  const projectId = opts.projectId ?? SEED_PROJECT_ID;
  ensureEmulatorEnv(projectId);
  if (opts.reset) await resetEmulators(projectId);

  const app = seedApp(projectId);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const now = Timestamp.now();
  const batch = db.batch();

  for (const o of SEED_ORGANISATIONS) {
    batch.set(db.collection("organisations").doc(o.id), {
      name: o.name, slug: o.slug, countryCode: o.countryCode, status: "active", createdAt: now, updatedAt: now, createdBy: "seed",
    });
  }
  for (const w of SEED_WORKSPACES) {
    const { id, ...rest } = w;
    batch.set(db.collection("workspaces").doc(id), { ...rest, status: "active", createdAt: now, updatedAt: now, createdBy: "seed" });
  }

  for (const u of SEED_USERS) {
    const props = { email: u.email, password: SEED_PASSWORD, displayName: u.displayName, emailVerified: u.emailVerified };
    try {
      await auth.updateUser(u.uid, props);
    } catch {
      await auth.createUser({ uid: u.uid, ...props });
    }
    if (u.platformRoles?.length) {
      batch.set(db.collection("platformRoles").doc(u.uid), { uid: u.uid, email: u.email, roles: u.platformRoles, grantedAt: now, grantedBy: "seed" });
    }
    if (u.platformAdmin) {
      batch.set(db.collection("platformAdmins").doc(u.uid), { uid: u.uid, email: u.email, grantedAt: now, grantedBy: "seed" });
    }
    for (const m of u.memberships) {
      batch.set(db.collection("memberships").doc(membershipId(m.scopeType, m.scopeId, u.uid)), {
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        scopeType: m.scopeType,
        scopeId: m.scopeId,
        organisationId: m.organisationId,
        roles: m.roles,
        status: "active",
        createdAt: now,
        updatedAt: now,
        createdBy: "seed",
        updatedBy: "seed",
      });
    }
  }
  await batch.commit();
}
