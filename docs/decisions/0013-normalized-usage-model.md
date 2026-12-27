# 0013: Account-level limits and per-session context, with null for the unknown

Status: Accepted · 2026-12-27

## Context

The brief's snapshot was one flat object per provider: context, limits,
tokens and model together. But Claude Code reports context per session
(several can run at once, each with its own window and model), while
rate limits belong to the account and arrive with whichever session
spoke last. The real payloads also show values that are legitimately
unknown: `used_percentage` is `null` before the first response and after
`/compact`, and each rate-limit window can be absent
([formats](../formats/claude-code.md)).

Options:

- **Flat per provider** (the brief): simple for themes, but two sessions
  overwrite each other's context and the dashboard can't list them.
- **Per session only**, limits copied into each: duplicates account data
  and makes "which session's copy is current" a question.
- **Provider holds account-level limits plus a list of sessions**; themes
  get a derived _focus session_ (most recently updated, or pinned).

## Decision

`UsageState` → `providers[]` → `{ limits[], sessions[], tokensToday,
burnRatePerHour }`, as in [ARCHITECTURE.md](../ARCHITECTURE.md). Every
metric is `null` when the provider can't supply it or hasn't yet; no
value is ever estimated to fill a gap. Limits whose `resetsAt` passed
have `usedPct: null` and `stale: true` ("reset, waiting for data"), not
0%, since usage elsewhere may already count against the new window. Events (`sessionStarted`,
`compacted`, `limitReset`, `thresholdCrossed`) are derived by the daemon
by comparing successive states, so every theme sees the same events.

**Why:** (drafted by Claude) It matches how the data actually exists, so
nothing is lost or invented, and themes still get one simple thing to
draw (the focus session plus the account's limits). Deriving events in
one place means two themes can't disagree about whether a compaction
happened.

## Consequences

- Themes handle `null` for every metric, which the shared text layer
  shows as "no data yet" rather than 0.
- Compaction detection from the status line is inferred (tokens drop to
  0 with `current_usage: null`), which a resumed session may also look
  like. The live adapter therefore only emits `compacted` when the
  session's transcript (`transcript_path`, read from its end) holds a
  `compact_boundary` record newer than the session's previous report.
- Limits: the focus heuristic can pick a session the user isn't
  watching when two are active; pinning covers it. Per-model limits
  (if a provider adds them) would need a new `kind`.
- Revisit when: a second provider (M5) doesn't fit the shape, a provider
  reports limits per project or per model, or themes need history
  rather than the current state.
