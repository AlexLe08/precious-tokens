import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const home = join(root, ".logs/e2e-home");

function statusLine(pct: number): void {
  const payload = JSON.parse(
    readFileSync(
      join(root, "fixtures/claude-code/statusline/03-after-response.json"),
      "utf8",
    ),
  ) as { context_window: Record<string, unknown> };
  payload.context_window.used_percentage = pct;
  spawnSync("sh", [join(root, "packages/statusline/forwarder.sh")], {
    input: JSON.stringify(payload),
    env: { PATH: process.env.PATH, HOME: home, PRECIOUS_TOKENS_HOME: home },
  });
}

test.describe("Snowfall", () => {
  test("shows the scene with every number written under it, and is remembered", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    statusLine(62);
    await page.goto("/");
    await page.getByLabel("Theme").selectOption("snowfall");
    const scene = page.locator("canvas.scene");
    await expect(scene).toBeVisible();
    await expect(scene).toHaveAttribute("data-motion", "full");
    const numbers = page.getByRole("region", { name: "All numbers" });
    await expect(numbers).toContainText("Context (demo) 62%");
    await expect(numbers).toContainText("5-hour limit 7%");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.reload();
    await expect(page.getByLabel("Theme")).toHaveValue("snowfall");
    await expect(page.locator("canvas.scene")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("holds still with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByLabel("Theme").selectOption("snowfall");
    await expect(page.locator("canvas.scene")).toHaveAttribute(
      "data-motion",
      "reduced",
    );
    // Nothing redraws between updates: two snapshots a moment apart match.
    const shot = () => page.locator("canvas.scene").screenshot();
    const first = await shot();
    await page.waitForTimeout(400);
    expect((await shot()).equals(first)).toBe(true);
  });
});

test.describe("RPG HUD", () => {
  test("shows the resources left, with numbers in words below", async ({
    page,
  }) => {
    statusLine(86);
    await page.goto("/");
    await page.getByLabel("Theme").selectOption("rpg-hud");
    await expect(page.locator(".rpg-mp .rpg-figure")).toHaveText("14 / 100");
    await expect(page.locator(".effect-mana-low")).toHaveText("▲ Low mana");
    await expect(
      page.getByRole("region", { name: "All numbers" }),
    ).toContainText("Context (demo) 86%, High");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test("drops its animations with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    statusLine(90);
    await page.goto("/");
    await page.getByLabel("Theme").selectOption("rpg-hud");
    const track = page.locator(".rpg-mp .rpg-track");
    await expect(track).toBeVisible();
    expect(
      await track.evaluate((el) => getComputedStyle(el).animationName),
    ).toBe("none");
  });
});
