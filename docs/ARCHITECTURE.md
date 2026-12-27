# Architecture

How precious-tokens is put together, and why. The decisions behind each
part are in [`docs/decisions/`](decisions/README.md); data formats are in
[`docs/formats/`](formats/claude-code.md).

## Principles

From the [product brief](kickoff.md):

1. **100% local.** No telemetry, no network calls beyond 127.0.0.1.
2. **Least privilege.** Read only files the AI tools already write. The
   one write outside our own folder is the opt-in, reversible status line
   install in `~/.claude/settings.json`. No
   OAuth tokens, no undocumented endpoints.
3. **Glanceable and accessible.** Every theme exposes the real numbers
   as text; `prefers-reduced-motion` is respected; colour is never the
   only signal; threshold crossings are announced politely.
4. **Light on resources.** Idle CPU near zero; no polling where a file
   watcher or an event will do.

## Overview

```text
 Claude Code ──stdin──▶ status line forwarder ──atomic write──▶ spool dir
   (per response)       (POSIX sh; prints the          ~/.precious-tokens/spool/
                         user's own status line)        claude-code/<session>.json
                                                                │ chokidar
 ~/.claude/projects/*.jsonl ───────────────────────────────┐    ▼
                                                           │  collector daemon (Node)
                                                           └─▶ ├ provider adapters
                                                               ├ state + events
                                                               ├ history store (M3)
                                                               └ HTTP + SSE on 127.0.0.1
                                                                        │
                                                    renderer (browser tab; later Tauri)
                                                      ├ theme engine
                                                      ├ shared accessible text layer
                                                      └ themes: Dashboard, Snowfall, RPG HUD
```

Three layers, so a new provider and a new theme never touch each other:

1. **Collector**: provider adapters turn each tool's local data into one
   normalized snapshot; the daemon keeps the latest state, derives
   events, and serves both over localhost.
2. **Renderer**: a web front end. Themes see only the normalized
   snapshot and events, never provider details.
3. **Shells**: a browser tab (M1), later a desktop app (M4).

## Repository layout

A pnpm workspace ([decision 0010](decisions/0010-workspace-layout-and-tooling.md)):

| Package               | What it holds                                                                                                 | Runs in |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | ------- |
| `packages/core`       | Snapshot and event types, the theme contract, pure helpers (staleness, limit roll-over)                       | both    |
| `packages/collector`  | Daemon, adapters, HTTP/SSE server, history store, CLI (`start`, `install-statusline`, `uninstall-statusline`) | Node    |
| `packages/statusline` | The POSIX shell forwarder                                                                                     | `sh`    |
| `packages/renderer`   | Vite app: theme engine, built-in themes, accessible text layer                                                | browser |

Everything is private to the workspace until packaging (M4) decides how
it ships.

## Ingestion: the status line forwarder

[Decision 0011](decisions/0011-status-line-ingestion-through-a-spool.md).
Claude Code pipes a JSON payload to the status line command after each
response. Our forwarder:

1. Reads stdin once into memory.
2. Writes it atomically (a `.<name>.tmp` file, then `mv`) to
   `~/.precious-tokens/spool/claude-code/<session_id>.json`, mode `600`,
   with the session id reduced to `[A-Za-z0-9_-]`. The daemon ignores
   `*.tmp` files (deleting ones over a minute old, left when Claude Code
   cancels a run) and keys sessions on the `session_id` inside the file,
   not the file name.
3. If the user had a status line before installing, pipes the same
   payload to that command (read from
   `~/.precious-tokens/wrapped-command`, a plain `600` file) and prints
   its output unchanged. Otherwise it prints a short default line.

It never talks to the network and never fails the status line: any error
in step 2 is ignored, so Claude Code's own display can't break because of
us. The daemon doesn't need to be running; it reads the latest files when
it starts.

`precious-tokens install-statusline` edits `~/.claude/settings.json`:
it backs up the file, remembers the existing `statusLine` (in
`~/.precious-tokens/wrapped-statusline.json`, plus its command in
`wrapped-command`), and points `statusLine.command` at the forwarder,
keeping `padding` and `refreshInterval`. It writes through a symlinked
`settings.json` to its target rather than replacing the link.
`uninstall-statusline` puts the original back, but only while
`statusLine` still points at our forwarder. A `statusLine` in project
or managed settings overrides the user's, so the installer warns that
such projects send no live data.

## Normalized model

[Decision 0013](decisions/0013-normalized-usage-model.md). Rate limits
belong to the account; context belongs to a session. Every metric a
provider can't supply is `null`, never a guess.

