# Handover: M0 to M3

What the unattended run ([decision 0009](decisions/0009-unattended-agent-run.md))
built, what to check on your Mac, and what to read. Written by Claude at
the end of the run. Once you've worked through it, delete this file or
keep it as a record.

## What you have

- **Live data** (M1): a POSIX `sh` status line forwarder, which wraps any
  status line you already have, and `pnpm cli install-statusline` /
  `uninstall-statusline` (with a backup of `settings.json`). Behind them
  sits a collector daemon (`pnpm start`) on `127.0.0.1:41437`. The
  dashboard shows context %, the 5-hour and weekly limits with reset
  countdowns, and the sessions of the last day. It announces threshold
  crossings (50/80/95%) to screen readers.
- **Themes** (M2): a theme engine with a picker that remembers your
  choice, and three themes:
  - Dashboard.
  - Snowfall:
    - drift = context;
    - storm = 5-hour limit;
    - snowman = week;
    - melt on `/compact`;
    - clear sky on a reset.
  - RPG HUD:
    - MP = context left;
    - HP = 5-hour limit left;
    - Stamina = week left;
    - XP = tokens today;
    - a rest at the inn on a reset.

  Every theme leaves the numbers in words below it and holds still under
  reduced motion.

- **History** (M3): transcripts read incrementally into
  `~/.precious-tokens/history.sqlite`, which holds counts only, no
  paths or prompts. On top of it, tokens today, a burn rate and a
  24h/7d/30d chart with a table view.

## Try it

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm cli install-statusline
pnpm start
```

Open http://127.0.0.1:41437/, use Claude Code in another window, and
watch the context % move after each response. `pnpm cli
uninstall-statusline` puts your status line back.

## Please check on the Mac

Everything below was verified in a Linux container only.

1. **The forwarder under macOS's `/bin/sh` (bash 3.2) and BSD `awk`.**
   The tests ran with dash and GNU awk. With the status line installed,
   your status line should look as before, and
   `~/.precious-tokens/spool/claude-code/` should get a file per
   session.
2. **Plan limits on your plan.** Real Claude Code 2.1.358 reported
   `rate_limits` for 5-hour and weekly in the container. Check the
   Dashboard's Plan limits card against `/usage` in Claude Code.
3. **File watching (FSEvents through chokidar).** The live view should
   update within a second of a response, and the token chart within a
   few seconds.
4. **Resources.** The daemon idles at 0 CPU and about 89 MB RSS on
   Linux. I raised the budget from 60 MB to 100 MB, with the
   measurements in `docs/ARCHITECTURE.md`. Snowfall used about 4.8% of a
   core in headless Chromium with software rendering, close to the 5%
   budget; a GPU should do better. Check Activity Monitor with the tab
   open.
5. **Safari and VoiceOver.**
   - Threshold announcements should be spoken once, politely.
   - Each theme's text layer should be read.
   - The tokens chart should be read by its one-sentence name, and the
     "Show as a table" control should open a table.
6. **First scan time** on your real `~/.claude/projects` (it runs in the
   background; the dashboard is up at once).

## Deep-read candidates

Largest first within each group, habit 2's first (decision 0007):

- Habit 2 (input from outside or an endpoint):
  - #7 collector daemon and localhost server, about 960 lines;
  - #13 `/api/history` and the token chart, about 646 lines;
  - #12 history adapter, about 570 lines;
  - #6 forwarder and installer.
- Habit 4 only (over about 600 lines): #8 Dashboard, about 760 lines.

That is five candidates against your ten deep reads a week.

## Choices to look at

- **Themes follow the brief.** Snowfall's first version used icicles and
  a gust; the reviewer flagged that it departed from the brief, and it
  was reworked before merging. The RPG HUD adds a **Stamina** bar for the
  weekly limit, which the brief doesn't name.
- **"Tokens" are counted as ccusage counts them**, all four kinds
  including cache reads, so the numbers are large (tens of millions a
  day). Anthropic doesn't publish how it weighs them for rate limits.
- **The RSS budget went from 60 to 100 MB** (Node alone is 48 MB).
- **XP is per day**, since it comes from tokens today.

## Known limits

See each decision record's Consequences. The main ones:

- One machine and one user.
- No Windows forwarder.
- A project-level `statusLine` hides that project's live data (the
  installer warns about this).
- The burn rate is only as fine as the 15-minute buckets.
- Snowfall doesn't refit its canvas on a device pixel ratio change (in
  the roadmap's Next up).

## Next

M4 (desktop shell, auto-start, packaging) needs a Mac and is outside
this run. The roadmap's Later lists M5 (Codex) and beyond.
