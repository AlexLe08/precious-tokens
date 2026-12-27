// Words and numbers shared by every theme, so each one says the same
// thing the same way (and the accessible text matches what is drawn).

import type { LimitKind } from "@precious-tokens/core";

export const LIMIT_NAMES: Record<LimitKind, string> = {
  "5h": "5-hour limit",
  weekly: "Weekly limit",
  spend: "Spend limit",
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "42%", or "unknown" when there is no number to show. */
export function percent(value: number | null): string {
  return value === null ? "unknown" : `${Math.round(value)}%`;
}

const grouped = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function tokens(value: number | null, short = false): string {
  if (value === null) return "unknown";
  return (short ? compact : grouped).format(value);
}

export function usd(value: number | null): string | null {
  return value === null ? null : `$${value.toFixed(2)}`;
}

/** A span of time, rounded to what a glance needs: "2h 5m", "3d 4h". */
export function duration(ms: number): string {
  const span = Math.max(0, ms);
  if (span < MINUTE) return "under a minute";
  if (span < HOUR) return `${Math.floor(span / MINUTE)}m`;
  if (span < DAY) {
    const minutes = Math.floor((span % HOUR) / MINUTE);
    return `${Math.floor(span / HOUR)}h${minutes ? ` ${minutes}m` : ""}`;
  }
  const hours = Math.floor((span % DAY) / HOUR);
  return `${Math.floor(span / DAY)}d${hours ? ` ${hours}h` : ""}`;
}

export function ago(at: number, now: number): string {
  return now - at < MINUTE ? "just now" : `${duration(now - at)} ago`;
}

export type Level = "ok" | "high" | "critical";

/** The level a percentage is at, which decides its status color and icon. */
export function level(value: number | null): Level {
  if (value === null || value < 80) return "ok";
  return value < 95 ? "high" : "critical";
}

/** The words that go with a level, so color is never the only signal. */
export const LEVEL_LABELS: Record<Level, string | null> = {
  ok: null,
  high: "High",
  critical: "Near the limit",
};
