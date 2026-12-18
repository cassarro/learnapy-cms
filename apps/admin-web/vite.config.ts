/// <reference types="vitest/config" />
import { defineConfig, defaultClientConditions, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { pickViteEnv, webConfigSchema } from "./src/config-schema.ts";

function devPort(value: string | undefined): number {
  if (value === undefined || value === "") return 5173;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`ADMIN_WEB_PORT must be an integer between 1 and 65535, got "${value}"`);
  }
  return port;
}

export default defineConfig(({ mode, command }) => {
  if (command === "build" && mode !== "test") {
    const result = webConfigSchema.safeParse(pickViteEnv(loadEnv(mode, process.cwd(), "VITE_")));
    if (!result.success) {
      throw new Error(`Invalid admin-web config for mode "${mode}":\n${result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
    }
  }
  const apiTarget = process.env.CONTENT_API_URL ?? "http://127.0.0.1:8081";
  return {
    plugins: [react(), tailwindcss()],
    resolve: { conditions: ["@learnapy/source", ...defaultClientConditions] },
    server: {
      // "localhost" binds the address the browser resolves first (often ::1), so another
      // server already on that address fails with EADDRINUSE instead of shadowing this one.
      host: "localhost",
      port: devPort(process.env.ADMIN_WEB_PORT),
      strictPort: true,
      proxy: { "/api": { target: apiTarget, changeOrigin: false } },
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
      strictPort: true,
      proxy: { "/api": { target: apiTarget, changeOrigin: false } },
    },
    build: { sourcemap: true, target: "es2022" },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      css: false,
    },
  };
});
