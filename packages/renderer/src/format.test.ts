import { describe, expect, it } from "vitest";
import { ago, duration, level, percent, tokens, usd } from "./format.ts";

describe("format", () => {
  it("rounds percentages and says when one is unknown", () => {
    expect(percent(41.6)).toBe("42%");
    expect(percent(0)).toBe("0%");
    expect(percent(null)).toBe("unknown");
  });

  it("writes token counts in full or short", () => {
    expect(tokens(28117)).toBe("28,117");
    expect(tokens(1_000_000, true)).toBe("1M");
    expect(tokens(200_000, true)).toBe("200K");
    expect(tokens(null)).toBe("unknown");
  });

  it("writes dollars, or nothing when there is no cost", () => {
    expect(usd(0.225008)).toBe("$0.23");
    expect(usd(null)).toBeNull();
  });

  it("rounds spans of time to what a glance needs", () => {
    const m = 60_000;
    expect(duration(-5)).toBe("under a minute");
    expect(duration(30_000)).toBe("under a minute");
    expect(duration(5 * m)).toBe("5m");
    expect(duration(120 * m)).toBe("2h");
    expect(duration(125 * m)).toBe("2h 5m");
    expect(duration(24 * 60 * m)).toBe("1d");
    expect(duration(28 * 60 * m)).toBe("1d 4h");
    expect(ago(1_000, 10_000)).toBe("just now");
    expect(ago(0, 3 * m)).toBe("3m ago");
  });

  it("marks high and critical values", () => {
    expect(level(null)).toBe("ok");
    expect(level(79.9)).toBe("ok");
    expect(level(80)).toBe("high");
    expect(level(94.9)).toBe("high");
    expect(level(95)).toBe("critical");
  });
});
