import type { Organisation, Principal, Workspace, WorkspaceAccess } from "@learnapy/domain";
import type { Logger } from "@learnapy/server-core";
import type { TokenVerifier, VerifiedIdentity } from "./auth/token-verifier.js";
import type { ApiConfig } from "./config.js";
import type { AuditRepository, StudioRepository, UserDirectory } from "./repositories/types.js";

export interface AppDeps {
  config: Pick<ApiConfig, "APP_ENV" | "FIREBASE_PROJECT_ID" | "CORS_ORIGINS" | "REQUIRE_EMAIL_VERIFIED" | "SERVICE_VERSION">;
  logger: Logger;
  verifier: TokenVerifier;
  repo: StudioRepository;
  audit: AuditRepository;
  directory: UserDirectory;
  readinessChecks: Record<string, () => Promise<boolean>>;
}

export interface AuthenticatedPrincipal extends Principal {
  identity: VerifiedIdentity;
}

export interface WorkspaceContext {
  workspace: Workspace;
  organisation: Organisation | null;
  access: WorkspaceAccess;
}

declare module "express-serve-static-core" {
  interface Request {
    principal?: AuthenticatedPrincipal;
    workspaceContext?: WorkspaceContext;
  }
}
