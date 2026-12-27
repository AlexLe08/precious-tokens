# Status

Where the work in progress stands, so the next agent can pick it up.
The agent that just worked replaces the fields below in every commit
(see "Handoff between agents" in `AGENTS.md`); Git keeps the history.

- Updated: 2026-12-27 by claude
- Issue: none
- Branch: claude/feat-statusline-forwarder
- Done: POSIX sh forwarder (`packages/statusline/forwarder.sh`), tested
  under sh, dash and bash with real payload fixtures; `precious-tokens
install-statusline` / `uninstall-statusline` in `packages/collector`.
- Next: collector daemon + Claude Code live adapter (M1-c).
- Open questions: none
