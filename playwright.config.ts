import { defineConfig, devices } from "@playwright/test";

const port = 41538;

// End-to-end tests run the real collector against a scratch home
// directory and feed it through the real status line forwarder.
export default defineConfig({
  testDir: "packages/renderer/e2e",
  // The tests share one collector, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "off",
    launchOptions: {
      // For machines whose preinstalled Chromium doesn't match this
      // Playwright's; unset, Playwright uses its own download.
      executablePath: process.env.PRECIOUS_TOKENS_E2E_CHROMIUM || undefined,
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `rm -rf .logs/e2e-home && mkdir -p .logs/e2e-home/claude/projects && node packages/collector/src/cli.ts start --port ${port}`,
    url: `http://127.0.0.1:${port}/api/state`,
    // Its own Claude folder too, so the real transcripts stay out of it.
    env: {
      PRECIOUS_TOKENS_HOME: ".logs/e2e-home",
      CLAUDE_CONFIG_DIR: ".logs/e2e-home/claude",
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
