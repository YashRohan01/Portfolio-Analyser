import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = {
  target: process.env.API_PROXY_TARGET ?? "http://localhost:8000",
  rewrite: (path: string) => path.replace(/^\/api/, ""),
};

export default defineConfig({
  plugins: [react()],
  build: {
    assetsDir: "static", // /assets is a page of the app
    // What rarely changes has files of its own, so a new version of Kosh leaves them in the browser's cache
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|@tanstack)[\\/]/ },
            { name: "charts", test: /node_modules[\\/](recharts|d3-|victory-vendor|@reduxjs|redux|immer|reselect|es-toolkit|decimal)/ },
          ],
        },
      },
    },
  },
  // The browser only ever talks to port 5173. /api is passed on to the backend on port 8000.
  server: { port: 5173, strictPort: true, proxy: { "/api": api } },
  preview: { port: 4173, strictPort: true },
  test: { include: ["src/**/*.test.{ts,tsx}"], environment: "jsdom", globals: true, setupFiles: "./src/test/setup.ts", css: false },
});
