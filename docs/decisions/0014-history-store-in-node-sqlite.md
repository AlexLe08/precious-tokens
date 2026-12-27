# 0014: Token history is read from transcripts into a local node:sqlite store

Status: Accepted · 2026-12-27

## Context

M3 adds tokens over time: tokens today, a burn rate, and charts. The
only local source is Claude Code's transcripts,
`~/.claude/projects/**/*.jsonl`, one JSON record per line
([formats](../formats/claude-code.md)). They have these properties:

- They grow by appending.
- They repeat one response's `usage` on several lines, so totals must
  count each (`message.id`, `requestId`) pair once.
- Subagents have their own files.
- Claude Code deletes them after `cleanupPeriodDays` (30 by default),
  so history that outlives them needs a store of our own.

The options for storing it:

- **Re-read every transcript on each start, keep totals in memory.**
  No store at all, but start-up cost grows with the files, and history
  vanishes with Claude Code's cleanup.
- **A JSON file of aggregates.** It has to be rewritten whole on each
  change, and it has no safe way to update the dedup keys and file
  offsets together.
- **SQLite through `node:sqlite`.** Built into Node 26, so it adds no
  dependency and no native build. It has transactions, so the usage
  rows, dedup keys and file offsets commit together, and indexed range
  queries for charts.

## Decision

The collector scans the transcripts in the background after it starts,
then watches them with chokidar. For each file it keeps a byte offset
and reads only what was appended, up to the last complete line. Each
`assistant` record's usage is counted once per (`message.id`,
`requestId`), into 15-minute buckets per model: input, output,
cache-creation and cache-read tokens, and the number of responses.
These go in `~/.precious-tokens/history.sqlite` through `node:sqlite`.
"Tokens" means all four kinds added up, as ccusage counts them.
`tokensToday` counts from local midnight. `burnRatePerHour` is the
tokens of the last 45 to 60 minutes (the current bucket and the three
before it), divided by the time they cover.

**Why:** (drafted by Claude) The store makes history outlive Claude
Code's 30-day cleanup and keeps start-up fast however much history
there is. `node:sqlite` gives transactions and range queries without
adding a dependency. 15-minute buckets keep the store small and line
up with every time zone's midnight, including the half-hour and
45-minute ones that hourly buckets would split.

## Threat model

Assets: the user's transcripts, which hold their prompts, code and tool
output; the token counts derived from them; the store file.

Actors and boundaries:

- Claude Code writes the transcripts and is trusted to produce them.
- Other local processes running as the same user can already read
  `~/.claude`, so the store adds no exposure they don't already have.
- Other users on the machine.
- A crafted file under `~/.claude/projects` is data, never code.

Nothing crosses the network. The store holds only counts per model and
time, and a read offset per transcript under a SHA-256 hash of its
path: never prompt text, project names, file paths or session ids, so
it is far less sensitive than the transcripts it summarises.

Standard tools: filesystem permissions, SQLite's transactions, and
prepared statements with bound parameters. Custom pieces: the line
reader and the record parser.

| Threat                                                                                 | Mitigation                                                                                                                                                                                | Residual risk                                                                                                                    |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A symlink under the projects folder makes the daemon read a file elsewhere             | Only `.jsonl` files whose resolved path is inside the resolved projects folder are read; chokidar doesn't follow symlinks                                                                 | None known                                                                                                                       |
| A FIFO or device named `*.jsonl` hangs the daemon                                      | Opened with `O_NONBLOCK`, and anything but a regular file is skipped                                                                                                                      | None known                                                                                                                       |
| A huge line or file exhausts memory                                                    | Files are read in 1 MB chunks; a line longer than 16 MB is skipped, not buffered; only lines that mention `"assistant"` are parsed                                                        | A crafted file costs CPU while it is read, once                                                                                  |
| A crafted record inflates or corrupts the totals                                       | Every field's type is checked; each count must be a finite, non-negative number, at most 10⁹; model names are cut to 100 printable characters; records without a `message.id` are skipped | A crafted file can add made-up counts to the user's own charts                                                                   |
| SQL injection through a model name or path                                             | Every query is a prepared statement with bound parameters                                                                                                                                 | None known                                                                                                                       |
| Other users read the store                                                             | The folder is `700` and the file `600`                                                                                                                                                    | Root can read it, as it can `~/.claude`                                                                                          |
| The store leaks prompt or code content, or which projects exist                        | It stores only counts, model names and times; files are keyed by a hash of their path                                                                                                     | Someone who can read the store could test a guessed path against the hashes                                                      |
| A record dated in the future (a crafted line, a skewed clock) inflates today's figures | Today's total and the burn rate count only buckets up to the current one                                                                                                                  | It shows once its time comes                                                                                                     |
| A transcript rewritten in place is counted twice                                       | A file that shrank or changed inode is read again from the start, and dedup keys make the second read add nothing                                                                         | Keys are kept 40 days: a transcript kept longer (a raised `cleanupPeriodDays`) and then rewritten counts its old responses again |

## Consequences

- History survives Claude Code's cleanup and the daemon's restarts. The
  first start reads every transcript once: a few seconds per gigabyte,
  in the background, while the dashboard is already up.
- The store grows by at most 96 rows a day per model, plus one dedup key
  per response. Keys older than 40 days are pruned: past Claude Code's
  default cleanup, there is nothing left to read them from again.
- Limits:
  - One machine and one user.
  - The burn rate is only as fine as the 15-minute buckets.
  - "Today" follows the daemon's time zone.
  - Tokens are counted as ccusage counts them, not as Anthropic weighs
    them for rate limits, which isn't published.
  - Two collectors on different ports would share the store. SQLite's
    locking (with a busy timeout) and the dedup keys keep it correct,
    but they do the reading twice.
  - Transcripts deleted before the first start are gone for good.
- Revisit when: Claude Code changes its transcript format or
  deduplication, a second provider (Codex, M5) needs a store, or a user
  reports start-up or memory problems from a large `~/.claude/projects`.
