# Claude Code data formats

What precious-tokens reads from Claude Code, checked on 2026-12-27 against
the [status line docs](https://code.claude.com/docs/en/statusline) and
real files written by Claude Code 2.1.358 in a Linux container. Formats
change between releases: parsers treat every field as optional, and this
page is updated whenever a release changes one.

## Status line payload (live data)

Claude Code runs the `statusLine.command` from `settings.json` and writes
one JSON object to its stdin. Whatever the command prints (exit code 0)
becomes the status line; multiple lines and ANSI colours are allowed; a
non-zero exit or empty output blanks it.

**When it runs:** at session start (and resume), on each new assistant
message, when `/compact` finishes, on permission-mode or vim-mode
changes, when a rate-limit window reaches `resets_at`, when a warm prompt
cache reaches `expires_at`, and every `refreshInterval` seconds if set.
Updates are debounced at 300 ms, and a new update cancels a run still in
flight. No timeout is documented, so the command must be fast.

The status line stays blank until the workspace trust dialog is
accepted, and `disableAllHooks: true` disables it.

### Fields we use

| Field                                | Type                                                              | Notes                                                                                                                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_id`                         | string                                                            | Stays the same across `/compact`.                                                                                                                                                     |
| `session_name`                       | string?                                                           | `--name`, `/rename` or a generated title; often absent.                                                                                                                               |
| `transcript_path`                    | string                                                            | The session's JSONL transcript.                                                                                                                                                       |
| `version`                            | string                                                            | Claude Code version.                                                                                                                                                                  |
| `model.id`, `model.display_name`     | string                                                            | e.g. `claude-opus-5-5`, `Opus 5.5`.                                                                                                                                                   |
| `workspace.project_dir`              | string                                                            | Where Claude Code was launched.                                                                                                                                                       |
| `workspace.current_dir`              | string                                                            | Same as `cwd`.                                                                                                                                                                        |
| `context_window.context_window_size` | number                                                            | 200 000 or 1 000 000 seen.                                                                                                                                                            |
| `context_window.total_input_tokens`  | number                                                            | Input + cache creation + cache read from the latest response; `0` before the first response and right after `/compact`.                                                               |
| `context_window.used_percentage`     | number \| null                                                    | Since v2.1.336, a percentage of the **auto-compact window** (of the full window when auto-compact is off). `null` early in a session and right after `/compact`. Integer in practice. |
| `context_window.current_usage`       | object \| null                                                    | Last call's `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`; `null` (or zeros) until the first response and after `/compact`.               |
| `rate_limits.five_hour`              | `{ used_percentage, resets_at }`?                                 | Pro, Max and Ultra only. `resets_at` is **Unix epoch seconds**.                                                                                                                       |
| `rate_limits.seven_day`              | same                                                              | As above.                                                                                                                                                                             |
| `rate_limits.spend_limit`            | `{ used_percentage, resets_at, used_usd?, limit_usd?, period? }`? | Only behind a Claude apps gateway.                                                                                                                                                    |
| `cost.total_cost_usd`                | number                                                            | List-price estimate, not a bill; reset by `/clear`.                                                                                                                                   |
| `prompt_cache.expected_rebuilds`     | number?                                                           | Goes up after a compaction.                                                                                                                                                           |

Each rate-limit window can be absent on its own, and Claude Code drops a
window once its `resets_at` passes. In the real capture, `rate_limits`
was already present in the second payload of a fresh session, before
any response in that session (it is account-level state).

Fields we deliberately ignore: `cost.total_lines_*`, `vim`, `agent`,
`pr`, `worktree`, `output_style`, `effort`, `thinking`, `fast_mode`.

### Compaction as seen by the status line

No field marks a compaction. After `/compact` the next payload has the
same `session_id`, `used_percentage: null`, `total_input_tokens: 0` and
`current_usage: null`; the following response brings real numbers back,
lower than before. Captured sequence (one session):

| #   | Trigger         | `used_percentage` | `total_input_tokens`                     | `rate_limits` |
| --- | --------------- | ----------------- | ---------------------------------------- | ------------- |
| 1   | session start   | null              | 0                                        | absent        |
| 2   | start (settled) | null              | 0                                        | 5h 7%, 7d 37% |
| 3   | response        | 3                 | 28 117                                   | same          |
| 4   | `/compact` done | null              | 0                                        | same          |
| 5   | response        | 3                 | 28 834 (was ~7 000 compacted + new turn) | same          |

So a session that had tokens and then reports `total_input_tokens: 0`
with `current_usage: null` has probably been compacted. A resumed
session may look the same (not verified), so the live adapter confirms
it from the transcript's `compact_boundary` record (below) before
emitting a `compacted` event.

## Transcripts (history)

`~/.claude/projects/<project-path-with-slashes-as-dashes>/<session-id>.jsonl`,
one JSON object per line. Subagent transcripts sit beside it in
`<session-id>/subagents/agent-<id>.jsonl` (with `.meta.json` and
`.prefix.json`); their tokens count against the same rate limits.
Claude Code deletes transcripts older than `cleanupPeriodDays`
(default 30), so long-term history needs our own store.

Many record types exist (`user`, `assistant`, `attachment`, `system`,
`mode`, `cost-state`, `data-flow-records` and more); only these matter:

- **`assistant`**: `timestamp` (ISO 8601), `sessionId`, `requestId`,
  `isSidechain`, `message.id`, `message.model` and `message.usage`:
  `input_tokens`, `output_tokens`, `cache_creation_input_tokens`,
  `cache_read_input_tokens`, plus `cache_creation.ephemeral_5m_input_tokens`
  / `ephemeral_1h_input_tokens` and `output_tokens_details.thinking_tokens`.
- **`system` with `subtype: "compact_boundary"`**: `compactMetadata`
  with `trigger` (`manual` or `auto`), `preTokens`, `postTokens`,
  `durationMs`. The next `user` record has `isCompactSummary: true`.

**Duplicates:** one API response is written as several `assistant`
lines, one per content block (thinking, text, tool use), each repeating
the same `usage`. In the real transcript, 104 assistant lines held 51
distinct `message.id`s. Token totals must count each
(`message.id`, `requestId`) pair once, which is also what ccusage does.

## Not available locally

- Rate-limit history: only the live status line carries it; we record
  samples ourselves.
- The Claude and ChatGPT web and desktop apps keep no local usage data.
