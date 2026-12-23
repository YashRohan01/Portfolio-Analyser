import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = {
  target: process.env.API_PROXY_TARGET ?? "http://localhost:8000",
  rewrite: (path: string) => path.replace(/^\/api/, ""),
};

export default defineConfig({
  plugins: [react()],
  build: { assetsDir: "static" }, // /assets is a page of the app
  // The browser only ever talks to port 5173. /api is passed on to the backend on port 8000.
  server: { port: 5173, strictPort: true, proxy: { "/api": api } },
  preview: { port: 4173, strictPort: true },
  test: { include: ["src/**/*.test.{ts,tsx}"], environment: "jsdom", globals: true, setupFiles: "./src/test/setup.ts", css: false, env: { VITE_API_BASE_URL: "/api" } },
});
