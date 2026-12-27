import { defineConfig } from "vite";

// The collector serves the build from the same origin as its API
// (docs/decisions/0012-localhost-server-security.md). In development,
// `pnpm --filter @precious-tokens/renderer dev` proxies /api to a
// collector started with `pnpm start --dev`.
export default defineConfig({
  server: {
    proxy: { "/api": "http://127.0.0.1:41437" },
  },
  build: {
    // No inline scripts or styles: the collector's CSP forbids them.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
