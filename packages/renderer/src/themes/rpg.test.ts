import {
  buildThemeView,
  type LimitWindow,
  type UsageState,
} from "@precious-tokens/core";
import { describe, expect, it } from "vitest";
import { EFFECT_MS, effects, experience, rpgTheme } from "./rpg.ts";

const now = 1_798_357_000_000;

function state(
  context: number | null,
  limits: LimitWindow[] = [
    { kind: "5h", usedPct: 30, resetsAt: now + 1, stale: false },
  ],
  tokensToday: number | null = null,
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
        sessions: [
          {
            id: "s",
            label: "demo",
            model: "Opus 5.5",
            contextUsedPct: context,
            contextTokens: 1,
            contextWindowSize: 1,
            costUsd: null,
            updatedAt: now,
          },
        ],
        tokensToday,
        burnRatePerHour: null,
      },
    ],
  };
}

const ctx = (reducedMotion: boolean) => ({
  reducedMotion,
  requestFrame: () => {
    throw new Error("the HUD needs no frames");
  },
  history: async () => null,
});

function mounted(at = now, reduced = false) {
  const theme = rpgTheme(() => at);
  const container = document.createElement("div");
  theme.mount(container, ctx(reduced));
  const bar = (key: string) => ({
    figure: container.querySelector(`.rpg-${key} .rpg-figure`)?.textContent,
    width: container.querySelector<HTMLElement>(`.rpg-${key} .rpg-fill`)?.style
      .inlineSize,
    classes: container.querySelector(`.rpg-${key}`)?.className,
  });
  const badges = () =>
    [...container.querySelectorAll(".effect")].map((e) => e.textContent);
  return { theme, container, bar, badges };
}

describe("rpgTheme", () => {
  it("shows MP as the context left and HP as the 5-hour limit left", () => {
    const { theme, container, bar } = mounted();
    theme.update(buildThemeView(state(86), now), null);
    expect(container.querySelector(".rpg-name")?.textContent).toBe("demo");
    expect(container.querySelector(".rpg-class")?.textContent).toBe(
      "Opus 5.5 adventurer",
    );
    expect(bar("mp")).toEqual({
      figure: "14 / 100",
      width: "14%",
      classes: "rpg-bar rpg-mp low",
    });
    expect(bar("hp").figure).toBe("70 / 100");
    // Not reported yet: unknown, not empty.
    expect(bar("sp")).toMatchObject({
      figure: "?",
      classes: "rpg-bar rpg-sp unknown",
    });
    expect(bar("xp")).toMatchObject({
      figure: "?",
      classes: "rpg-bar rpg-xp unknown",
    });
    expect(container.querySelector(".rpg")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("levels up with tokens, once history supplies them", () => {
    const { theme, bar } = mounted();
    theme.update(buildThemeView(state(10, [], 2_500_000), now), null);
    expect(bar("xp")).toMatchObject({ figure: "Level 3", width: "50%" });
    expect(experience(0)).toEqual({ level: 1, pct: 0 });
    expect(experience(null)).toBeNull();
  });

  it("says in words when mana or health runs low", () => {
    const { theme, badges } = mounted();
    theme.update(buildThemeView(state(85), now), null);
    expect(badges()).toEqual(["▲ Low mana"]);
    theme.update(buildThemeView(state(97), now), null);
    expect(badges()).toEqual(["⚠ Out of mana: compact soon"]);
    const hurt = (pct: number): LimitWindow[] => [
      { kind: "5h", usedPct: pct, resetsAt: now + 1, stale: false },
    ];
    theme.update(buildThemeView(state(10, hurt(85)), now), null);
    expect(badges()).toEqual(["▲ Wounded"]);
    theme.update(buildThemeView(state(10, hurt(96)), now), null);
    expect(badges()).toEqual(["⚠ Near defeat"]);
    const week = (pct: number): LimitWindow[] => [
      { kind: "weekly", usedPct: pct, resetsAt: now + 1, stale: false },
    ];
    theme.update(buildThemeView(state(10, week(86)), now), null);
    expect(badges()).toEqual(["▲ Tired"]);
    theme.update(buildThemeView(state(10, week(99)), now), null);
    expect(badges()).toEqual(["⚠ Exhausted"]);
    theme.update(buildThemeView(state(40), now), null);
    expect(badges()).toEqual([]);
  });

  it("rests at the inn on a reset and meditates on a compaction, for a while", () => {
    const { theme, badges, container } = mounted();
    theme.update(buildThemeView(state(0), now), null);
    theme.onEvent?.({
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: now,
    });
    theme.onEvent?.({ type: "limitReset", provider: "p", kind: "5h", at: now });
    theme.onEvent?.({
      type: "limitReset",
      provider: "p",
      kind: "spend",
      at: now,
    });
    theme.onEvent?.({
      type: "sessionStarted",
      provider: "p",
      sessionId: "s",
      at: now,
    });
    expect(badges()).toEqual([
      "Meditated: mana restored",
      "Rested at the inn: HP restored",
    ]);
    expect(
      container.querySelector(".rpg-hp")?.classList.contains("restored"),
    ).toBe(true);
    theme.update(buildThemeView(state(0), now + EFFECT_MS + 1), null);
    expect(badges()).toEqual([]);
  });

  it("starts before any session, and cleans up", () => {
    const { theme, container } = mounted(now, true);
    expect(container.querySelector(".rpg-name")?.textContent).toBe(
      "No adventurer yet",
    );
    expect(container.querySelector<HTMLElement>(".rpg")?.dataset.motion).toBe(
      "reduced",
    );
    theme.unmount();
    expect(container.children).toHaveLength(0);
  });
});

describe("effects", () => {
  it("marks an idle session as resting at camp", () => {
    const view = buildThemeView(state(10), now + 60 * 60_000);
    expect(effects(view, [])).toEqual([
      { id: "idle", text: "Resting at camp (idle)" },
    ]);
  });
});
