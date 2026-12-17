import { checkFirestore, createLogger, initFirebase, type Logger } from "@learnapy/server-core";
import { SERVICE_NAME } from "./app.js";
import { firebaseTokenVerifier } from "./auth/token-verifier.js";
import type { ApiConfig } from "./config.js";
import type { AppDeps } from "./context.js";
import { firebaseUserDirectory, firestoreAuditRepository, firestoreStudioRepository } from "./repositories/firestore.js";

export function buildDeps(config: ApiConfig, logger?: Logger): AppDeps {
  const firebase = initFirebase({ projectId: config.FIREBASE_PROJECT_ID, databaseId: config.FIRESTORE_DATABASE_ID });
  return {
    config,
    logger:
      logger ??
      createLogger({ service: SERVICE_NAME, version: config.SERVICE_VERSION, level: config.LOG_LEVEL, pretty: config.LOG_PRETTY }),
    verifier: firebaseTokenVerifier(firebase.auth),
    repo: firestoreStudioRepository(firebase.firestore),
    audit: firestoreAuditRepository(firebase.firestore),
    directory: firebaseUserDirectory(firebase.auth),
    readinessChecks: { firestore: () => checkFirestore(firebase.firestore) },
  };
}
