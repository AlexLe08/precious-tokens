# precious-tokens

A local, privacy-first visualizer for AI coding tool usage: context window fill, rate-limit windows and token totals, shown as plain stats or playful animated themes. Reads only files the AI tools already write; nothing leaves the machine.

## Using it

Not packaged yet; from a clone (see Getting started below):

```sh
# send Claude Code's status line data to precious-tokens (your own status
# line keeps showing; a backup of settings.json is kept)
pnpm cli install-statusline
# build the dashboard once, then run the collector and open
# http://127.0.0.1:41437/ in a browser
pnpm build
pnpm start
# put things back as they were
pnpm cli uninstall-statusline
```

Each Claude Code response then saves its status line data to
`~/.precious-tokens/spool/`, which the collector watches; the
collector only listens on 127.0.0.1 and nothing leaves your machine
([decision 0011](docs/decisions/0011-status-line-ingestion-through-a-spool.md)).
The collector also reads Claude Code's transcripts
(`~/.claude/projects/`) and keeps only token counts, per model and
15-minute bucket, in `~/.precious-tokens/history.sqlite`, so history
outlives Claude Code's 30-day cleanup
([decision 0014](docs/decisions/0014-history-store-in-node-sqlite.md)).

The dashboard shows the latest session's context window, your plan's
5-hour and weekly limits with their reset times, every session
seen in the last day, and tokens: today's total, the burn rate, and a
chart over 24 hours, 7 days or 30 days, with a table view and each
model's share. Numbers are always written out, high values carry
a word and an icon as well as a color, and threshold crossings are
announced to screen readers.

## Getting started

Node 26 (the current LTS), which `.nvmrc` names: `mise install` with
[mise](https://mise.jdx.dev) (once per machine,
`mise settings add idiomatic_version_file_enable_tools node` lets it read
`.nvmrc`), or `nvm install` with [nvm](https://github.com/nvm-sh/nvm).
Either leaves your global Node alone.
Packages install with pnpm (`npm install -g pnpm`, `brew install pnpm` or
`mise use -g pnpm`); `packageManager` in `package.json` names the version CI
installs.
Then:

```sh
# install the locked dependencies
pnpm install --frozen-lockfile
# lint, format, typecheck, tests and build: what CI runs
scripts/check.sh
```

The code is a pnpm workspace under `packages/`; see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). To debug a test in VS Code,
run its command in a JavaScript Debug Terminal; it stops at your
breakpoints.

## Working on it

Each change is a small PR to `main`, squash-merged, with a
[Conventional Commits](https://www.conventionalcommits.org/) title
(`feat: …`, `fix: …`). `scripts/check.sh` runs everything CI runs.
`git config core.hooksPath .githooks` once per clone turns on the
pre-commit hook, which checks the staged files
(`scripts/setup-worktree.sh` does it for you).
[AGENTS.md](AGENTS.md) has the full workflow, for people and AI agents
alike.

A few more tools help, on top of the language's:

- [gh](https://cli.github.com), GitHub's command line
  (`brew install gh`, then `gh auth login`): opens PRs from the terminal,
  and lets `scripts/cleanup-merged.sh` tell when a branch was
  squash-merged
- [typos](https://github.com/crate-ci/typos) and
  [gitleaks](https://github.com/gitleaks/gitleaks)
  (`brew install typos-cli gitleaks`): the pre-commit hook and
  `scripts/check.sh` run them when they're installed; CI always does

## Docs

- [docs/kickoff.md](docs/kickoff.md): the product brief and its milestones
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it fits together
- [docs/formats/claude-code.md](docs/formats/claude-code.md): the Claude Code data we read
- [docs/handover.md](docs/handover.md): what the unattended run built, and what to check on a Mac
- [docs/roadmap.md](docs/roadmap.md): where the project stands and what's next
- [docs/decisions/](docs/decisions/): why things are the way they are
- [docs/github-setup.md](docs/github-setup.md): repository settings and rulesets
- [docs/releasing.md](docs/releasing.md): versions and releases, if it publishes any

## License

[MIT](LICENSE)
