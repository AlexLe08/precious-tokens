# Status

Where the work in progress stands, so the next agent can pick it up.
The agent that just worked replaces the fields below in every commit
(see "Handoff between agents" in `AGENTS.md`); Git keeps the history.

- Updated: 2026-12-27 by claude
- Issue: none
- Branch: claude/docs-m0-architecture
- Done: M0 docs (reviewer findings fixed: Fetch Metadata and static file
  table in 0012, spool temp files, symlinked settings and safe uninstall
  in 0011, reset limits as null in 0013): `docs/ARCHITECTURE.md`,
  `docs/formats/claude-code.md` (verified against real Claude Code 2.1.358 payloads and transcripts),
  decision records 0010 to 0013.
- Next: M1 in four PRs: workspace + `packages/core`; status line
  forwarder + installer; collector daemon + live adapter; renderer +
  Dashboard + end-to-end test.
- Open questions: none
