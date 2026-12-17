import { getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

export interface FirebaseServices {
  app: App;
  auth: Auth;
  firestore: Firestore;
}

/**
 * Initialise the Firebase Admin SDK. Credentials come from Application Default
 * Credentials (the Cloud Run service account); no key files are used. When
 * emulator host variables are set, the SDK talks to the emulators instead.
 */
export function initFirebase(opts: { projectId: string; databaseId: string; appName?: string }): FirebaseServices {
  const name = opts.appName ?? "[DEFAULT]";
  const app = getApps().find((a) => a.name === name) ?? initializeApp({ projectId: opts.projectId }, name);
  const firestore = opts.databaseId === "(default)" ? getFirestore(app) : getFirestore(app, opts.databaseId);
  return { app, auth: getAuth(app), firestore };
}

/** Lightweight readiness probe: a bounded read that proves Firestore is reachable. */
export async function checkFirestore(firestore: Firestore, timeoutMs = 3000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      firestore.collection("_readiness").limit(1).get(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
