import { firebaseSnapshotStore, layoutRulesInterpreter } from "@learnapy/curriculum-engine";
import { checkFirestore, createLogger, initFirebase, type Logger } from "@learnapy/server-core";
import { deliveryVerifier } from "./auth/delivery-verifier.js";
import { SERVICE_NAME } from "./app.js";
import { firebaseTokenVerifier } from "./auth/token-verifier.js";
import type { ApiConfig } from "./config.js";
import type { AppDeps } from "./context.js";
import { firebaseUserDirectory, firestoreAuditRepository, firestoreStudioRepository } from "./repositories/firestore.js";

export function buildDeps(config: ApiConfig, logger?: Logger): AppDeps {
  const firebase = initFirebase({ projectId: config.FIREBASE_PROJECT_ID, databaseId: config.FIRESTORE_DATABASE_ID });
  const log = logger ?? createLogger({ service: SERVICE_NAME, version: config.SERVICE_VERSION, level: config.LOG_LEVEL, pretty: config.LOG_PRETTY });
  return {
    config,
    logger: log,
    curriculum: {
      engine: {
        db: firebase.firestore,
        snapshots: firebaseSnapshotStore(firebase.app, config.FIREBASE_STORAGE_BUCKET ?? `${config.FIREBASE_PROJECT_ID}.appspot.com`),
        // The API never extracts; extraction runs in content-worker.
        interpreter: layoutRulesInterpreter(),
        logger: log,
        now: () => new Date(),
        allowPrivateHosts: false,
        dailyExtractionBudget: 0,
      },
      delivery: deliveryVerifier({
        audience: config.DELIVERY_AUDIENCE ?? null,
        allowedServiceAccounts: config.DELIVERY_ALLOWED_SERVICE_ACCOUNTS,
        devToken: config.DELIVERY_DEV_TOKEN ?? null,
      }),
      maxDocumentBytes: config.CURRICULUM_MAX_DOCUMENT_BYTES,
    },
    verifier: firebaseTokenVerifier(firebase.auth),
    repo: firestoreStudioRepository(firebase.firestore),
    audit: firestoreAuditRepository(firebase.firestore),
    directory: firebaseUserDirectory(firebase.auth),
    readinessChecks: { firestore: () => checkFirestore(firebase.firestore) },
  };
}
