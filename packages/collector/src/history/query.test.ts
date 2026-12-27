import { describe, expect, it } from "vitest";
import { HistoryDb, type UsageRecord } from "./db.ts";
import { boundaries, historyFor } from "./query.ts";

const now = new Date(2026, 11, 27, 14, 20).getTime();

function record(
  key: string,
  at: number,
  model: string,
  output: number,
): UsageRecord {
  return { key, at, model, input: 1, output, cacheCreation: 0, cacheRead: 0 };
}

describe("boundaries", () => {
  it("covers the last 24 local hours, ending with the current one", () => {
    const edges = boundaries("24h", now);
    expect(edges).toHaveLength(25);
    expect(edges.at(-2)).toBe(new Date(2026, 11, 27, 14).getTime());
    expect(edges[0]).toBe(new Date(2026, 11, 26, 15).getTime());
  });

  it("covers local days for a week and a month", () => {
    const week = boundaries("7d", now);
    expect(week).toHaveLength(8);
    expect(week[0]).toBe(new Date(2026, 11, 21).getTime());
    expect(week.at(-1)).toBe(new Date(2026, 11, 28).getTime());
    expect(boundaries("30d", now)).toHaveLength(31);
  });
});

describe("historyFor", () => {
  it("sums buckets into points, zeros included, and ranks models", () => {
    const db = new HistoryDb(":memory:");
    const today = new Date(2026, 11, 27, 9, 5).getTime();
    const yesterday = new Date(2026, 11, 26, 23, 50).getTime();
    db.ingest("f", { offset: 0, ino: 0 }, [
      record("a", today, "opus", 99),
      record("b", today + 60_000, "haiku", 9),
      record("c", yesterday, "opus", 199),
      // Older than the month: left out.
      record("d", new Date(2026, 9, 1).getTime(), "opus", 1000),
    ]);
    const day = historyFor(db, "claude-code", "24h", now);
    expect(day).toMatchObject({
      provider: "claude-code",
      range: "24h",
      step: "hour",
    });
    expect(day.points).toHaveLength(24);
    const nine = day.points.find(
      (p) => p.start === new Date(2026, 11, 27, 9).getTime(),
    );
    expect(nine).toEqual({
      start: nine?.start,
      tokens: 110,
      input: 2,
      output: 108,
      cacheCreation: 0,
      cacheRead: 0,
    });
    expect(day.points.filter((p) => p.tokens > 0)).toHaveLength(2);
    expect(day.models).toEqual([
      { model: "opus", tokens: 300 },
      { model: "haiku", tokens: 10 },
    ]);
    const week = historyFor(db, "claude-code", "7d", now);
    expect(week.step).toBe("day");
    expect(week.points.map((p) => p.tokens).slice(-2)).toEqual([200, 110]);
    expect(
      historyFor(db, "claude-code", "30d", now).points.reduce(
        (s, p) => s + p.tokens,
        0,
      ),
    ).toBe(310);
    db.close();
  });
});
