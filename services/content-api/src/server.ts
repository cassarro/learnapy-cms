import { EnvValidationError } from "@learnapy/server-core";
import { createApp } from "./app.js";
import { buildDeps } from "./bootstrap.js";
import { loadConfig } from "./config.js";

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof EnvValidationError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }
  const deps = buildDeps(config);
  const server = createApp(deps).listen(config.PORT, (err?: Error) => {
    if (err) {
      deps.logger.fatal({ err }, "content-api failed to start");
      process.exit(1);
    }
    deps.logger.info({ port: config.PORT, appEnv: config.APP_ENV, projectId: config.FIREBASE_PROJECT_ID }, "content-api listening");
  });

  const shutdown = (signal: string) => {
    deps.logger.info({ signal }, "shutting down");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main();
