import type { UsageEvent } from "@precious-tokens/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Announcer,
  GATHER_MS,
  MIN_INTERVAL_MS,
  describeEvent,
} from "./announcer.ts";

type Crossing = Extract<UsageEvent, { type: "thresholdCrossed" }>;

const up = (metric: Crossing["metric"], threshold: number): Crossing => ({
  type: "thresholdCrossed",
  provider: "p",
  metric,
  threshold,
  direction: "up",
  at: 0,
});

describe("describeEvent", () => {
  it("speaks crossings upward, resets and compactions only", () => {
    expect(describeEvent(up("context", 80))).toBe("Context window passed 80%.");
    expect(describeEvent(up("weekly", 95))).toBe("Weekly limit passed 95%.");
    expect(describeEvent({ ...up("5h", 50), direction: "down" })).toBeNull();
    expect(
      describeEvent({ type: "limitReset", provider: "p", kind: "5h", at: 0 }),
    ).toBe("5-hour limit has reset.");
    expect(
      describeEvent({
        type: "compacted",
        provider: "p",
        sessionId: "s",
        at: 0,
      }),
    ).toBe("Context was compacted.");
    expect(
      describeEvent({
        type: "sessionStarted",
        provider: "p",
        sessionId: "s",
        at: 0,
      }),
    ).toBeNull();
  });
});

describe("Announcer", () => {
  let now = 0;
  let region: HTMLElement;
  let announcer: Announcer;
  beforeEach(() => {
    vi.useFakeTimers();
    now = 100_000;
    region = document.createElement("div");
    announcer = new Announcer(region, () => now);
  });
  afterEach(() => {
    announcer.stop();
    vi.useRealTimers();
  });
  const advance = (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
  };

  it("gathers one update's events, then waits out the interval", () => {
    announcer.announce(up("context", 50));
    advance(GATHER_MS + 100);
    expect(region.textContent).toBe("Context window passed 50%.");

    announcer.announce(up("5h", 80));
    advance(1_000);
    expect(region.textContent).toBe("Context window passed 50%.");
    advance(MIN_INTERVAL_MS);
    expect(region.textContent).toBe("5-hour limit passed 80%.");
  });

  it("says only the newest crossing of a metric", () => {
    announcer.announce(up("context", 50));
    announcer.announce(up("context", 80));
    advance(GATHER_MS + 100);
    expect(region.textContent).toBe("Context window passed 80%.");
  });

  it("sums up a burst instead of reading it all", () => {
    announcer.announce(up("context", 80));
    announcer.announce(up("5h", 80));
    announcer.announce(up("weekly", 95));
    announcer.announce({
      type: "compacted",
      provider: "p",
      sessionId: "s",
      at: 0,
    });
    advance(GATHER_MS + 100);
    expect(region.textContent).toBe(
      "Context was compacted. 3 other changes; see the page.",
    );
  });

  it("says nothing once stopped", () => {
    announcer.announce(up("context", 80));
    advance(GATHER_MS + 10);
    announcer.stop();
    advance(1_000);
    expect(region.textContent).toBe("");
  });

  it("ignores events it doesn't speak", () => {
    announcer.announce({ ...up("5h", 50), direction: "down" });
    advance(MIN_INTERVAL_MS);
    expect(region.textContent).toBe("");
  });
});
