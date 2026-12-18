import { z } from "zod";
import { baseEnvShape, checkFirestore, createLogger, EnvValidationError, initFirebase, parseEnv, refineBaseEnv } from "@learnapy/server-core";
import { createWorkerApp, SERVICE_NAME, type TaskHandler } from "./app.js";

const workerEnvSchema = z.object(baseEnvShape).superRefine(refineBaseEnv);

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
  const app = createWorkerApp({
    projectId: config.FIREBASE_PROJECT_ID,
    version: config.SERVICE_VERSION,
    logger,
    handlers: new Map<string, TaskHandler>(),
    readinessChecks: { firestore: () => checkFirestore(firebase.firestore) },
  });
  const server = app.listen(config.PORT, (err?: Error) => {
    if (err) {
      logger.fatal({ err }, "content-worker failed to start");
      process.exit(1);
    }
    logger.info({ port: config.PORT, appEnv: config.APP_ENV }, "content-worker listening");
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main();
