import { defineConfig } from "vitest/config";
import { sourceConditions } from "../../vitest.shared.ts";

/** Runs against the Firebase emulators: `npm run test:integration` (firebase emulators:exec). */
export default defineConfig({
  ...sourceConditions,
  test: {
    root: new URL(".", import.meta.url).pathname,
    include: ["**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
