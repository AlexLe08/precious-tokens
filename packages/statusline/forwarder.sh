#!/bin/sh
# precious-tokens status line forwarder
# (docs/decisions/0011-status-line-ingestion-through-a-spool.md).
#
# Claude Code runs this after each response with a JSON payload on stdin.
# It saves the payload for the precious-tokens daemon, then prints the
# user's own status line (the command they had before installing), or a
# short default one. Saving must never break the status line, so every
# spool error is ignored. Written for POSIX sh and awk only: no jq, no
# Node, which may not be on the PATH Claude Code runs commands with.

umask 077
# Claude Code doesn't pass PRECIOUS_TOKENS_HOME on, so the installed copy
# (<home>/bin/statusline.sh) finds its home from its own path.
home="${PRECIOUS_TOKENS_HOME:-}"
if [ -z "$home" ]; then
  case $0 in
    */bin/statusline.sh) home=$(cd "$(dirname "$0")/.." && pwd) ;;
    *) home="$HOME/.precious-tokens" ;;
  esac
fi
spool="$home/spool/claude-code"

payload=$(cat)

# One awk pass pulls out what the script itself needs: session id, model
# name, context % and 5-hour %, separated by the ASCII unit separator (not
# a tab: tabs are whitespace to `read`, so an empty field would vanish).
# It reads the payload as text, so it only handles flat string and number
# values, which is all these are.
fields=$(printf '%s\n' "$payload" | awk '
  BEGIN { RS = "\001" }
  # The value after "key": in s, as a string ("...") or a number.
  function value(s, key,   i, t) {
    i = index(s, "\"" key "\"")
    if (i == 0) return ""
    t = substr(s, i + length(key) + 2)
    sub(/^[ \t\r\n]*:[ \t\r\n]*/, "", t)
    if (match(t, /^"[^"]*"/)) return substr(t, 2, RLENGTH - 2)
    if (match(t, /^[0-9.]+/)) return substr(t, 1, RLENGTH)
    return ""
  }
  # The text of the object that follows "section", up to its matching
  # brace, so a key missing there is not found in a later object. Braces
  # inside strings are skipped.
  function body(s, section,   i, c, depth, quoted, n) {
    i = index(s, "\"" section "\"")
    if (i == 0) return ""
    s = substr(s, i + length(section) + 2)
    # The value must itself be an object (not null), or the next object
    # in the payload would be read instead.
    sub(/^[ \t\r\n]*:[ \t\r\n]*/, "", s)
    if (substr(s, 1, 1) != "{") return ""
    i = 1
    depth = 0; quoted = 0; n = length(s)
    for (; i <= n; i++) {
      c = substr(s, i, 1)
      if (quoted) {
        if (c == "\\") i++
        else if (c == "\"") quoted = 0
      } else if (c == "\"") quoted = 1
      else if (c == "{") depth++
      else if (c == "}") { depth--; if (depth == 0) return substr(s, 1, i) }
    }
    return ""
  }
  # The value of key inside the object that follows "section".
  function within(s, section, key) {
    return value(body(s, section), key)
  }
  {
    printf "%s\037%s\037%s\037%s", value($0, "session_id"), \
      within($0, "model", "display_name"), \
      within($0, "context_window", "used_percentage"), \
      within($0, "five_hour", "used_percentage")
  }')

sep=$(printf '\037')
IFS="$sep" read -r session_id model context five_hour <<EOF
$fields
EOF

# The id becomes a file name: keep only safe characters, so a crafted id
# can't point outside the spool.
id=$(printf '%s' "$session_id" | tr -cd 'A-Za-z0-9_-' | cut -c 1-128)
[ -n "$id" ] || id=unknown

# Write to a dot-prefixed .tmp file, then rename: the daemon never sees a
# half-written file, and ignores (and later deletes) any .tmp left behind
# when Claude Code cancels a run.
tmp="$spool/.$id.$$.tmp"
if mkdir -p "$spool" 2>/dev/null &&
  printf '%s\n' "$payload" >"$tmp" 2>/dev/null; then
  mv -f "$tmp" "$spool/$id.json" 2>/dev/null || rm -f "$tmp" 2>/dev/null
fi

# The user's own status line, saved by `precious-tokens install-statusline`
# in a plain file so this script never has to parse JSON to find it. It
# runs the way Claude Code runs status line commands: through /bin/sh,
# with the same payload on stdin, and its exit code becomes ours.
wrapped="$home/wrapped-command"
if [ -s "$wrapped" ]; then
  command=$(cat "$wrapped")
  printf '%s\n' "$payload" | /bin/sh -c "$command"
  exit $?
fi

line="${model:-Claude}"
if [ -n "$context" ]; then line="$line · ctx $context%"; fi
if [ -n "$five_hour" ]; then line="$line · 5h $five_hour%"; fi
printf '%s\n' "$line"
