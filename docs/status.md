# Status

Where the work in progress stands, so the next agent can pick it up.
The agent that just worked replaces the fields below in every commit
(see "Handoff between agents" in `AGENTS.md`); Git keeps the history.

- Updated: 2026-12-27 by claude
- Issue: none
- Branch: claude/test-e2e-fresh-reset-times
- Done: the e2e tests move the status line fixtures' `resets_at` forward
  by whole days (`packages/renderer/e2e/fixture.ts`), and the live
  adapter's unit test does the same, so the recorded limit windows
  never fall behind the clock. The Snowfall pixel ratio
  fix is in its own PR (#15).
- Next: the owner merges both PRs, then works through
  `docs/handover.md` on their Mac. M4 and later need a Mac (decision
  0009).
- Open questions: none