```ts
interface UsageState {
  generatedAt: number; // epoch ms
  providers: ProviderState[];
}

interface ProviderState {
  id: string; // "claude-code"
  displayName: string;
  capabilities: Capability[]; // which metrics this provider can ever supply
  limits: LimitWindow[]; // account-level
  limitsUpdatedAt: number | null;
  sessions: SessionState[]; // most recently active first
  tokensToday: number | null; // from history (M3)
  burnRatePerHour: number | null; // from history (M3)
}

interface LimitWindow {
  kind: "5h" | "weekly" | "spend";
  usedPct: number | null; // 0-100, as reported; null once reset and not yet re-reported
  resetsAt: number | null; // epoch ms
  stale: boolean; // resetsAt has passed; waiting for fresh data
}

interface SessionState {
  id: string;
  label: string; // session_name, else the project folder's name
  model: string | null;
  contextUsedPct: number | null; // of the auto-compact window
  contextTokens: number | null;
  contextWindowSize: number | null;
  costUsd: number | null; // list-price estimate
  updatedAt: number;
}

type UsageEvent =
  | { type: "sessionStarted"; provider: string; sessionId: string; at: number }
  | { type: "compacted"; provider: string; sessionId: string; at: number }
  | {
      type: "limitReset";
      provider: string;
      kind: LimitWindow["kind"];
      at: number;
    }
  | {
      type: "thresholdCrossed";
      provider: string;
      metric: "context" | LimitWindow["kind"];
      threshold: number;
      direction: "up" | "down";
      at: number;
    };
```

**Which session do themes show?** The **focus session**: the most
recently updated one, unless the user pins another. Themes get it as
`ctx.focus`; the Dashboard also lists every session.

**Staleness:** a limit whose `resetsAt` has passed has `usedPct: null`
and `stale: true` ("reset, waiting for data") until a fresh payload
arrives; it isn't shown as 0%, because usage elsewhere (claude.ai) may
already count against the new window. The daemon
emits `limitReset` at that moment (it sets a timer for the nearest
`resetsAt`). A session not updated for 30 minutes is shown as idle; one
idle for 24 hours is dropped from the live view and its spool file
deleted.

## Daemon and API

[Decision 0012](decisions/0012-localhost-server-security.md).
`node:http` on `127.0.0.1` (port 41437 by default, `PRECIOUS_TOKENS_PORT`
to change it), read-only:

| Route                                 | Returns                                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/state`                      | The current `UsageState`                                                                                                                                        |
| `GET /api/events`                     | Server-Sent Events: `state` (full `UsageState`) and `usage-event` messages                                                                                      |
| `GET /api/history?range=24h\|7d\|30d` | Token history (`History` in `packages/core/src/history.ts`): points per local hour (24h) or day, with each model's share; any other parameter or value is a 400 |
| `GET /*`                              | The built renderer, from the same origin                                                                                                                        |

Every request must carry a `Host` of `127.0.0.1:<port>` or
`localhost:<port>` (blocks DNS rebinding). Requests whose
`Sec-Fetch-Site` is `cross-site` or `same-site`, or with an `Origin`
(including `null`) that doesn't match the `Host`, are refused, and no
CORS headers are ever sent, so other web pages can't read the data.
Static files are served only from a list of the renderer's built files
made at startup, never by mapping the URL to a path. There are no write
routes: data only enters through files.

The full state is small (a few KB), so SSE sends the whole state on each
change instead of diffs; it changes at most a few times a minute.

## Adapters

```ts
interface ProviderAdapter {
  id: string;
  displayName: string;
  capabilities: Capability[];
  detect(): Promise<boolean>; // is the tool installed / does its data exist?
  start(sink: AdapterSink): Promise<void>; // begin watching
  stop(): Promise<void>;
}

interface AdapterSink {
  limits(limits: LimitWindow[], at: number): void;
  session(session: SessionState): void;
  sessionGone(sessionId: string): void;
  event(event: UsageEvent): void;
}
```

Parsing is pure functions over the raw input (one payload, one JSONL
line), tested with recorded fixtures; watching is a thin layer on top.
That keeps the parsers portable if the collector moves into a desktop
shell's own runtime later.

- **`claude-code` live** (M1): watches the spool directory.
- **`claude-code` history** (M3,
  [decision 0014](decisions/0014-history-store-in-node-sqlite.md)):
  scans `~/.claude/projects/**/*.jsonl` in the background after start,
  then watches it. It reads only what each file appended since its
  stored byte offset, counts each (`message.id`, `requestId`) once, and
  stores 15-minute token buckets per model in
  `~/.precious-tokens/history.sqlite` (`node:sqlite`), so history
  outlives Claude Code's 30-day cleanup. It sets the provider's
  `tokensToday` (since local midnight) and `burnRatePerHour` (the last
  45 to 60 minutes), refreshed each minute.
- **`codex`** (M5): `~/.codex/sessions/`, to be verified on a real install.

## Renderer and themes

The theme contract lives in `packages/core/src/theme.ts`, its own entry
point (`@precious-tokens/core/theme`) because it needs DOM types, so a
theme can be written against it alone:

```ts
interface ThemeManifest {
  id: string;
  name: string;
  metrics: Array<"context" | "limits" | "tokens">;
  description: string; // one sentence, for the picker
  reducedMotion: "supported" | "static-only";
  preferredSize: { width: number; height: number };
  showsAllNumbers: boolean; // true hides the engine's text layer
}

