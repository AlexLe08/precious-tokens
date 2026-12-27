import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const home = join(root, ".logs/e2e-home");
const spool = join(home, "spool/claude-code");
const forwarder = join(root, "packages/statusline/forwarder.sh");

function fixture(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(root, "fixtures/claude-code/statusline", name), "utf8"),
  ) as Record<string, unknown>;
}

/** Runs the forwarder the way Claude Code does after a response. */
function statusLine(payload: Record<string, unknown>): void {
  const result = spawnSync("sh", [forwarder], {
    input: JSON.stringify(payload),
    env: { PATH: process.env.PATH, HOME: home, PRECIOUS_TOKENS_HOME: home },
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
}

function withContext(payload: Record<string, unknown>, pct: number) {
  const context = payload.context_window as Record<string, unknown>;
  return { ...payload, context_window: { ...context, used_percentage: pct } };
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const errors: string[] = [];

test.beforeEach(({ page }) => {
  errors.length = 0;
  // A CSP violation or script error shows up here.
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  for (const name of readdirSync(spool, { withFileTypes: false })) {
    rmSync(join(spool, String(name)), { force: true });
  }
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

test("explains how to start before any session reports", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No Claude Code session yet" }),
  ).toBeVisible();
  await expectAccessible(page);
});

test("shows a real payload as soon as the forwarder saves it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();

  statusLine(fixture("03-after-response.json"));

  await expect(page.getByRole("heading", { name: "demo" })).toBeVisible();
  await expect(
    page.getByRole("meter", { name: "Context window" }),
  ).toHaveAttribute("aria-valuenow", "3");
  await expect(
    page.getByRole("meter", { name: "5-hour limit" }),
  ).toHaveAttribute("aria-valuenow", "7");
  await expect(
    page.getByRole("meter", { name: "Weekly limit" }),
  ).toHaveAttribute("aria-valuenow", "37");
  await expect(page.getByText("28,117 of 1M tokens")).toBeVisible();
  await expect(page).toHaveTitle("ctx 3% · precious-tokens");
  await expectAccessible(page);
});

test("updates live and announces a threshold crossing", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  const payload = fixture("03-after-response.json");
  statusLine(payload);
  await expect(
    page.getByRole("meter", { name: "Context window" }),
  ).toHaveAttribute("aria-valuenow", "3");

  statusLine(withContext(payload, 85));

  await expect(
    page.getByRole("meter", { name: "Context window" }),
  ).toHaveAttribute("aria-valuenow", "85");
  // The figure says it in words too, not only in color.
  await expect(page.getByText("▲ High")).toBeVisible();
  // 3% to 85% crosses 50 and 80 at once; only the newest is spoken.
  await expect(page.getByRole("status")).toHaveText(
    "Context window passed 80%.",
  );
  await expectAccessible(page);
});

test("shows an unknown context as unknown, accessibly", async ({ page }) => {
  await page.goto("/");
  // The very first payload of a session has no context % yet.
  statusLine(fixture("01-session-start.json"));
  const meter = page.getByRole("meter", { name: "Context window" });
  await expect(meter).toHaveAttribute("aria-valuetext", "unknown");
  await expect(
    page.getByText(/Not reported until the first response/),
  ).toBeVisible();
  await expectAccessible(page);
});

test("passes accessibility checks in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  statusLine(withContext(fixture("03-after-response.json"), 97));
  await expect(page.getByText("⚠ Near the limit")).toBeVisible();
  await expectAccessible(page);
});

test("offers a labelled theme picker", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByLabel("Theme");
  await expect(picker).toHaveValue("dashboard");
  await picker.focus();
  await expect(picker).toBeFocused();
});

test("says so when the collector can't be reached", async ({ page }) => {
  await page.route("**/api/events", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText(/Can't reach the collector/)).toBeVisible();
  errors.length = 0;
});

test("charts today's tokens from the transcripts, with a table view", async ({
  page,
}) => {
  // A transcript as Claude Code writes it: one response on two lines.
  const line = JSON.stringify({
    type: "assistant",
    timestamp: new Date().toISOString(),
    requestId: "req_e2e",
    message: {
      id: "msg_e2e",
      model: "claude-opus-5-5",
      usage: {
        input_tokens: 1000,
        output_tokens: 234,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
      },
    },
  });
  const dir = join(home, "claude/projects/-e2e");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "session.jsonl"), `${line}\n${line}\n`);
  await page.goto("/");
  const card = page.getByRole("region", { name: "Tokens" });
  await expect(card.getByText("1.2K tokens")).toBeVisible();
  await expect(card.getByRole("img")).toHaveAccessibleName(
    /^Tokens per hour over the last 24 hours: 1\.2K in all/,
  );
  await card.getByText("Show as a table").click();
  await expect(card.getByRole("row")).toHaveCount(25);
  await expect(card.getByRole("list", { name: "By model" })).toContainText(
    "claude-opus-5-5",
  );
  await card.getByLabel("7 days").check();
  await expect(card.getByRole("row")).toHaveCount(8);
  await expectAccessible(page);
});
