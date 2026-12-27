// Token history as the collector serves it (GET /api/history) and themes
// read it: points over a range, and each model's share
// (docs/decisions/0014-history-store-in-node-sqlite.md).

export const HISTORY_RANGES = ["24h", "7d", "30d"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export function isHistoryRange(value: unknown): value is HistoryRange {
  return (HISTORY_RANGES as readonly unknown[]).includes(value);
}

export interface HistoryPoint {
  /** Start of the point's hour (24h) or local day (7d, 30d), epoch ms. */
  start: number;
  /** All kinds added up, as ccusage counts them. */
  tokens: number;
  input: number;
  output: number;
  cacheCreation: number;
  cacheRead: number;
}

export interface History {
  provider: string;
  range: HistoryRange;
  /** "hour" for 24h, "day" for 7d and 30d. */
  step: "hour" | "day";
  /** Oldest first, one per step, zeros included. */
  points: HistoryPoint[];
  /** Tokens per model over the whole range, largest first. */
  models: Array<{ model: string; tokens: number }>;
}
