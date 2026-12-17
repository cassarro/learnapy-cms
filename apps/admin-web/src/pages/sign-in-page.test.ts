import { describe, expect, it } from "vitest";
import { safeRedirect } from "./sign-in-page";
import { webConfigSchema } from "../config-schema";

describe("safeRedirect", () => {
  it.each([
    [null, "/"],
    ["/w/ws1/overview", "/w/ws1/overview"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
  ])("%s -> %s", (input, expected) => {
    expect(safeRedirect(input)).toBe(expected);
  });
});

describe("web config", () => {
  const base = {
    VITE_APP_ENV: "prod",
    VITE_FIREBASE_API_KEY: "key",
    VITE_FIREBASE_AUTH_DOMAIN: "learnapy.firebaseapp.com",
    VITE_FIREBASE_PROJECT_ID: "learnapy-cms-prod",
  };

  it("accepts a production config", () => {
    expect(webConfigSchema.safeParse(base).success).toBe(true);
  });

  it("rejects emulator URLs and demo projects in production", () => {
    expect(webConfigSchema.safeParse({ ...base, VITE_FIREBASE_AUTH_EMULATOR_URL: "http://127.0.0.1:9099" }).success).toBe(false);
    expect(webConfigSchema.safeParse({ ...base, VITE_FIREBASE_PROJECT_ID: "demo-x" }).success).toBe(false);
  });

  it("rejects unknown VITE_ variables so secrets cannot be smuggled into the bundle", () => {
    expect(webConfigSchema.safeParse({ ...base, VITE_SERVICE_ACCOUNT_KEY: "secret" }).success).toBe(false);
  });
});
