// Turns the store's 15-minute buckets into what /api/history serves:
// points per local hour or day, so a day starts at the user's midnight.

import type {
  History,
  HistoryPoint,
  HistoryRange,
} from "@precious-tokens/core";
import type { HistoryDb } from "./db.ts";
import { totalTokens } from "./db.ts";

/** The starts of `count` local hours or days ending with the current one, plus the end. */
export function boundaries(range: HistoryRange, now: number): number[] {
  const step = range === "24h" ? "hour" : "day";
  const count = range === "24h" ? 24 : range === "7d" ? 7 : 30;
  const d = new Date(now);
  if (step === "hour") d.setMinutes(0, 0, 0);
  else d.setHours(0, 0, 0, 0);
  // Stepped with the calendar, not by adding milliseconds, so a day
  // with a daylight-saving change is still one day.
  const advance = (n: number) =>
    step === "hour" ? d.setHours(d.getHours() + n) : d.setDate(d.getDate() + n);
  advance(-(count - 1));
  const out: number[] = [];
  for (let i = 0; i <= count; i++) {
    out.push(d.getTime());
    advance(1);
  }
  return out;
}

export function historyFor(
  db: HistoryDb,
  provider: string,
  range: HistoryRange,
  now: number,
): History {
  const edges = boundaries(range, now);
  const points: HistoryPoint[] = edges.slice(0, -1).map((start) => ({
    start,
    tokens: 0,
    input: 0,
    output: 0,
    cacheCreation: 0,
    cacheRead: 0,
  }));
  const models = new Map<string, number>();
  let i = 0;
  for (const b of db.buckets(edges[0] ?? 0, edges.at(-1) ?? 0)) {
    while (i < points.length - 1 && b.start >= (edges[i + 1] ?? Infinity)) i++;
    const point = points[i];
    if (!point) continue;
    const total = totalTokens(b);
    point.tokens += total;
    point.input += b.input;
    point.output += b.output;
    point.cacheCreation += b.cacheCreation;
    point.cacheRead += b.cacheRead;
    models.set(b.model, (models.get(b.model) ?? 0) + total);
  }
  return {
    provider,
    range,
    step: range === "24h" ? "hour" : "day",
    points,
    models: [...models]
      .map(([model, tokens]) => ({ model, tokens }))
      .sort((a, b) => b.tokens - a.tokens),
  };
}
