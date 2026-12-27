# Roadmap

Where the project stands and what comes next. A feature's Done entry goes
in its own PR, which also moves or removes its Next up or Later item.
Milestones come from the [product brief](kickoff.md).

## Now

- M0: verify the Claude Code data formats, settle the architecture,
  repo layout and tooling; `docs/ARCHITECTURE.md` and the first decision
  records.

## Next up

- M1: collector daemon, Claude Code live adapter, status line forwarder,
  Dashboard theme in a browser tab.
- M2: theme engine, Snowfall, RPG HUD, theme picker, reduced-motion and
  screen-reader passes.
- M3: Claude Code history adapter (tokens over time, charts).

## Later

- M4: desktop shell (tray icon, desktop-pinned window), auto-start,
  packaging. Needs a Mac; the unattended run stops before it
  ([decision 0009](decisions/0009-unattended-agent-run.md)).
- M5: Codex CLI adapter.
- WidgetKit static widget, theme SDK docs, Linux support, public release.

## Done

- Project created from the quick-start-repo template, on Node 26 and pnpm,
  with CI ready for end-to-end tests.
