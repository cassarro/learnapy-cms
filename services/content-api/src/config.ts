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
  })
  .superRefine((env, ctx) => {
    refineBaseEnv(env, ctx);
    if ((env.APP_ENV === "staging" || env.APP_ENV === "prod") && !env.REQUIRE_EMAIL_VERIFIED) {
      ctx.addIssue({ code: "custom", path: ["REQUIRE_EMAIL_VERIFIED"], message: "Must be true in staging/prod" });
    }
  });

export type ApiConfig = z.infer<typeof apiEnvSchema>;

export function loadConfig(source: Record<string, string | undefined> = process.env): ApiConfig {
  return parseEnv(apiEnvSchema, source);
}
