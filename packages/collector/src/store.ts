// The daemon's state: each provider's account limits and sessions, and
// the events derived from how they change (docs/decisions/0013-normalized-usage-model.md).
// Events are derived here, once, so every theme sees the same ones.

import {
  effectiveLimit,
  type Capability,
  type LimitKind,
  type LimitWindow,
  type ProviderState,
  type SessionState,
  type UsageEvent,
  type UsageState,
} from "@precious-tokens/core";

/** Percentages at which a thresholdCrossed event fires, both ways. */
const THRESHOLDS = [50, 80, 95];

export interface ProviderInfo {
  id: string;
  displayName: string;
  capabilities: Capability[];
}

interface ProviderRecord {
  info: ProviderInfo;
  limits: Map<LimitKind, LimitWindow>;
  limitsUpdatedAt: number | null;
  sessions: Map<string, SessionState>;
  tokensToday: number | null;
  burnRatePerHour: number | null;
}

/** The thresholds a value moved across, and which way. */
export function crossings(
  from: number | null,
  to: number | null,
  thresholds: number[] = THRESHOLDS,
): Array<{ threshold: number; direction: "up" | "down" }> {
  if (from === null || to === null) return [];
  const result: Array<{ threshold: number; direction: "up" | "down" }> = [];
  for (const threshold of thresholds) {
    if (from < threshold && to >= threshold) {
      result.push({ threshold, direction: "up" });
    } else if (from >= threshold && to < threshold) {
      result.push({ threshold, direction: "down" });
    }
  }
  return result;
}

