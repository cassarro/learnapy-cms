import { z } from "zod";
import { baseEnvShape, parseEnv, refineBaseEnv } from "@learnapy/server-core";

export const apiEnvSchema = z
  .object({
    ...baseEnvShape,
    CORS_ORIGINS: z
      .string()
      .default("")
      .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
      .pipe(z.array(z.url())),
    REQUIRE_EMAIL_VERIFIED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    FIREBASE_STORAGE_BUCKET: z.string().min(3).optional(),
    CURRICULUM_MAX_DOCUMENT_BYTES: z.coerce.number().int().min(1024).max(50 * 1024 * 1024).default(15 * 1024 * 1024),
    DELIVERY_AUDIENCE: z.string().optional(),
    DELIVERY_ALLOWED_SERVICE_ACCOUNTS: z
      .string()
      .default("")
      .transform((v) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
    DELIVERY_DEV_TOKEN: z.string().min(24, "DELIVERY_DEV_TOKEN must be at least 24 characters").optional(),
  })
  .superRefine((env, ctx) => {
    refineBaseEnv(env, ctx);
    if (env.DELIVERY_DEV_TOKEN && env.APP_ENV !== "local" && env.APP_ENV !== "test") {
      ctx.addIssue({ code: "custom", path: ["DELIVERY_DEV_TOKEN"], message: "The delivery development token is only allowed in local/test" });
    }
    if ((env.APP_ENV === "staging" || env.APP_ENV === "prod") && !env.REQUIRE_EMAIL_VERIFIED) {
      ctx.addIssue({ code: "custom", path: ["REQUIRE_EMAIL_VERIFIED"], message: "Must be true in staging/prod" });
    }
  });

export type ApiConfig = z.infer<typeof apiEnvSchema>;

export function loadConfig(source: Record<string, string | undefined> = process.env): ApiConfig {
  return parseEnv(apiEnvSchema, source);
}
