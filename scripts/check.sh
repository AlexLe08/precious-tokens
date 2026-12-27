#!/usr/bin/env bash
# The checks CI runs (.github/workflows/ci.yml, the `check` job): lint,
# formatting, unused code, type-check, tests with coverage, the build,
# then end-to-end tests once package.json defines test:e2e (run
# `pnpm test:e2e:setup` once first; CI runs it every time).
# Prints one line per step; the full output of each goes to
# .logs/<step>.log, and a failing step also prints its last 30 lines.
#
# Usage: scripts/check.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
logs="$root/.logs"
mkdir -p "$logs"
cd "$root"
failed=0

# run <name> <command...>
run() {
  local name=$1
  shift
  local log="$logs/$name.log"
  if "$@" >"$log" 2>&1; then
    echo "pass  $name"
  else
    echo "FAIL  $name  (full log: .logs/$name.log)"
    tail -n 30 "$log"
    failed=1
  fi
}

run lint pnpm lint
run format pnpm format:check
run unused pnpm knip
run typecheck pnpm typecheck
run test pnpm test
run build pnpm build
# End-to-end and accessibility tests in a real browser, once the project
# has them (CI's matching step does the same).
if node -e "process.exit(require('./package.json').scripts?.['test:e2e'] ? 0 : 1)"; then
  run e2e pnpm test:e2e
fi

# Spelling, as CI's typos job (spelling.yml) checks it, where typos is
# installed (`brew install typos-cli`).
if command -v typos >/dev/null 2>&1; then
  run spelling typos
else
  echo "skip  spelling  (typos isn't installed)"
fi

exit "$failed"