export class UsageStore {
  readonly #providers = new Map<string, ProviderRecord>();
  readonly #changeListeners = new Set<() => void>();
  readonly #eventListeners = new Set<(event: UsageEvent) => void>();
  /** `${provider}:${kind}:${resetsAt}` of each reset already announced. */
  readonly #announcedResets = new Set<string>();
  readonly #now: () => number;
  #resetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  onChange(listener: () => void): () => void {
    this.#changeListeners.add(listener);
    return () => this.#changeListeners.delete(listener);
  }

  onEvent(listener: (event: UsageEvent) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  registerProvider(info: ProviderInfo): void {
    if (this.#providers.has(info.id)) return;
    this.#providers.set(info.id, {
      info,
      limits: new Map(),
      limitsUpdatedAt: null,
      sessions: new Map(),
      tokensToday: null,
      burnRatePerHour: null,
    });
    this.#changed();
  }

  session(provider: string, id: string): SessionState | undefined {
    return this.#providers.get(provider)?.sessions.get(id);
  }

  /**
   * Adds or replaces a session. `announce` is false while loading state
   * that existed before the daemon started, which isn't news.
   */
  upsertSession(
    provider: string,
    session: SessionState,
    announce: boolean,
  ): void {
    const record = this.#record(provider);
    const previous = record.sessions.get(session.id);
    if (previous && previous.updatedAt > session.updatedAt) return;
    record.sessions.set(session.id, session);
    if (announce) {
      if (!previous) {
        this.emit({
          type: "sessionStarted",
          provider,
          sessionId: session.id,
          at: session.updatedAt,
        });
      }
      for (const crossing of crossings(
        previous?.contextUsedPct ?? null,
        session.contextUsedPct,
      )) {
        this.emit({
          type: "thresholdCrossed",
          provider,
          metric: "context",
          ...crossing,
          at: session.updatedAt,
        });
      }
    }
    this.#changed();
  }

  removeSession(provider: string, id: string): void {
    if (this.#providers.get(provider)?.sessions.delete(id)) this.#changed();
  }

  /** Sessions last updated before `cutoff`, for pruning. */
  sessionsBefore(provider: string, cutoff: number): SessionState[] {
    return [...(this.#providers.get(provider)?.sessions.values() ?? [])].filter(
      (s) => s.updatedAt < cutoff,
    );
  }

  /**
   * Records the windows one report carried. A window the report left out
   * keeps its previous value (Claude Code drops a window once it resets).
   * Reports older than the latest are ignored.
   */
  setLimits(
    provider: string,
    limits: LimitWindow[],
    at: number,
    announce: boolean,
  ): void {
    const record = this.#record(provider);
    if (record.limitsUpdatedAt !== null && at < record.limitsUpdatedAt) return;
    for (const limit of limits) {
      const previous = record.limits.get(limit.kind);
      record.limits.set(limit.kind, limit);
      if (!announce || !previous) continue;
      if (
        previous.resetsAt !== null &&
        limit.resetsAt !== null &&
        limit.resetsAt > previous.resetsAt
      ) {
        // The window rolled over; announce it unless the timer did.
        this.#announceReset(provider, limit.kind, previous.resetsAt, at);
      }
      const before = effectiveLimit(previous, at).usedPct;
      for (const crossing of crossings(before, limit.usedPct)) {
        this.emit({
          type: "thresholdCrossed",
          provider,
          metric: limit.kind,
          ...crossing,
          at,
        });
      }
    }
    record.limitsUpdatedAt = at;
    this.#scheduleResetCheck();
    this.#changed();
  }

  /** Totals from the history store; a change only if they moved. */
  setTokens(
    provider: string,
    tokensToday: number,
    burnRatePerHour: number,
  ): void {
    const record = this.#record(provider);
    const rate = Math.round(burnRatePerHour);
    if (record.tokensToday === tokensToday && record.burnRatePerHour === rate)
      return;
    record.tokensToday = tokensToday;
    record.burnRatePerHour = rate;
    this.#changed();
  }

  /** Announces every window whose reset time has passed. */
  checkResets(): void {
    const now = this.#now();
    let any = false;
    for (const [provider, record] of this.#providers) {
      for (const limit of record.limits.values()) {
        if (limit.resetsAt !== null && limit.resetsAt <= now) {
          any =
            this.#announceReset(provider, limit.kind, limit.resetsAt, now) ||
            any;
        }
      }
    }
    if (any) this.#changed();
    this.#scheduleResetCheck();
  }

  emit(event: UsageEvent): void {
    for (const listener of this.#eventListeners) listener(event);
  }

  snapshot(): UsageState {
    const now = this.#now();
    const providers: ProviderState[] = [];
    for (const record of this.#providers.values()) {
      providers.push({
        ...record.info,
        limits: [...record.limits.values()].map((l) => effectiveLimit(l, now)),
        limitsUpdatedAt: record.limitsUpdatedAt,
        sessions: [...record.sessions.values()].sort(
          (a, b) => b.updatedAt - a.updatedAt,
        ),
        tokensToday: record.tokensToday,
        burnRatePerHour: record.burnRatePerHour,
      });
    }
    return { generatedAt: now, providers };
  }

  close(): void {
    if (this.#resetTimer) clearTimeout(this.#resetTimer);
    this.#resetTimer = null;
    this.#changeListeners.clear();
    this.#eventListeners.clear();
  }

  #record(provider: string): ProviderRecord {
    const record = this.#providers.get(provider);
    if (!record) throw new Error(`Unknown provider: ${provider}`);
    return record;
  }

  #announceReset(
    provider: string,
    kind: LimitKind,
    resetsAt: number,
    at: number,
  ): boolean {
    const key = `${provider}:${kind}:${resetsAt}`;
    if (this.#announcedResets.has(key)) return false;
    this.#announcedResets.add(key);
    this.emit({ type: "limitReset", provider, kind, at });
    return true;
  }

  #scheduleResetCheck(): void {
    if (this.#resetTimer) clearTimeout(this.#resetTimer);
    this.#resetTimer = null;
    const now = this.#now();
    let next = Infinity;
    for (const [provider, record] of this.#providers) {
      for (const limit of record.limits.values()) {
        const key = `${provider}:${limit.kind}:${limit.resetsAt}`;
        if (
          limit.resetsAt !== null &&
          !this.#announcedResets.has(key) &&
          limit.resetsAt < next
        ) {
          next = limit.resetsAt;
        }
      }
    }
    if (next === Infinity) return;
    // setTimeout's limit is about 24.8 days; check again by then.
    const delay = Math.min(Math.max(0, next - now), 2 ** 31 - 1);
    this.#resetTimer = setTimeout(() => this.checkResets(), delay);
    this.#resetTimer.unref();
  }

  #changed(): void {
    for (const listener of this.#changeListeners) listener();
  }
}
