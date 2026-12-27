# 0011: Live data enters through a spool directory written by a shell forwarder

Status: Accepted · 2026-12-27

## Context

Claude Code's live numbers (context fill, rate limits) are only exposed
through the status line: Claude Code runs a command after each response
and writes a JSON payload to its stdin
([formats](../formats/claude-code.md)). Users may already have a status
line command, which we must keep working. Updates are debounced at
300 ms, and a new one cancels a run still in progress, so the command
must be fast. Node may not be on the `PATH` Claude Code runs commands
with (the owner installs Node through mise).

Options for getting the payload to the daemon:

- **Node script that POSTs to the daemon.** Needs Node on the `PATH`
  (or an absolute path that breaks when Node is upgraded), costs ~50 ms
  of startup per update, loses data while the daemon is down, and needs
  a write endpoint on localhost that other local programs or web pages
  could also call.
- **Shell script that POSTs with `curl`.** Fast, but still a write
  endpoint, and still lost while the daemon is down.
- **Shell script that writes the payload to a spool file per session;
  the daemon watches the directory.** No network, no endpoint, works
  while the daemon is down (the latest state is on disk), and the
  filesystem's own permissions guard it.

## Decision

A POSIX `sh` forwarder writes each payload atomically to
`~/.precious-tokens/spool/claude-code/<session_id>.json` (directory
`700`, files `600`), then runs the user's previous status line command,
if any (stored by the installer in a plain `600` file, so `sh` never
parses JSON to find it), with the same payload and prints its output;
with none, it prints a short default line. The daemon watches the directory with
chokidar. `precious-tokens install-statusline` and
`uninstall-statusline` edit `~/.claude/settings.json`, with a backup.

**Why:** (drafted by Claude) The spool removes the riskiest piece, a
write endpoint on localhost, and the most fragile one, depending on the
daemon being up. Plain `sh` starts in milliseconds and is on every Mac
and Linux machine, so the forwarder works however Node is installed.

## Threat model

Assets: the user's usage data (session ids, project paths, model, token
counts, rate-limit levels); the user's `~/.claude/settings.json`; the
integrity of the user's existing status line.

Actors and boundaries: Claude Code (trusted; produces the payload);
other local processes running as the same user (can already read
`~/.claude`, so no new exposure); other users on the machine; the
daemon (reads the spool). Nothing crosses the network.

Standard tools: filesystem permissions and atomic `rename`. Custom
pieces: the forwarder script and the settings editor.

| Threat                                                                                     | Mitigation                                                                                                                                                                                                                                                                                                               | Residual risk                                                                               |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| A crafted `session_id` writes outside the spool (path traversal)                           | Reduce the id to `[A-Za-z0-9_-]`, at most 128 characters, before using it in a path; fall back to `unknown`                                                                                                                                                                                                              | None known                                                                                  |
| Two sessions with unparsable ids share one spool file                                      | The daemon keys sessions on the `session_id` inside the file, not the file name                                                                                                                                                                                                                                          | Two such sessions overwrite each other's latest payload                                     |
| A crafted spool file points `transcript_path` at another file, which the daemon then reads | The daemon resolves the path and reads it only if it is a `.jsonl` file under the Claude Code projects directory (`~/.claude/projects/`)                                                                                                                                                                                 | None known; the spool is the same user's anyway                                             |
| Other users read the spool                                                                 | Directory `700`, files `600`, created with `umask 077`                                                                                                                                                                                                                                                                   | Root can read it, as it can `~/.claude`                                                     |
| The daemon parses a half-written file                                                      | Write to `.<name>.tmp` in the same directory, then `mv` (atomic on one filesystem); the daemon ignores `*.tmp` and deletes ones over a minute old, left behind when Claude Code cancels a run                                                                                                                            | None known                                                                                  |
| A malformed or huge payload crashes or stalls the daemon                                   | Daemon caps file size (1 MB), parses in `try`, validates every field's type, ignores unknown fields                                                                                                                                                                                                                      | A crafted file can make one session show wrong numbers                                      |
| The forwarder breaks the user's status line                                                | Spool errors are ignored; the wrapped command gets the same stdin and its exit code is passed through                                                                                                                                                                                                                    | A wrapped command that itself fails still blanks the line, as before                        |
| Installing loses the user's settings                                                       | Back up `settings.json` with a timestamp before editing; refuse to edit a file that isn't valid JSON; write atomically to the symlink's resolved target, so a dotfiles link stays a link; keep `padding` and `refreshInterval`; uninstall restores the original `statusLine` only while it still points at our forwarder | A concurrent edit by Claude Code between read and write could be lost; the backup covers it |
| The wrapped command string is used to inject commands                                      | It is the user's own command, copied from their own settings, run the same way Claude Code ran it (`sh -c`); we never build it from payload data                                                                                                                                                                         | None beyond what the user had                                                               |

## Consequences

- The daemon can start after Claude Code and still show the latest
  state; spool files of sessions idle for 24 hours are deleted.
- Rate limits are only as fresh as the latest Claude Code response in
  any session; the UI shows their age.
- The default status line parses JSON with `sed`, so it only shows a
  few simple fields (model, context %, 5-hour %); users wanting more
  keep their own status line, which we wrap.
- Limits: one machine, one user; Windows needs a different forwarder;
  a `statusLine` in a project's or managed settings overrides the user's,
  so those projects send no live data (the installer warns about it);
  the spool keeps only the latest payload per session, so samples
  between two daemon reads are lost (the history adapter covers
  tokens; rate-limit samples are recorded by the daemon as they arrive).
- Revisit when: Claude Code offers a hook or file that carries rate
  limits without a status line, Windows support starts, or a user
  reports the forwarder slowing their status line.
