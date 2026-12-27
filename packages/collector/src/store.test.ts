import type { SessionState, UsageEvent } from "@precious-tokens/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageStore, crossings } from "./store.ts";

const provider = { id: "p", displayName: "P", capabilities: [] };

function session(overrides: Partial<SessionState> = {}): SessionState {
  return {
    id: "s1",
    label: "demo",
    model: "Opus",
    contextUsedPct: 10,
    contextTokens: 1000,
    contextWindowSize: 200_000,
    costUsd: null,
    updatedAt: 1_000,
    ...overrides,
  };
}

function setup(start = 1_000) {
  let now = start;
  const store = new UsageStore(() => now);
  const events: UsageEvent[] = [];
  let changes = 0;
  store.onEvent((e) => events.push(e));
  store.onChange(() => changes++);
  store.registerProvider(provider);
  return {
    store,
    events,
    changes: () => changes,
    setNow: (n: number) => {
      now = n;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("crossings", () => {
  it("reports each threshold crossed, both ways", () => {
    expect(crossings(40, 85)).toEqual([
      { threshold: 50, direction: "up" },
      { threshold: 80, direction: "up" },
    ]);
    expect(crossings(96, 20)).toEqual([
      { threshold: 50, direction: "down" },
      { threshold: 80, direction: "down" },
      { threshold: 95, direction: "down" },
    ]);
    expect(crossings(50, 79)).toEqual([]);
    expect(crossings(null, 90)).toEqual([]);
    expect(crossings(90, null)).toEqual([]);
  });
});

describe("sessions", () => {
  it("announces a new session and threshold crossings once loaded", () => {
    const { store, events } = setup();
    store.upsertSession("p", session(), true);
    store.upsertSession(
      "p",
      session({ contextUsedPct: 82, updatedAt: 2_000 }),
      true,
    );
    expect(events).toEqual([
      { type: "sessionStarted", provider: "p", sessionId: "s1", at: 1_000 },
      {
        type: "thresholdCrossed",
        provider: "p",
        metric: "context",
        threshold: 50,
        direction: "up",
        at: 2_000,
      },
      {
        type: "thresholdCrossed",
        provider: "p",
        metric: "context",
        threshold: 80,
        direction: "up",
        at: 2_000,
      },
    ]);
  });

  it("announces nothing while loading existing state", () => {
    const { store, events, changes } = setup();
    store.upsertSession("p", session(), false);
    expect(events).toEqual([]);
    expect(changes()).toBeGreaterThan(0);
  });

  it("ignores a report older than the one it has", () => {
    const { store } = setup();
    store.upsertSession(
      "p",
      session({ updatedAt: 5_000, contextUsedPct: 40 }),
      false,
    );
    store.upsertSession(
      "p",
      session({ updatedAt: 4_000, contextUsedPct: 10 }),
      false,
    );
    expect(store.session("p", "s1")?.contextUsedPct).toBe(40);
  });

  it("lists sessions most recent first, and removes them", () => {
    const { store } = setup();
    store.upsertSession("p", session({ id: "a", updatedAt: 1 }), false);
    store.upsertSession("p", session({ id: "b", updatedAt: 3 }), false);
    store.upsertSession("p", session({ id: "c", updatedAt: 2 }), false);
    expect(store.snapshot().providers[0]?.sessions.map((s) => s.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
    expect(store.sessionsBefore("p", 3).map((s) => s.id)).toEqual(["a", "c"]);
    store.removeSession("p", "a");
    expect(store.session("p", "a")).toBeUndefined();
  });

  it("refuses an unknown provider", () => {
    const { store } = setup();
    expect(() => store.upsertSession("nope", session(), true)).toThrow(
      /Unknown provider/,
    );
  });
});

describe("limits", () => {
  const fiveHour = (usedPct: number, resetsAt: number) => ({
    kind: "5h" as const,
    usedPct,
    resetsAt,
    stale: false,
  });

  it("keeps windows a report leaves out, and ignores older reports", () => {
    const { store } = setup();
    store.setLimits(
      "p",
      [
        fiveHour(10, 50_000),
        { kind: "weekly", usedPct: 30, resetsAt: 90_000, stale: false },
      ],
      1_000,
      false,
    );
    store.setLimits("p", [fiveHour(20, 50_000)], 2_000, false);
    store.setLimits("p", [fiveHour(5, 50_000)], 1_500, false);
    const p = store.snapshot().providers[0];
    expect(p?.limits.map((l) => [l.kind, l.usedPct])).toEqual([
      ["5h", 20],
      ["weekly", 30],
    ]);
    expect(p?.limitsUpdatedAt).toBe(2_000);
  });

  it("announces threshold crossings of a window", () => {
    const { store, events } = setup();
    store.setLimits("p", [fiveHour(70, 50_000)], 1_000, true);
    store.setLimits("p", [fiveHour(81, 50_000)], 2_000, true);
    expect(events).toEqual([
      {
        type: "thresholdCrossed",
        provider: "p",
        metric: "5h",
        threshold: 80,
        direction: "up",
        at: 2_000,
      },
    ]);
  });

  it("shows a window past its reset as unknown and announces the reset on time", () => {
    const { store, events, setNow } = setup(1_000);
    store.setLimits("p", [fiveHour(90, 10_000)], 1_000, true);
    expect(events).toEqual([]);

    setNow(10_000);
    vi.advanceTimersByTime(9_000);
    expect(events).toEqual([
      { type: "limitReset", provider: "p", kind: "5h", at: 10_000 },
    ]);
    expect(store.snapshot().providers[0]?.limits[0]).toMatchObject({
      usedPct: null,
      stale: true,
    });

    // The next report starts the new window; the reset isn't announced twice.
    setNow(11_000);
    store.setLimits("p", [fiveHour(3, 28_000)], 11_000, true);
    expect(events).toHaveLength(1);
    expect(store.snapshot().providers[0]?.limits[0]).toMatchObject({
      usedPct: 3,
      stale: false,
    });
  });

  it("announces a rollover it learns of from a report", () => {
    const { store, events } = setup(1_000);
    store.setLimits("p", [fiveHour(60, 10_000)], 1_000, true);
    // A report arrives with the next window before the timer ran.
    store.setLimits("p", [fiveHour(2, 28_000)], 9_000, true);
    expect(events).toEqual([
      { type: "limitReset", provider: "p", kind: "5h", at: 9_000 },
      {
        type: "thresholdCrossed",
        provider: "p",
        metric: "5h",
        threshold: 50,
        direction: "down",
        at: 9_000,
      },
    ]);
    vi.advanceTimersByTime(30_000);
    expect(events.filter((e) => e.type === "limitReset")).toHaveLength(1);
  });

  it("stops its timer when closed", () => {
    const { store, events, setNow } = setup(1_000);
    store.setLimits("p", [fiveHour(10, 5_000)], 1_000, true);
    store.close();
    setNow(6_000);
    vi.advanceTimersByTime(10_000);
    expect(events).toEqual([]);
  });
});

describe("snapshot", () => {
  it("has no history figures yet", () => {
    const { store } = setup();
    expect(store.snapshot()).toEqual({
      generatedAt: 1_000,
      providers: [
        {
          ...provider,
          limits: [],
          limitsUpdatedAt: null,
          sessions: [],
          tokensToday: null,
          burnRatePerHour: null,
        },
      ],
    });
  });
});

describe("tokens from history", () => {
  it("shows them in the snapshot, and only changes when they move", () => {
    const store = new UsageStore(() => 1);
    store.registerProvider({ id: "p", displayName: "P", capabilities: [] });
    expect(store.snapshot().providers[0]).toMatchObject({
      tokensToday: null,
      burnRatePerHour: null,
    });
    let changes = 0;
    store.onChange(() => changes++);
    store.setTokens("p", 1200, 99.6);
    store.setTokens("p", 1200, 100.2);
    expect(changes).toBe(1);
    expect(store.snapshot().providers[0]).toMatchObject({
      tokensToday: 1200,
      burnRatePerHour: 100,
    });
    store.close();
  });
});
