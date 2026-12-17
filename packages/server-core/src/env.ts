import { z } from "zod";

export const APP_ENVS = ["local", "test", "dev", "staging", "prod"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

const EMULATOR_VARS = ["FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"] as const;

export const baseEnvShape = {
  APP_ENV: z.enum(APP_ENVS).default("local"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  LOG_PRETTY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  PORT: z.coerce.number().int().min(1).max(65535),
  SERVICE_VERSION: z.string().default("dev"),
  FIREBASE_PROJECT_ID: z.string().regex(/^[a-z][a-z0-9-]{4,29}$/, "Invalid Firebase project ID"),
  FIRESTORE_DATABASE_ID: z.string().min(1).default("(default)"),
  FIREBASE_AUTH_EMULATOR_HOST: z.string().optional(),
  FIRESTORE_EMULATOR_HOST: z.string().optional(),
  FIREBASE_STORAGE_EMULATOR_HOST: z.string().optional(),
};

const baseEnvSchema = z.object(baseEnvShape);
type BaseEnv = z.infer<typeof baseEnvSchema>;

/**
 * Safety rails shared by every service:
 * - local/test must use a `demo-` project with Auth + Firestore emulators (never real resources);
 * - staging/prod must never point at emulators.
 */
export function refineBaseEnv(env: BaseEnv, ctx: z.RefinementCtx): void {
  const usesEmulators = EMULATOR_VARS.some((k) => Boolean(env[k]));
  if (env.APP_ENV === "staging" || env.APP_ENV === "prod") {
    if (usesEmulators) {
      ctx.addIssue({ code: "custom", path: ["APP_ENV"], message: `Emulator hosts must not be set when APP_ENV=${env.APP_ENV}` });
    }
    if (env.FIREBASE_PROJECT_ID.startsWith("demo-")) {
      ctx.addIssue({ code: "custom", path: ["FIREBASE_PROJECT_ID"], message: "demo- projects are for local emulators only" });
    }
  }
  if (env.APP_ENV === "local" || env.APP_ENV === "test") {
    if (!env.FIREBASE_PROJECT_ID.startsWith("demo-")) {
      ctx.addIssue({ code: "custom", path: ["FIREBASE_PROJECT_ID"], message: "Local/test must use a demo- project ID" });
    }
    if (!env.FIREBASE_AUTH_EMULATOR_HOST || !env.FIRESTORE_EMULATOR_HOST) {
      ctx.addIssue({ code: "custom", path: ["FIRESTORE_EMULATOR_HOST"], message: "Local/test require Auth and Firestore emulator hosts" });
    }
  }
}

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join("\n  - ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv<T extends z.ZodType>(schema: T, source: Record<string, string | undefined>): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
  }
  return result.data;
}
