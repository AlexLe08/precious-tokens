import { describe, expect, it } from "vitest";
import type { ProviderState, SessionState, UsageState } from "./model.ts";
import {
  IDLE_AFTER_MS,
  buildThemeView,
  effectiveLimit,
  focusSession,
  isIdle,
} from "./view.ts";

function session(id: string, updatedAt: number): SessionState {
  return {
    id,
    label: id,
    model: "claude-opus-5-5",
    contextUsedPct: 10,
    contextTokens: 20_000,
    contextWindowSize: 200_000,
    costUsd: null,
    updatedAt,
  };
}

function provider(overrides: Partial<ProviderState> = {}): ProviderState {
  return {
    id: "claude-code",
    displayName: "Claude Code",
    capabilities: ["context", "limits"],
    limits: [],
    limitsUpdatedAt: null,
    sessions: [],
    tokensToday: null,
    burnRatePerHour: null,
    ...overrides,
  };
}

describe("effectiveLimit", () => {
  const limit = {
    kind: "5h" as const,
    usedPct: 42,
    resetsAt: 1_000,
    stale: false,
  };

  it("leaves a window alone before its reset", () => {
    expect(effectiveLimit(limit, 999)).toBe(limit);
  });

  it("makes a window's usage unknown and stale once its reset time passes", () => {
    expect(effectiveLimit(limit, 1_000)).toEqual({
      ...limit,
      usedPct: null,
      stale: true,
    });
  });

  it("never resets a window without a reset time", () => {
    const open = { ...limit, resetsAt: null };
    expect(effectiveLimit(open, Number.MAX_SAFE_INTEGER)).toBe(open);
  });
});

describe("isIdle", () => {
  it("turns idle exactly at the idle threshold", () => {
    expect(isIdle(session("a", 0), IDLE_AFTER_MS - 1)).toBe(false);
    expect(isIdle(session("a", 0), IDLE_AFTER_MS)).toBe(true);
  });
});

describe("focusSession", () => {
  const p = provider({
    sessions: [session("old", 1), session("new", 5), session("mid", 3)],
  });

  it("picks the most recently updated session", () => {
    expect(focusSession(p)?.id).toBe("new");
  });

  it("prefers a pinned session", () => {
    expect(focusSession(p, "old")?.id).toBe("old");
  });

  it("falls back when the pinned session is gone", () => {
    expect(focusSession(p, "gone")?.id).toBe("new");
  });

  it("returns null with no sessions", () => {
    expect(focusSession(provider())).toBeNull();
  });
});

describe("buildThemeView", () => {
  it("is empty without providers", () => {
    const view = buildThemeView({ generatedAt: 0, providers: [] }, 0);
    expect(view).toEqual({
      now: 0,
      provider: null,
      focus: null,
      focusIdle: false,
      limits: {},
      tokensToday: null,
      burnRatePerHour: null,
    });
  });

  it("keys limits by kind, rolled over at now, and marks an idle focus", () => {
    const state: UsageState = {
      generatedAt: 0,
      providers: [
        provider({
          limits: [
            { kind: "5h", usedPct: 80, resetsAt: 100, stale: false },
            { kind: "weekly", usedPct: 30, resetsAt: 10_000_000, stale: false },
          ],
          sessions: [session("s", 0)],
          tokensToday: 1234,
        }),
      ],
    };
    const view = buildThemeView(state, IDLE_AFTER_MS);
    expect(view.limits["5h"]).toMatchObject({ usedPct: null, stale: true });
    expect(view.limits.weekly).toMatchObject({ usedPct: 30, stale: false });
    expect(view.focus?.id).toBe("s");
    expect(view.focusIdle).toBe(true);
    expect(view.tokensToday).toBe(1234);
  });

  it("passes a pinned session through to the focus", () => {
    const state: UsageState = {
      generatedAt: 0,
      providers: [provider({ sessions: [session("a", 1), session("b", 2)] })],
    };
    expect(buildThemeView(state, 0, { pinnedSessionId: "a" }).focus?.id).toBe(
      "a",
    );
  });

  it("selects a provider by id", () => {
    const state: UsageState = {
      generatedAt: 0,
      providers: [provider(), provider({ id: "codex", displayName: "Codex" })],
    };
    expect(buildThemeView(state, 0, { providerId: "codex" }).provider?.id).toBe(
      "codex",
    );
    expect(
      buildThemeView(state, 0, { providerId: "nope" }).provider,
    ).toBeNull();
  });
});
