import { pickViteEnv, webConfigSchema, type WebConfig } from "./config-schema";

const parsed = webConfigSchema.safeParse(pickViteEnv(import.meta.env));

export const configError: string | null = parsed.success
  ? null
  : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");

export const config: WebConfig | null = parsed.success ? parsed.data : null;
