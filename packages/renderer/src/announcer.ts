// What screen readers hear. Only events worth interrupting for are
// spoken, through one polite live region, and never more than one
// message per interval: a burst is summed up in a single message rather
// than read out in full (docs/ARCHITECTURE.md, "Renderer and themes").

import type { UsageEvent } from "@precious-tokens/core";
import { LIMIT_NAMES } from "./format.ts";

/** The sentence for an event, or null for events not worth announcing. */
export function describeEvent(event: UsageEvent): string | null {
  switch (event.type) {
    case "thresholdCrossed": {
      // Going down is good news nobody needs to be interrupted for.
      if (event.direction === "down") return null;
      const what =
        event.metric === "context"
          ? "Context window"
          : LIMIT_NAMES[event.metric];
      return `${what} passed ${event.threshold}%.`;
    }
    case "limitReset":
      return `${LIMIT_NAMES[event.kind]} has reset.`;
    case "compacted":
      return "Context was compacted.";
    case "sessionStarted":
      return null;
  }
}

export const MIN_INTERVAL_MS = 10_000;
/** Events from one update arrive together; wait this long to gather them. */
export const GATHER_MS = 300;

/** Messages about the same thing replace each other: only the newest counts. */
function topic(event: UsageEvent): string {
  switch (event.type) {
    case "thresholdCrossed":
      return `${event.provider}:${event.metric}`;
    case "limitReset":
      return `${event.provider}:${event.kind}`;
    default:
      return `${event.provider}:${event.type}`;
  }
}

export class Announcer {
  #region: HTMLElement;
  #now: () => number;
  #last = Number.NEGATIVE_INFINITY;
  #queued = new Map<string, string>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #speak: ReturnType<typeof setTimeout> | null = null;

  constructor(region: HTMLElement, now: () => number = Date.now) {
    this.#region = region;
    this.#now = now;
  }

  announce(event: UsageEvent): void {
    const text = describeEvent(event);
    if (text === null) return;
    const key = topic(event);
    // Re-inserting moves it to the end, so the order stays newest last.
    this.#queued.delete(key);
    this.#queued.set(key, text);
    const wait = Math.max(
      GATHER_MS,
      this.#last + MIN_INTERVAL_MS - this.#now(),
    );
    this.#timer ??= setTimeout(() => this.#flush(), wait);
  }

  #flush(): void {
    this.#timer = null;
    const texts = [...this.#queued.values()];
    this.#queued.clear();
    if (texts.length === 0) return;
    const message =
      texts.length <= 2
        ? texts.join(" ")
        : `${texts.at(-1) ?? ""} ${texts.length - 1} other changes; see the page.`;
    this.#last = this.#now();
    // Clearing first makes a repeated message count as new.
    this.#region.textContent = "";
    if (this.#speak) clearTimeout(this.#speak);
    this.#speak = setTimeout(() => {
      this.#speak = null;
      this.#region.textContent = message;
    }, 50);
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#speak) clearTimeout(this.#speak);
    this.#timer = null;
    this.#speak = null;
  }
}
