# Status

Where the work in progress stands, so the next agent can pick it up.
The agent that just worked replaces the fields below in every commit
(see "Handoff between agents" in `AGENTS.md`); Git keeps the history.

- Updated: 2026-12-27 by claude
- Issue: none
- Branch: claude/feat-history-adapter
- Done: M1 and M2 merged (M2's last PR, the RPG HUD, is merging). M3-a
  on this branch: decision 0014 (history store, with a threat model),
  the transcript line reader, usage parser, `node:sqlite` store and
  history adapter, feeding `tokensToday` and `burnRatePerHour`.
  Checked on the container's real transcripts: the same total as an
  independent count, 54 ms first scan, 15 ms rescan.
- Next: M3-b, `/api/history` and Dashboard charts (tokens over time,
  burn rate), and XP for the RPG HUD from `tokensToday`.
- Open questions: none
