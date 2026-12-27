import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One Vitest run covers every package; a package with its own
    // vitest.config.ts (the renderer, for its DOM environment) is used
    // as is.
    projects: ["packages/*"],
    coverage: {
      include: ["packages/*/src/**/*.ts"],
      // cli.ts only parses arguments and prints; test what it calls.
      exclude: ["packages/*/src/**/*.test.ts", "packages/*/src/cli.ts"],
      // Raise these as coverage rises; never lower them to pass.
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
