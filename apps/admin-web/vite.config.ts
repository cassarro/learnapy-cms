/// <reference types="vitest/config" />
import { defineConfig, defaultClientConditions, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { pickViteEnv, webConfigSchema } from "./src/config-schema.ts";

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
      host: "127.0.0.1",
      port: 5173,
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
