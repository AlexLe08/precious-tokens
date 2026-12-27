// The renderer's entry: connects to the collector and keeps the
// Dashboard and the screen-reader announcements up to date.

import { buildThemeView, type UsageState } from "@precious-tokens/core";
import { Announcer } from "./announcer.ts";
import { connect, type ConnectionStatus } from "./connection.ts";
import { renderDashboard } from "./dashboard.ts";
import { percent } from "./format.ts";
import "./style.css";

/** Times like "resets in 2h" and "updated 3m ago" age between updates. */
const REDRAW_MS = 30_000;

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "Connecting…",
  live: "Live",
  offline:
    "Can't reach the collector. Start it with pnpm start; this page reconnects by itself.",
};

function element(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from index.html`);
  return el;
}

const main = element("dashboard");
const status = element("connection");
const announcer = new Announcer(element("announcements"));
let state: UsageState | null = null;

function draw(): void {
  if (!state) return;
  const view = buildThemeView(state, Date.now());
  renderDashboard(main, view);
  main.setAttribute("aria-busy", "false");
  document.title = view.focus
    ? `ctx ${percent(view.focus.contextUsedPct)} · precious-tokens`
    : "precious-tokens";
}

connect("/api/events", {
  onState(next) {
    state = next;
    draw();
  },
  onEvent(event) {
    announcer.announce(event);
  },
  onStatus(next) {
    status.textContent = STATUS_TEXT[next];
    status.dataset.status = next;
  },
});

setInterval(() => {
  if (!document.hidden) draw();
}, REDRAW_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) draw();
});
