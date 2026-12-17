import { z } from "zod";

/**
 * Browser configuration. Everything here is PUBLIC and ends up in the bundle.
 * The schema is strict to stop server secrets being added as VITE_* variables.
 */
export const webConfigSchema = z
  .object({
    VITE_APP_ENV: z.enum(["local", "test", "dev", "staging", "prod"]),
    VITE_API_BASE_URL: z.string().min(1).default("/api"),
    VITE_FIREBASE_API_KEY: z.string().min(1),
    VITE_FIREBASE_AUTH_DOMAIN: z.string().min(1),
    VITE_FIREBASE_PROJECT_ID: z.string().min(1),
    VITE_FIREBASE_APP_ID: z.string().optional(),
    VITE_FIREBASE_AUTH_EMULATOR_URL: z.url().optional(),
  })
  .strict()
  .superRefine((env, ctx) => {
    const isProdLike = env.VITE_APP_ENV === "staging" || env.VITE_APP_ENV === "prod";
    if (isProdLike && env.VITE_FIREBASE_AUTH_EMULATOR_URL) {
      ctx.addIssue({ code: "custom", path: ["VITE_FIREBASE_AUTH_EMULATOR_URL"], message: "Must not be set for staging/prod" });
    }
    if (isProdLike && env.VITE_FIREBASE_PROJECT_ID.startsWith("demo-")) {
      ctx.addIssue({ code: "custom", path: ["VITE_FIREBASE_PROJECT_ID"], message: "demo- projects are for emulators only" });
    }
  });

export type WebConfig = z.infer<typeof webConfigSchema>;

export function pickViteEnv(env: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith("VITE_") && v !== ""));
}
