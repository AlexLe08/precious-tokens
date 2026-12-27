import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");

/**
 * When the status line fixtures were recorded, in seconds. Their
 * `resets_at` times are absolute, so once the clock passes one the
 * dashboard rightly calls that limit unknown and the tests that expect
 * its % fail. So every reset moves forward by whole days, enough to be
 * ahead of the clock. Whole days, not the exact time since recording:
 * every payload of a run must carry the same reset times, or the
 * collector takes the later one for a limit that has reset, and
 * announces it.
 */
const RECORDED_AT = 1_798_357_000;
const DAY = 86_400;

/** A recorded status line payload, with its limits still in the future. */
export function statusLineFixture(name: string): Record<string, unknown> {
  const payload = JSON.parse(
    readFileSync(join(root, "fixtures/claude-code/statusline", name), "utf8"),
  ) as Record<string, unknown>;
  const limits = payload.rate_limits as
    Record<string, { resets_at?: number }> | undefined;
  const elapsed = Math.floor(Date.now() / 1000) - RECORDED_AT;
  const shift = Math.max(0, Math.ceil(elapsed / DAY)) * DAY;
  for (const window of Object.values(limits ?? {})) {
    if (typeof window.resets_at === "number") window.resets_at += shift;
  }
  return payload;
}
