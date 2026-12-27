import type {
  LimitKind,
  LimitWindow,
  ProviderState,
  SessionState,
  UsageState,
} from "./model.ts";

/** A session not updated for this long is shown as idle. */
export const IDLE_AFTER_MS = 30 * 60 * 1000;

/**
 * The window as it stands at `now`: once its reset time has passed its
 * usage is unknown (null) and it is stale until the provider reports
 * again.
 */
export function effectiveLimit(limit: LimitWindow, now: number): LimitWindow {
  if (limit.resetsAt !== null && now >= limit.resetsAt) {
    return { ...limit, usedPct: null, stale: true };
  }
  return limit;
}

export function isIdle(session: SessionState, now: number): boolean {
  return now - session.updatedAt >= IDLE_AFTER_MS;
}

/**
 * The session themes show: the pinned one while it still exists, else
 * the most recently updated.
 */
export function focusSession(
  provider: ProviderState,
  pinnedId: string | null = null,
): SessionState | null {
  if (pinnedId !== null) {
    const pinned = provider.sessions.find((s) => s.id === pinnedId);
    if (pinned) return pinned;
  }
  let latest: SessionState | null = null;
  for (const session of provider.sessions) {
    if (latest === null || session.updatedAt > latest.updatedAt) {
      latest = session;
    }
  }
  return latest;
}

/** What a theme draws: one provider's account limits and focus session. */
export interface ThemeView {
  now: number;
  provider: ProviderState | null;
  focus: SessionState | null;
  focusIdle: boolean;
  limits: Partial<Record<LimitKind, LimitWindow>>;
  tokensToday: number | null;
  burnRatePerHour: number | null;
}

export function buildThemeView(
  state: UsageState,
  now: number,
  options: { providerId?: string; pinnedSessionId?: string | null } = {},
): ThemeView {
  const provider =
    (options.providerId === undefined
      ? state.providers[0]
      : state.providers.find((p) => p.id === options.providerId)) ?? null;
  const focus = provider
    ? focusSession(provider, options.pinnedSessionId ?? null)
    : null;
  const limits: Partial<Record<LimitKind, LimitWindow>> = {};
  for (const limit of provider?.limits ?? []) {
    limits[limit.kind] = effectiveLimit(limit, now);
  }
  return {
    now,
    provider,
    focus,
    focusIdle: focus !== null && isIdle(focus, now),
    limits,
    tokensToday: provider?.tokensToday ?? null,
    burnRatePerHour: provider?.burnRatePerHour ?? null,
  };
}
