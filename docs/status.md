# Status

Where the work in progress stands, so the next agent can pick it up.
The agent that just worked replaces the fields below in every commit
(see "Handoff between agents" in `AGENTS.md`); Git keeps the history.

- Updated: 2026-12-27 by claude
- Issue: none
- Branch: claude/feat-collector-daemon
- Done: collector daemon (`pnpm start`): Claude Code live adapter
  watching the spool, store deriving sessionStarted / compacted (confirmed
  from the transcript) / limitReset / thresholdCrossed, and the read-only
  server on 127.0.0.1:41437 (`/api/state`, `/api/events`, built files).
- Next: renderer + Dashboard theme + end-to-end test (M1-d).
- Open questions: none
