// The normalized usage model every provider adapter produces and every
// theme consumes (docs/decisions/0013-normalized-usage-model.md). A
// metric a provider can't supply, or hasn't supplied yet, is null: never
// an estimate.

/** Metrics a provider may be able to supply. */
export type Capability =
  "context" | "limits" | "tokensToday" | "burnRate" | "cost";

export type LimitKind = "5h" | "weekly" | "spend";

export interface LimitWindow {
  kind: LimitKind;
  /**
   * 0-100, as the provider reported it; null once the window has reset
   * and no fresh report has arrived (usage elsewhere may already count
   * against the new window, so 0 would be a guess).
   */
  usedPct: number | null;
  /** Epoch milliseconds, or null when the provider gave no reset time. */
  resetsAt: number | null;
  /** The reset time has passed and no fresh report has arrived yet. */
  stale: boolean;
}

export interface SessionState {
  id: string;
  /** The session's name, else the project folder's name. */
  label: string;
  model: string | null;
  /** Percentage of the auto-compact window, as the provider reports it. */
  contextUsedPct: number | null;
  contextTokens: number | null;
  contextWindowSize: number | null;
  /** A list-price estimate, not a bill. */
  costUsd: number | null;
  /** Epoch milliseconds of the latest report for this session. */
  updatedAt: number;
}

export interface ProviderState {
  id: string;
  displayName: string;
  capabilities: Capability[];
  /** Account-level windows. */
  limits: LimitWindow[];
  /** Epoch milliseconds of the latest limits report, or null for none. */
  limitsUpdatedAt: number | null;
  /** Most recently updated first. */
  sessions: SessionState[];
  tokensToday: number | null;
  burnRatePerHour: number | null;
}

export interface UsageState {
  /** Epoch milliseconds. */
  generatedAt: number;
  providers: ProviderState[];
}

export type UsageEvent =
  | { type: "sessionStarted"; provider: string; sessionId: string; at: number }
  | { type: "compacted"; provider: string; sessionId: string; at: number }
  | { type: "limitReset"; provider: string; kind: LimitKind; at: number }
  | {
      type: "thresholdCrossed";
      provider: string;
      metric: "context" | LimitKind;
      threshold: number;
      direction: "up" | "down";
      at: number;
    };
