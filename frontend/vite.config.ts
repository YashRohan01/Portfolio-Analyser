import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const api = {
  target: process.env.API_PROXY_TARGET ?? "http://localhost:8000",
  rewrite: (path: string) => path.replace(/^\/api/, ""),
};

/**
 * What the pages in the Android app may load and who they may talk to. Should somebody's text ever be run as a program,
 * it can't come from elsewhere, and can't send anything to anybody but Kosh's own server.
 * The website gets its rules from its web server, because they can say more there.
 */
const appRules = (): Plugin => {
  // kosh.apk and the test version can move to another server on the login page, so they have to be able to talk to any.
  // KOSH_FIXED_SERVER=true is for the version of the Play Store, which can't.
  const server = process.env.KOSH_FIXED_SERVER === "true" ? process.env.VITE_API_BASE_URL : undefined;
  const rules = {
    "default-src": "'none'",
    "script-src": "'self'",
    "style-src": "'self' 'unsafe-inline'", // the widths and colours of charts
    "img-src": "'self' data: https://cdn.jsdelivr.net https://*.brandfetch.io https://mf.nipponindiaim.com", // logos, as in nginx/headers.conf
    "font-src": "'self'",
    "connect-src": `'self' ${server?.startsWith("https://") ? new URL(server).origin : "http: https:"}`,
    "base-uri": "'none'",
    "form-action": "'self'",
  };
  const content = Object.entries(rules).map((rule) => rule.join(" ")).join("; ");
  return {
    name: "app-rules",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" }],
  };
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === "app" && appRules()],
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
  test: { include: ["src/**/*.test.{ts,tsx}"], environment: "jsdom", globals: true, setupFiles: "./src/test/setup.ts", css: false, env: { VITE_API_BASE_URL: "/api" } },
}));
