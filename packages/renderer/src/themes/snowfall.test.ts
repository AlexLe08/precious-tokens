import { buildThemeView, type UsageState } from "@precious-tokens/core";
import type { ThemeContext } from "@precious-tokens/core/theme";
import { describe, expect, it } from "vitest";
import {
  driftTop,
  flakeCount,
  icicleLength,
  snowfallTheme,
} from "./snowfall.ts";

const now = 1_798_357_000_000;
const state: UsageState = {
  generatedAt: now,
  providers: [
    {
      id: "claude-code",
      displayName: "Claude Code",
      capabilities: [],
      limits: [{ kind: "5h", usedPct: 50, resetsAt: now + 1, stale: false }],
      limitsUpdatedAt: now,
      sessions: [
        {
          id: "s",
          label: "demo",
          model: null,
          contextUsedPct: 86,
          contextTokens: 1,
          contextWindowSize: 1,
          costUsd: null,
          updatedAt: now,
        },
      ],
      tokensToday: null,
      burnRatePerHour: null,
    },
  ],
};

function context(reducedMotion: boolean) {
  const frames: Array<(t: number) => void> = [];
  const ctx: ThemeContext = {
    reducedMotion,
    requestFrame: (cb) => frames.push(cb),
  };
  return { ctx, frames };
}

describe("snowfall geometry", () => {
  it("raises the drift with the context, from the ground up", () => {
    expect(driftTop(0, 1000)).toBe(940);
    expect(driftTop(null, 1000)).toBe(940);
    expect(driftTop(50, 1000)).toBeCloseTo(640);
    expect(driftTop(100, 1000)).toBeCloseTo(340);
  });

  it("hangs longer icicles as limits are used", () => {
    expect(icicleLength(0, 1000)).toBe(0);
    expect(icicleLength(50, 1000)).toBeCloseTo(210);
    expect(icicleLength(null, 1000)).toBe(0);
  });

  it("snows harder as the context fills", () => {
    expect(flakeCount(null)).toBe(30);
    expect(flakeCount(0)).toBe(30);
    expect(flakeCount(100)).toBe(220);
    expect(flakeCount(50)).toBeGreaterThan(flakeCount(20));
  });
});

describe("snowfallTheme", () => {
  it("draws a decorative canvas, which the text layer explains", () => {
    const theme = snowfallTheme();
    expect(theme.manifest.showsAllNumbers).toBe(false);
    const container = document.createElement("div");
    theme.mount(container, context(false).ctx);
    const canvas = container.querySelector("canvas");
    expect(canvas?.getAttribute("aria-hidden")).toBe("true");
    expect(canvas?.dataset.motion).toBe("full");
    theme.unmount();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("animates on the engine's frames with full motion", () => {
    const theme = snowfallTheme();
    const { ctx, frames } = context(false);
    theme.mount(document.createElement("div"), ctx);
    theme.update(buildThemeView(state, now), null);
    expect(frames).toHaveLength(1);
    frames.shift()?.(16);
    expect(frames).toHaveLength(1);
    // A second update doesn't start a second loop.
    theme.update(buildThemeView(state, now), null);
    expect(frames).toHaveLength(1);
    theme.onEvent?.({
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: 0,
    });
    theme.unmount();
    frames.shift()?.(50);
    expect(frames).toHaveLength(0);
  });

  it("asks for no frames at all with reduced motion", () => {
    const theme = snowfallTheme();
    const { ctx, frames } = context(true);
    const container = document.createElement("div");
    theme.mount(container, ctx);
    theme.update(buildThemeView(state, now), null);
    theme.onEvent?.({
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: 0,
    });
    expect(frames).toHaveLength(0);
    expect(container.querySelector("canvas")?.dataset.motion).toBe("reduced");
  });
});
