import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import { correlationId, errorHandler, notFoundHandler, requestLogger } from "@learnapy/server-core";
import { CORRELATION_ID_HEADER } from "@learnapy/content-contracts";
import type { AppDeps } from "./context.js";
import { authenticate } from "./middleware/authenticate.js";
import { healthRouter } from "./routes/health.js";
import { meRouter } from "./routes/me.js";
import { platformRouter } from "./routes/platform.js";
import { workspacesRouter } from "./routes/workspaces.js";
import { curriculumAdminRouter } from "./routes/curriculum/admin.js";
import { deliveryRouter } from "./routes/curriculum/delivery.js";
import { curriculumOrgRouter } from "./routes/curriculum/org.js";
import { curriculumReadRouter } from "./routes/curriculum/read.js";

export const SERVICE_NAME = "content-api";

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  app.use(helmet());
  app.use(correlationId());
  app.use(requestLogger(deps.logger, deps.config.FIREBASE_PROJECT_ID));
  app.use(healthRouter(SERVICE_NAME, deps.config.SERVICE_VERSION, deps.readinessChecks));

  // In production the SPA calls the API same-origin via the Hosting rewrite; CORS is an explicit allowlist.
  app.use(
    cors({
      origin: deps.config.CORS_ORIGINS,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["authorization", "content-type", CORRELATION_ID_HEADER],
      exposedHeaders: [CORRELATION_ID_HEADER],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  // Mounted at both /v1 and /api/v1 so the Firebase Hosting rewrite (/api/**) needs no path rewriting.
  const v1 = express.Router();
  v1.use(authenticate(deps));
  v1.use(meRouter(deps));
  v1.use(workspacesRouter(deps));
  v1.use(platformRouter(deps));
  if (deps.curriculum) {
    v1.use(curriculumReadRouter(deps));
    v1.use(curriculumAdminRouter(deps));
    v1.use(curriculumOrgRouter(deps));
  }
  app.use(["/v1", "/api/v1"], v1);
  // Server-to-server only (service-account OIDC); never reachable with a Studio session.
  if (deps.curriculum) app.use("/delivery/v1", deliveryRouter(deps));

  app.use(notFoundHandler());
  app.use(errorHandler());
  return app;
}
