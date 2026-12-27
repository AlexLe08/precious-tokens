import {
  buildThemeView,
  type History,
  type HistoryRange,
  type UsageState,
} from "@precious-tokens/core";
import type { ThemeContext } from "@precious-tokens/core/theme";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HISTORY_EVERY_MS, dashboardTheme } from "./dashboard.ts";

const now = 1_798_357_000_000;

function state(tokensToday: number | null): UsageState {
  return {
    generatedAt: now,
    providers: [
      {
        id: "claude-code",
        displayName: "Claude Code",
        capabilities: [],
        limits: [],
        limitsUpdatedAt: null,
        sessions: [],
        tokensToday,
        burnRatePerHour: null,
      },
    ],
  };
}

function history(range: HistoryRange, tokens: number): History {
  return {
    provider: "claude-code",
    range,
    step: range === "24h" ? "hour" : "day",
    points: [
      {
        start: now,
        tokens,
        input: tokens,
        output: 0,
        cacheCreation: 0,
        cacheRead: 0,
      },
    ],
    models: [],
  };
}

afterEach(() => vi.useRealTimers());

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("dashboardTheme", () => {
  it("fetches history on mount, on a range change, and when tokens move", async () => {
    vi.useFakeTimers();
    let time = now;
    const asked: HistoryRange[] = [];
    const ctx: ThemeContext = {
      reducedMotion: false,
      requestFrame: () => {},
      history: async (range) => {
        asked.push(range);
        return history(range, 1000 * asked.length);
      },
    };
    const theme = dashboardTheme(() => time);
    const el = document.body.appendChild(document.createElement("div"));
    theme.mount(el, ctx);
    await settle();
    expect(asked).toEqual(["24h"]);
    expect(el.querySelector(".token-chart")).not.toBeNull();

    // Right after mount: a change waits for the interval to end.
    theme.update(buildThemeView(state(500), now), null);
    expect(asked).toEqual(["24h"]);
    expect(el.textContent).toContain("500 tokens");
    time += HISTORY_EVERY_MS;
    vi.advanceTimersByTime(HISTORY_EVERY_MS);
    await settle();
    expect(asked).toEqual(["24h", "24h"]);

    // The same total again asks for nothing.
    time += 10 * HISTORY_EVERY_MS;
    theme.update(buildThemeView(state(500), time), null);
    expect(asked).toHaveLength(2);
    theme.update(buildThemeView(state(900), time), null);
    expect(asked).toHaveLength(3);

    el.querySelector<HTMLInputElement>('input[value="30d"]')?.click();
    expect(asked.at(-1)).toBe("30d");
    theme.unmount();
    expect(el.children).toHaveLength(0);
  });

  it("draws only the latest answer, and nothing after unmount", async () => {
    const answers: Array<(h: History | null) => void> = [];
    const ctx: ThemeContext = {
      reducedMotion: false,
      requestFrame: () => {},
      history: () => new Promise((resolve) => answers.push(resolve)),
    };
    const theme = dashboardTheme();
    const el = document.body.appendChild(document.createElement("div"));
    theme.mount(el, ctx);
    el.querySelector<HTMLInputElement>('input[value="7d"]')?.click();
    answers[1]?.(history("7d", 7));
    answers[0]?.(history("24h", 24));
    await settle();
    expect(el.querySelector("thead th")?.textContent).toBe("Day");
    theme.unmount();
  });
});
