import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests. Run with `npm run test:e2e`, which wraps Playwright in
 * `firebase emulators:exec` so Auth and Firestore emulators are available.
 * Playwright starts the content API and the admin web dev server itself.
 */
const root = new URL("../..", import.meta.url).pathname;
const webUrl = `http://localhost:${process.env.ADMIN_WEB_PORT || "5173"}`;

export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "../../playwright-report" }]] : "list",
  globalSetup: "./global-setup.ts",
  use: {
    baseURL: webUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    {
      command: "node --env-file=.env.example --import tsx --conditions=@learnapy/source src/server.ts",
      cwd: `${root}services/content-api`,
      url: "http://127.0.0.1:8081/healthz",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { LOG_LEVEL: "warn", CORS_ORIGINS: webUrl },
    },
    {
      command: "npx vite --mode emulator",
      cwd: `${root}apps/admin-web`,
      url: webUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
