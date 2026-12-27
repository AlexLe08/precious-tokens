# Kickoff: local AI usage visualizer (working name: Tokenscape)

You're joining me on a new project. Read this whole file before doing anything, then follow "How we work" and start at Milestone 0.

## How we work

- Talk to me like a senior engineer mentoring a mid-level dev. My professional background is mostly web frontend (with deep accessibility experience). I've done less backend work and very little native macOS or Rust.
- For every design decision, lay out the realistic options, pick one, and explain why it beats the others. Record decisions that matter as short ADRs in `docs/adr/`.
- This is a real product meant to find users, and a portfolio piece second. Prefer choices that hold up after launch over choices that only demo well.
- Work one milestone at a time. Show me the plan, wait for my go-ahead, build, verify it runs, then stop for review. Don't start the next milestone on your own.
- Before relying on any external data format (Claude Code status line payload, log file layouts, Codex session files), check the current official docs or the real files on my machine. Don't trust the formats described below from memory; they change.
- Git: I commit and push myself after reviewing. Stage files by name, never `git add -A` or `commit -am`.
- When this session gets long or the topic shifts, tell me and write a handoff note in `docs/handoff.md` for the next session.

## My environment

- Mac Mini (Apple silicon, 16 GB RAM), current macOS. Terminal: Ghostty, zsh.
- Node 24 pinned via mise; pnpm. Homebrew for system tools.
- Claude Code (Pro plan), installed via Homebrew. I may add Codex CLI or other AI CLIs later.
- Projects live in a "Development Projects" folder on an external SSD. GitHub: AlexLe08.

## What we're building

An app that shows my AI coding tools' usage at a glance, all the time: context window fill, rate-limit windows (5-hour / weekly), and token totals over time. It can be shown as professional stats (bars, sparklines) or as a playful animated scene, and the user picks the theme.

Product principles:

1. **100% local.** No telemetry, no cloud. Usage data never leaves the machine.
2. **Least privilege.** Read only files the AI tools already write. Don't read OAuth tokens or call undocumented endpoints by default. If we ever do, it's opt-in, clearly labeled experimental, and the token is never stored or logged.
3. **Glanceable and accessible.** Every theme exposes the real numbers as text. Respect `prefers-reduced-motion`. Color is never the only signal. Threshold crossings (e.g. context passes 80%) are announced politely to screen readers.
4. **Light on resources.** It runs all day next to dev tools and containers on 16 GB, so idle CPU and memory must stay low.

## Architecture (proposed; challenge it in Milestone 0)

Three layers, so new AI providers and new themes never touch each other:

1. **Collector daemon** (TypeScript on Node 24). Holds a set of **provider adapters**. Each one turns a provider's local data into one normalized `UsageSnapshot`. It serves the latest snapshot plus history over localhost (HTTP + Server-Sent Events) and binds to 127.0.0.1 only.
2. **Renderer** (web front end, TypeScript). Has a **theme engine**. Themes only ever see the normalized snapshot, never provider details.
3. **Shells** that host the renderer: first a browser tab (MVP), later a lightweight desktop app (I'm expecting Tauri over Electron for memory reasons; compare them properly) with a tray/menu bar icon and an optional borderless window pinned to the desktop layer. A native macOS WidgetKit widget may come later (see constraints).

### Provider adapters

Adapter interface (refine it): `id`, `displayName`, `detect()` (is this tool installed / does its data exist?), `watch(onSnapshot)`, `capabilities` (which metrics it can supply). Missing metrics are `null`, never faked.

Initial targets, in order:

- **Claude Code, live:** the status line feature passes a JSON payload on stdin after each response (fields like `context_window.used_percentage`, `context_window_size`, `rate_limits` for Pro/Max, cost, model, session id, transcript path; verify the current schema). We ship a small status line command that forwards the payload to the daemon and still prints a normal status line. It must wrap or chain any status line the user already has, not overwrite it.
- **Claude Code, history:** session JSONL logs under `~/.claude/projects/` for tokens per day/session/model. Look at how ccusage parses these (dedup, cache tokens) before writing our own.
- **Codex CLI (later):** session JSONL under `~/.codex/sessions/`, which reportedly includes rate-limit samples. Verify on a real install.
- **Others (backlog):** Gemini CLI, OpenCode, etc. Investigate when needed. The ChatGPT/Claude web and desktop apps have no local usage data or public usage API, so they're out of scope unless that changes.

### Normalized snapshot (starting point)

Per provider: `contextUsedPct`, `contextTokens`, `contextWindowSize`, `limits[]` (`{ kind: "5h" | "weekly" | ..., usedPct, resetsAt }`), `tokensToday`, `burnRatePerHour`, `model`, `updatedAt`, plus **events** (`compacted`, `limitReset`, `sessionStarted`). Events are what make themes feel alive (snow melts when you compact).

### Theme system

A theme is a self-contained module with a manifest (`id`, `name`, which metrics it uses, supports reduced motion yes/no, preferred size) and a lifecycle: `mount(container, ctx)`, `update(snapshot, prevSnapshot)`, `onEvent(event)`, `unmount()`. The engine handles switching, persistence of the choice, a shared accessible text layer, and frame-rate control. Canvas for particle-heavy scenes, SVG/DOM for the rest. Pause animation when the window is hidden. Design it so a third party could write a theme later without touching core code.

Theme ideas (MVP ships the first three):

1. **Dashboard:** clean bars, sparklines, reset countdowns, burn rate. This is the "truth" view and the baseline for testing data.
2. **Snowfall (flagship):** snow depth = context fill. Storm intensity = 5-hour limit pressure. A snowman that grows across the week = weekly limit. `/compact` = snow melts or gets shoveled. Limit reset = clear morning sky.
3. **RPG HUD:** context as an MP bar, rate limit as HP, tokens as XP with level-ups, a "rest at the inn" animation on reset.
4. Hourglass: sand runs down as the session window is used.
5. Aquarium / tide: water level rises with context, fish get crowded.
6. Campfire: logs burn down as the remaining budget shrinks.
7. Night sky: moon phase tracks the weekly window.
8. Minimal terminal/ASCII: for people who want it in a corner and forgotten.

## Known platform constraints

- **macOS desktop widgets (WidgetKit)** are allowed for third-party apps, but they require a native app with a Swift/SwiftUI widget extension. They render timeline snapshots, not live views, and only support brief transition animations. Continuous falling snow can't run there. A WidgetKit widget could show a static picture of the current state (snow depth, bars) and refresh on a budget. Treat it as a later milestone, not the main display.
- Live animation on the desktop means our own window (a borderless, click-through, desktop-level Tauri window), or a tool like Übersicht. Compare these in Milestone 0.

## Milestones

- **M0 (plan, no app code):** verify the data formats on my machine, challenge the architecture above, choose the repo layout (monorepo with pnpm workspaces?), test framework and lint setup. Write `CLAUDE.md`, `docs/ARCHITECTURE.md` and the first ADRs. Stop for review.
- **M1:** daemon + Claude Code live adapter + status line forwarder + Dashboard theme in a browser tab. Done when I see my real context % update after each Claude Code response.
- **M2:** theme engine extracted properly + Snowfall + RPG HUD + theme picker + reduced-motion and screen-reader passes.
- **M3:** Claude Code history adapter (tokens over time, charts).
- **M4:** desktop shell (tray icon + desktop-pinned window), auto-start option, packaging.
- **M5:** Codex adapter, proving the adapter interface with a second provider.
- **Later:** WidgetKit static widget, theme SDK docs, Linux support, public release.

Start with M0.
