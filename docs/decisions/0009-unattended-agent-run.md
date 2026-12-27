# 0009: Agents build M0 to M3 unattended, merging their own PRs

Status: Accepted · 2026-12-27

## Context

The product brief ([`docs/kickoff.md`](../kickoff.md)) plans milestones
M0 to M5. The owner wants M0 to M3 built by Claude Code with little
supervision, in a cloud session, and to review the result at handover
rather than PR by PR. The template's defaults assume an owner in the
loop:

- `Merges: owner` ([0004](0004-who-merges-is-per-project.md)).
- Agents never write a record's **Why**.
- A new runtime dependency is the owner's call, and a PR that adds one
  waits for the owner even with `Merges: agents`.
- At most 8 of the owner's PRs merged a day
  ([0006](0006-working-habits.md)); PRs an agent opens through the
  owner's account count as the owner's.

Each of these would stop an unattended run at its first instance. The
owner answered each in the kickoff conversation on 2026-12-27.

## Decision

For this project:

1. `Merges: agents`. Guard-rail PRs (`.github/`, `.githooks/`,
   `.claude/settings.json`, the Merging section) still wait for the
   owner; CI is set up in the first PR so the run shouldn't need one.
2. The main session writes each record's **Why**, marked
   "(drafted by Claude)", so the reasoning is captured when the choice
   is made. The owner may rewrite any of them.
3. Runtime and dev dependencies are pre-approved: Vite, Vitest,
   Playwright, axe-core and their companions, chokidar for file
   watching, and any other the agent concludes is needed. Each PR that
   adds one names it and says why in its body, and such a PR may merge
   without waiting.
4. This project's agent PRs are exempt from the 8-a-day limit. Deep-read
   candidates are still marked in each PR body.
5. The unattended run stops after M3. M4 (the macOS desktop shell) needs
   a Mac to build and verify, which the cloud container isn't.

**Why:** (drafted by Claude, from the owner's answers) The owner is
focused elsewhere while this is built, so every gate that waits on them
turns into a stall rather than a review. The gates that remain are the
ones that protect the repository itself (CI, rulesets, settings) and
the handover review, where the owner checks the result on real data on
their own Mac.

## Consequences

- Code reaches `main` that no human has read line by line; the
  reviewer subagent and CI are the only gates until handover. The
  handover report lists every PR, and the deep-read candidates among
  them, so the owner can choose what to read afterwards.
- Dependencies can grow without a human check. Naming each in its PR
  keeps them auditable, and knip flags unused ones.
- A change that needs `.github/` mid-run stalls until the owner returns;
  the agent works on other tasks meanwhile and reports it.
- Real-data checks happen in the container (its own Claude Code logs
  and status line payloads) and against official docs, not on the
  owner's Mac; anything specific to the owner's Pro plan is unverified
  until handover.

- Revisit when: the run reaches handover (set `Merges:` and these
  exceptions back deliberately, not by default), or a merged PR turns
  out to need reverting because no human saw it first.