interface Theme {
  manifest: ThemeManifest;
  mount(container: HTMLElement, ctx: ThemeContext): void;
  update(state: ThemeView, prev: ThemeView | null): void;
  onEvent?(event: UsageEvent): void;
  unmount(): void;
}

interface ThemeContext {
  reducedMotion: boolean; // live, from prefers-reduced-motion
  requestFrame(cb: (t: number) => void): void; // the engine's frame scheduler
  history(range: "24h" | "7d" | "30d"): Promise<History | null>; // for charts
}
```

The engine owns: choosing and persisting the theme (`localStorage`), the
**shared accessible text layer** (always-present text with every number,
and a polite live region for threshold crossings, rate-limited so it
never chatters), the frame scheduler (one `requestAnimationFrame` loop,
capped frame rate, paused when the page is hidden), and the reduced
motion flag (a theme is mounted again when it changes). Themes draw;
they never announce on their own. The engine is
`packages/renderer/src/engine.ts`; themes are in
`packages/renderer/src/themes/`, and the picker is a labelled native
`<select>`.

Particle-heavy themes (Snowfall) use one `<canvas>`; the rest use SVG
and DOM.

Built-in themes: **Dashboard** (meters and a sessions table; shows every
number itself) and **Snowfall**, as the brief describes it. It is a
canvas night scene:

- The snow's depth is the context window, read against a stake marked
  at 50, 80 and 95%.
- The storm's strength (how many flakes, how much wind) is the 5-hour
  limit.
- A snowman grows across the week with the weekly limit.
- `/compact` melts the drift.
- A limit reset brings a clear morning sky for a minute.

With reduced motion, Snowfall is a still picture redrawn on each update.
Canvas labels pair any warning color with ▲ or ⚠, and the text layer
under the scene says everything in words. Measured at about 4.8% of a
core at 30 fps (headless Chromium, software rendering), close to the
budget; the sky is painted once and copied each frame.

**RPG HUD**, also from the brief, is a DOM and CSS status panel: MP is
the context window left, HP the 5-hour limit left, Stamina the weekly
limit left, and XP levels up every million tokens used today (from the
history adapter, so it starts again each day). A limit reset is a rest at the inn,
and status effects ("▲ Low mana", "⚠ Near defeat") say in words what
the bars show. It needs no frame loop, and its CSS animations are off
under reduced motion.

## Desktop shell (M4, not decided)

The brief asks for Tauri vs Electron, and our own window vs Übersicht,
to be compared in M0. That comparison is deferred to M4 on purpose: it
needs measurements on a Mac, which the unattended M0 to M3 run doesn't
have ([decision 0009](decisions/0009-unattended-agent-run.md)), and
nothing before M4 depends on it.

Tauri vs Electron, and how the Node collector ships with it (a Node
sidecar would cost a large part of Tauri's memory advantage), is decided
in M4 with measurements. Until then nothing in the renderer may assume
a browser tab beyond standard web APIs, and the collector's parsing
stays free of daemon concerns.

## Resource budget

Targets the M1 to M3 work is measured against, on the owner's 16 GB
Mac:

- Daemon idle: < 1% CPU, < 100 MB RSS. Measured in M1 on Linux: 0%
  CPU over a minute, 89 MB RSS. Node 26 alone idles at 48 MB and its
  type stripping adds 12 MB, so the first target (60 MB) was out of
  reach for any Node daemon; stripping types ahead of time when M4
  packages the app would win back about 12 MB.
- Renderer with an animated theme visible: < 5% CPU of one core at
  30 fps; 0% when hidden.
- Forwarder: < 20 ms per status line update.
