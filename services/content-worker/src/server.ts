import { firebaseSnapshotStore, layoutRulesInterpreter, type EngineContext } from "@learnapy/curriculum-engine";
import { checkFirestore, createLogger, EnvValidationError, initFirebase, parseEnv } from "@learnapy/server-core";
import { createWorkerApp, SERVICE_NAME, type TaskHandler } from "./app.js";
import { workerEnvSchema } from "./config.js";
import { curriculumTaskHandler, RUN_JOB_TASK, startCurriculumLoops } from "./curriculum.js";

function main(): void {
  let config;
  try {
    config = parseEnv(workerEnvSchema, process.env);
  } catch (err) {
    if (err instanceof EnvValidationError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
  const logger = createLogger({ service: SERVICE_NAME, version: config.SERVICE_VERSION, level: config.LOG_LEVEL, pretty: config.LOG_PRETTY });
  const firebase = initFirebase({ projectId: config.FIREBASE_PROJECT_ID, databaseId: config.FIRESTORE_DATABASE_ID });
  const engine: EngineContext = {
    db: firebase.firestore,
    snapshots: firebaseSnapshotStore(firebase.app, config.FIREBASE_STORAGE_BUCKET ?? `${config.FIREBASE_PROJECT_ID}.appspot.com`),
    interpreter: layoutRulesInterpreter(),
    logger,
    now: () => new Date(),
    allowPrivateHosts: config.CURRICULUM_FETCH_ALLOW_PRIVATE_HOSTS,
    dailyExtractionBudget: config.CURRICULUM_DAILY_EXTRACTION_BUDGET,
  };
  const app = createWorkerApp({
    projectId: config.FIREBASE_PROJECT_ID,
    version: config.SERVICE_VERSION,
    logger,
    handlers: new Map<string, TaskHandler>([[RUN_JOB_TASK, curriculumTaskHandler(engine)]]),
    readinessChecks: { firestore: () => checkFirestore(firebase.firestore) },
  });
  const server = app.listen(config.PORT, (err?: Error) => {
    if (err) {
      logger.fatal({ err }, "content-worker failed to start");
      process.exit(1);
    }
    logger.info({ port: config.PORT, appEnv: config.APP_ENV }, "content-worker listening");
  });
  const stopLoops = startCurriculumLoops(engine, {
    pollIntervalMs: config.CURRICULUM_JOB_POLL_INTERVAL_MS,
    schedulerIntervalSeconds: config.SCHEDULER_INTERVAL_SECONDS,
    logger,
  });
  const shutdown = () => {
    stopLoops();
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main();
