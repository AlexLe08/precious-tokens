import {
  buildThemeView,
  type LimitWindow,
  type UsageState,
} from "@precious-tokens/core";
import type { ThemeContext } from "@precious-tokens/core/theme";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLEAR_SKY_MS,
  driftTop,
  flakeCount,
  snowfallTheme,
  snowmanHeight,
  wind,
} from "./snowfall.ts";

const now = 1_798_357_000_000;

function state(
  context: number | null,
  limits: LimitWindow[] = [
    { kind: "5h", usedPct: 50, resetsAt: now + 1, stale: false },
    { kind: "weekly", usedPct: 86, resetsAt: now + 1, stale: false },
  ],
  withSession = true,
): UsageState {
  return {
    generatedAt: now,
    providers: [
      {
        id: "claude-code",
        displayName: "Claude Code",
        capabilities: [],
        limits,
        limitsUpdatedAt: now,
        sessions: withSession
          ? [
              {
                id: "s",
                label: "demo",
                model: null,
                contextUsedPct: context,
                contextTokens: 1,
                contextWindowSize: 1,
                costUsd: null,
                updatedAt: now,
              },
            ]
          : [],
        tokensToday: null,
        burnRatePerHour: null,
      },
    ],
  };
}

function context(reducedMotion: boolean) {
  const frames: Array<(t: number) => void> = [];
  const ctx: ThemeContext = {
    reducedMotion,
    requestFrame: (cb) => frames.push(cb),
    history: async () => null,
  };
  return { ctx, frames };
}

