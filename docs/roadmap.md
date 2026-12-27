# Roadmap

Where the project stands and what comes next. A feature's Done entry goes
in its own PR, which also moves or removes its Next up or Later item.
Milestones come from the [product brief](kickoff.md).

## Now

- M3: Claude Code history adapter (tokens over time, charts).

## Next up

- Snowfall: refit the canvas when the device pixel ratio changes (moving
  to another display, zooming).

## Later

- M4: desktop shell (tray icon, desktop-pinned window), auto-start,
  packaging. Needs a Mac; the unattended run stops before it
  ([decision 0009](decisions/0009-unattended-agent-run.md)).
- M5: Codex CLI adapter.
- WidgetKit static widget, theme SDK docs, Linux support, public release.

## Done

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
