import { describe, expect, it } from "vitest";
import { z } from "zod";
import { baseEnvShape, EnvValidationError, parseEnv, refineBaseEnv } from "./env.js";

const schema = z.object(baseEnvShape).superRefine(refineBaseEnv);
const emulators = { FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099", FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085" };

describe("environment validation", () => {
  it("accepts a local emulator configuration", () => {
    const env = parseEnv(schema, { APP_ENV: "local", PORT: "8081", FIREBASE_PROJECT_ID: "demo-learnapy-cms", ...emulators });
    expect(env.PORT).toBe(8081);
    expect(env.FIRESTORE_DATABASE_ID).toBe("(default)");
  });

  it("rejects local configuration against a real project", () => {
    expect(() => parseEnv(schema, { APP_ENV: "local", PORT: "8081", FIREBASE_PROJECT_ID: "learnapy-prod", ...emulators })).toThrow(
      EnvValidationError,
    );
  });

  it("rejects production pointed at emulators", () => {
    expect(() => parseEnv(schema, { APP_ENV: "prod", PORT: "8080", FIREBASE_PROJECT_ID: "learnapy-cms-prod", ...emulators })).toThrow(
      /Emulator hosts must not be set/,
    );
  });

  it("accepts production without emulators", () => {
    expect(parseEnv(schema, { APP_ENV: "prod", PORT: "8080", FIREBASE_PROJECT_ID: "learnapy-cms-prod" }).APP_ENV).toBe("prod");
  });

  it("reports missing required values", () => {
    expect(() => parseEnv(schema, { APP_ENV: "prod" })).toThrow(/PORT/);
  });
});