/** jsdom has no canvas; this records what the theme draws. */
let texts: Array<{ text: string; color: unknown; y: number }>;
let gradients: string[][];
beforeEach(() => {
  texts = [];
  gradients = [];
  const g = {
    fillStyle: "" as unknown,
    strokeStyle: "",
    lineWidth: 0,
    lineJoin: "",
    font: "",
    textAlign: "",
    textBaseline: "",
    setTransform() {},
    fillRect() {},
    drawImage() {},
    beginPath() {},
    arc() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    strokeText() {},
    fillText(text: string, _x: number, y: number) {
      texts.push({ text, color: g.fillStyle, y });
    },
    createLinearGradient() {
      const stops: string[] = [];
      gradients.push(stops);
      return { addColorStop: (_: number, c: string) => stops.push(c) };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    g as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => vi.restoreAllMocks());

function drawn(): string[] {
  return texts.map((t) => t.text);
}

describe("snowfall geometry", () => {
  it("raises the drift with the context, from the ground up", () => {
    expect(driftTop(0, 1000)).toBe(940);
    expect(driftTop(null, 1000)).toBe(940);
    expect(driftTop(50, 1000)).toBeCloseTo(640);
    expect(driftTop(100, 1000)).toBeCloseTo(340);
  });

  it("grows the snowman over the week", () => {
    expect(snowmanHeight(0, 1000)).toBeCloseTo(120);
    expect(snowmanHeight(100, 1000)).toBeCloseTo(420);
    expect(snowmanHeight(null, 1000)).toBeCloseTo(120);
  });

  it("makes the storm stronger as the 5-hour limit fills", () => {
    expect(flakeCount(null)).toBe(20);
    expect(flakeCount(0)).toBe(20);
    expect(flakeCount(100)).toBe(240);
    expect(wind(0)).toBe(0);
    expect(wind(100)).toBe(90);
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

  it("labels each part, with an icon beside any warning color", () => {
    const theme = snowfallTheme(() => now);
    theme.mount(document.createElement("div"), context(true).ctx);
    theme.update(buildThemeView(state(86), now), null);
    expect(drawn()).toEqual(
      expect.arrayContaining([
        "Context 86% ▲",
        "Week 86% ▲",
        "Storm (5h) 50%",
        "50",
        "80",
        "95",
      ]),
    );
    expect(texts.find((t) => t.text === "Context 86% ▲")?.color).toBe(
      "#fbb315",
    );
    expect(texts.find((t) => t.text === "Storm (5h) 50%")?.color).toBe(
      "#ffffff",
    );
    texts = [];
    theme.update(buildThemeView(state(97), now), null);
    expect(drawn()).toContain("Context 97% ⚠");
  });

  it("says what isn't known, and leaves out what isn't reported", () => {
    const theme = snowfallTheme(() => now);
    theme.mount(document.createElement("div"), context(true).ctx);
    theme.update(buildThemeView(state(null, []), now), null);
    expect(drawn()).toContain("Context unknown");
    expect(
      drawn().some((t) => t.startsWith("Week") || t.startsWith("Storm")),
    ).toBe(false);
    texts = [];
    theme.update(buildThemeView(state(null, [], false), now), null);
    expect(drawn()).toContain("No session yet");
  });

  it("clears the sky for a while after a limit resets", () => {
    let time = now;
    const theme = snowfallTheme(() => time);
    theme.mount(document.createElement("div"), context(true).ctx);
    theme.update(buildThemeView(state(40), now), null);
    theme.onEvent?.({ type: "limitReset", provider: "p", kind: "5h", at: now });
    expect(drawn()).toContain("Limit reset: clear skies");
    // Each draw makes the sky gradient, then the drift's.
    expect(gradients.at(-2)).toEqual(["#7fb2e5", "#f6d7a7"]);
    texts = [];
    time = now + CLEAR_SKY_MS + 1;
    theme.update(buildThemeView(state(40), time), null);
    // The storm is back (its old window is past, so its % is unknown).
    expect(drawn()).toContain("Storm (5h) unknown");
    theme.onEvent?.({
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: now,
    });
  });

  it("keeps the snowman's label in view on a deep drift", () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    const theme = snowfallTheme(() => now);
    theme.mount(document.createElement("div"), context(true).ctx);
    const weekly: LimitWindow = {
      kind: "weekly",
      usedPct: 97,
      resetsAt: now + 1,
      stale: false,
    };
    theme.update(buildThemeView(state(97, [weekly]), now), null);
    const label = texts.find((t) => t.text.startsWith("Week"));
    expect(label?.y).toBeGreaterThanOrEqual(22);
  });

  it("brings the snow back when the clear morning ends", () => {
    vi.useFakeTimers();
    let time = now;
    const theme = snowfallTheme(() => time);
    theme.mount(document.createElement("div"), context(true).ctx);
    theme.update(buildThemeView(state(40), now), null);
    theme.onEvent?.({ type: "limitReset", provider: "p", kind: "5h", at: now });
    texts = [];
    time = now + CLEAR_SKY_MS + 100;
    vi.advanceTimersByTime(CLEAR_SKY_MS + 100);
    expect(drawn().some((t) => t.startsWith("Storm (5h)"))).toBe(true);
    theme.unmount();
    vi.useRealTimers();
  });

  it("refits the canvas when the pixel ratio changes", () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    // jsdom has neither matchMedia nor resolution queries; this keeps one
    // listener per query, as a browser does.
    const queries = new Map<string, Set<() => void>>();
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      addEventListener: (_: string, cb: () => void) => {
        const set = queries.get(media) ?? new Set();
        set.add(cb);
        queries.set(media, set);
      },
      removeEventListener: (_: string, cb: () => void) =>
        queries.get(media)?.delete(cb),
    }));
    const change = (ratio: number): void => {
      const old = `(resolution: ${globalThis.devicePixelRatio}dppx)`;
      vi.stubGlobal("devicePixelRatio", ratio);
      for (const cb of [...(queries.get(old) ?? [])]) cb();
    };
    const listening = (): string[] =>
      [...queries].filter(([, cbs]) => cbs.size > 0).map(([m]) => m);
    try {
      vi.stubGlobal("devicePixelRatio", 1);
      const { ctx, frames } = context(true);
      const container = document.createElement("div");
      const theme = snowfallTheme(() => now);
      theme.mount(container, ctx);
      theme.update(buildThemeView(state(40), now), null);
      const canvas = container.querySelector("canvas");
      expect(canvas?.width).toBe(700);
      expect(listening()).toEqual(["(resolution: 1dppx)"]);

      texts = [];
      change(2);
      expect(canvas?.width).toBe(1400);
      expect(canvas?.height).toBe(800);
      // Redrawn at once: with reduced motion, nothing else would.
      expect(drawn()).toContain("Context 40%");
      expect(frames).toHaveLength(0);
      expect(listening()).toEqual(["(resolution: 2dppx)"]);

      change(1.5);
      expect(canvas?.width).toBe(1050);
      expect(listening()).toEqual(["(resolution: 1.5dppx)"]);

      theme.unmount();
      expect(listening()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("animates on the engine's frames with full motion", () => {
    const theme = snowfallTheme();
    const { ctx, frames } = context(false);
    theme.mount(document.createElement("div"), ctx);
    theme.update(buildThemeView(state(86), now), null);
    expect(frames).toHaveLength(1);
    frames.shift()?.(16);
    frames.shift()?.(50);
    expect(frames).toHaveLength(1);
    // A second update doesn't start a second loop.
    theme.update(buildThemeView(state(10), now), null);
    expect(frames).toHaveLength(1);
    theme.unmount();
    frames.shift()?.(80);
    expect(frames).toHaveLength(0);
  });

  it("asks for no frames at all with reduced motion", () => {
    const theme = snowfallTheme();
    const { ctx, frames } = context(true);
    const container = document.createElement("div");
    theme.mount(container, ctx);
    theme.update(buildThemeView(state(86), now), null);
    theme.onEvent?.({
      type: "limitReset",
      provider: "p",
      kind: "weekly",
      at: now,
    });
    expect(frames).toHaveLength(0);
    expect(container.querySelector("canvas")?.dataset.motion).toBe("reduced");
  });
});
