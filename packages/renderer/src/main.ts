// The renderer's entry: connects to the collector and hands what it
// sends to the theme engine.

import type { History } from "@precious-tokens/core";
import { Announcer } from "./announcer.ts";
import { connect, type ConnectionStatus } from "./connection.ts";
import { ThemeEngine } from "./engine.ts";
import { percent } from "./format.ts";
import { mountPicker } from "./picker.ts";
import { dashboardTheme } from "./themes/dashboard.ts";
import { rpgTheme } from "./themes/rpg.ts";
import { snowfallTheme } from "./themes/snowfall.ts";
import "./style.css";

/** Times like "resets in 2h" and "updated 3m ago" age between updates. */
const REDRAW_MS = 30_000;

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: "Connecting…",
  live: "Live",
  offline:
    "Can't reach the collector. Start it with pnpm start; this page reconnects by itself.",
};

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from index.html`);
  return el as T;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Storage can be switched off; the theme is then not remembered.
    return null;
  }
}

const stage = element("stage");
const status = element("connection");
const engine = new ThemeEngine({
  stage,
  textLayer: element("text-layer"),
  announcer: new Announcer(element("announcements")),
  themes: [dashboardTheme(), snowfallTheme(), rpgTheme()],
  storage: storage(),
  reducedMotionQuery: window.matchMedia("(prefers-reduced-motion: reduce)"),
  history: async (range) => {
    const response = await fetch(`/api/history?range=${range}`);
    return response.ok ? ((await response.json()) as History) : null;
  },
});
engine.start();
mountPicker(
  element<HTMLSelectElement>("theme-picker"),
  engine,
  element("theme-description"),
);

connect("/api/events", {
  onState(next) {
    engine.setState(next);
    stage.setAttribute("aria-busy", "false");
    const focus = engine.view?.focus;
    document.title = focus
      ? `ctx ${percent(focus.contextUsedPct)} · precious-tokens`
      : "precious-tokens";
  },
  onEvent(event) {
    engine.onEvent(event);
  },
  onStatus(next) {
    status.textContent = STATUS_TEXT[next];
    status.dataset.status = next;
  },
});

setInterval(() => {
  if (!document.hidden) engine.redraw();
}, REDRAW_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) engine.redraw();
});
