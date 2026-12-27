# 0010: A pnpm workspace of four packages, on the template's tooling

Status: Accepted · 2026-12-27

## Context

The template set the project up as one TypeScript package (pnpm, Vitest,
ESLint, Prettier, knip, `tsc` build; PR #2). The product has parts that
run in different places: a Node daemon, a browser renderer, a POSIX
shell script that Claude Code runs, and types both sides share. The
brief asks for adapters and themes that never touch each other, and for
themes a third party could write later.

Options:

- **One package, folders per layer.** Least setup; nothing stops the
  renderer importing Node code, and Node and DOM type libraries mix.
- **pnpm workspace, one package per runtime** (`core`, `collector`,
  `statusline`, `renderer`). Each package gets the right `lib` and
  globals; imports across layers go through `core`'s public types.
- **Turborepo or Nx on top.** Caching and task graphs help large repos;
  four packages build in seconds.

## Decision

A pnpm workspace with `packages/core`, `packages/collector`,
`packages/statusline` and `packages/renderer`, keeping the template's
tools. Vitest runs all packages from the root (its `projects` option);
Playwright with `@axe-core/playwright` runs browser and accessibility
tests as `test:e2e`. No Turborepo or Nx.

**Why:** (drafted by Claude) The runtime boundary is the one that bites:
the renderer must never pull in `node:fs`, and the collector must never
assume a DOM. Separate packages make that a type error rather than a
review comment. A build orchestrator would be solving a problem four
small packages don't have.

## Consequences

- Each package has its own `package.json` and `tsconfig.json`; the root
  keeps the shared ESLint, Prettier, Vitest and knip configuration and
  the scripts CI runs.
- Packages stay `private` until packaging (M4) decides what is published
  and how (one npm package with a CLI is the likely shape).
- Limits: cross-package type changes need every dependent package
  rebuilt for `tsc` project references; we use source imports through
  workspace `exports` instead, so there is no build step during
  development, which only works while every package can be run by
  Node's type stripping or Vite.
- Revisit when: a full `scripts/check.sh` takes over 3 minutes, a
  package needs publishing on its own, or a fifth runtime appears (the
  desktop shell in M4).
