# Roadmap

Where the project stands and what comes next. A feature's Done entry goes
in its own PR, which also moves or removes its Next up or Later item.
Milestones come from the [product brief](kickoff.md).

## Now

- Handover: the owner checks M1 to M3 on their Mac (see `docs/status.md`).

## Next up

- Nothing queued; see Later.

## Later

- M4: desktop shell (tray icon, desktop-pinned window), auto-start,
  packaging. Needs a Mac; the unattended run stops before it
  ([decision 0009](decisions/0009-unattended-agent-run.md)).
- M5: Codex CLI adapter.
- WidgetKit static widget, theme SDK docs, Linux support, public release.

## Done

- Snowfall refits its canvas when the device pixel ratio changes (the
  window moves to another display, or the page is zoomed), so the scene
  stays sharp; with reduced motion it redraws one still picture.

- M3: the Claude Code history adapter reads transcripts incrementally
  into a local `node:sqlite` store of token counts
  ([decision 0014](decisions/0014-history-store-in-node-sqlite.md)),
  so history outlives Claude Code's 30-day cleanup. `GET /api/history`
  serves it. The Dashboard shows tokens today, the burn rate and a
  chart over 24 hours, 7 days or 30 days, with a table view and each
  model's share. The RPG HUD's XP comes from tokens today.

- M2: a theme engine any theme can plug into (one frame loop capped at
  30 fps, paused while the page is hidden, the text layer and
  announcements shared by every theme), a theme picker that remembers
  the choice, and two themes from the brief: **Snowfall** (drift =
  context, storm = 5-hour limit, snowman = week, melt on `/compact`,
  clear sky on reset) and **RPG HUD** (MP = context, HP = 5-hour limit,
  XP = tokens, a rest at the inn on reset). Both are still pictures
  under reduced motion and leave every number to the text layer.

- M1: status line forwarder and `install-statusline`, the collector
  daemon (`pnpm start`) with the Claude Code live adapter and a
  read-only localhost server, and the Dashboard in a browser tab with
  screen-reader announcements. Verified end to end with real Claude Code
  2.1.358: context % and plan limits update after each response, and
  `/compact` is recognised.

- M0: Claude Code data formats verified on real files
  ([formats](formats/claude-code.md)), [architecture](ARCHITECTURE.md),
  decision records 0010 to 0013.

- Project created from the quick-start-repo template, on Node 26 and pnpm,
  with CI ready for end-to-end tests.
