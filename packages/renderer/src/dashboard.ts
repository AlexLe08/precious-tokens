// The Dashboard: plain numbers and meters, no animation. Every value is
// text, so it reads the same to a screen reader as on screen.
//
// Names and labels come from status line payloads, which any local
// process could write, so they only ever go in through textContent.

import type {
  LimitKind,
  LimitWindow,
  SessionState,
  ThemeView,
} from "@precious-tokens/core";
import {
  LEVEL_LABELS,
  LIMIT_NAMES,
  ago,
  duration,
  level,
  percent,
  tokens,
  usd,
} from "./format.ts";

type Child = Node | string | null | false;

function h(
  tag: string,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElement {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs))
    el.setAttribute(name, value);
  for (const child of children) {
    if (child === null || child === false) continue;
    el.append(child);
  }
  return el;
}

/**
 * One row of the meter list: name, bar and figure, plus a status icon
 * and word once the value is high, so color never carries it alone.
 */
function meter(
  name: string,
  value: number | null,
  detail: string | null,
): HTMLElement {
  const lvl = level(value);
  const status = LEVEL_LABELS[lvl];
  const bar = h("div", {
    class: "meter-bar",
    role: "meter",
    "aria-label": name,
    "aria-valuemin": "0",
    "aria-valuemax": "100",
  });
  // ARIA requires a valuenow on a meter, so an unknown value is 0 with
  // valuetext saying what it really is.
  bar.setAttribute("aria-valuenow", String(Math.round(value ?? 0)));
  if (value === null) bar.setAttribute("aria-valuetext", "unknown");
  const fill = h("div", { class: "meter-fill" });
  // CSSOM, not a style attribute: the CSP allows only same-origin styles.
  fill.style.inlineSize = `${value ?? 0}%`;
  bar.append(fill);
  return h(
    "div",
    { class: `meter level-${lvl}${value === null ? " unknown" : ""}` },
    h("span", { class: "meter-name" }, name),
    bar,
    h("span", { class: "meter-figure" }, percent(value)),
    // The status leads the line under the bar, so the bars stay aligned.
    h(
      "span",
      { class: "meter-detail" },
      status &&
        h(
          "span",
          { class: "meter-status" },
          `${lvl === "critical" ? "⚠" : "▲"} ${status}`,
        ),
      status && detail && " · ",
      detail,
    ),
  );
}

function limitDetail(limit: LimitWindow, now: number): string {
  if (limit.stale) return "Reset; waiting for Claude Code's next report";
  if (limit.resetsAt === null) return "Reset time not reported";
  return `Resets in ${duration(limit.resetsAt - now)}`;
}

function contextDetail(session: SessionState): string {
  if (session.contextUsedPct === null) {
    return "Not reported until the first response (and again after /compact)";
  }
  const size = session.contextWindowSize;
  return `${tokens(session.contextTokens)} of ${tokens(size, true)} tokens`;
}

const LIMIT_ORDER: LimitKind[] = ["5h", "weekly", "spend"];

function focusCard(view: ThemeView): HTMLElement {
  const { focus, now } = view;
  if (!focus) {
    return h(
      "section",
      { class: "card empty", "aria-labelledby": "focus-title" },
      h("h2", { id: "focus-title" }, "No Claude Code session yet"),
      h(
        "p",
        {},
        "Run ",
        h("code", {}, "pnpm cli install-statusline"),
        " once, then send a message in Claude Code. Its numbers appear here after each response.",
      ),
    );
  }
  const cost = usd(focus.costUsd);
  return h(
    "section",
    { class: "card", "aria-labelledby": "focus-title" },
    h("h2", { id: "focus-title" }, focus.label),
    h(
      "p",
      { class: "meta" },
      [
        focus.model ?? "Unknown model",
        cost && `${cost} this session`,
        `updated ${ago(focus.updatedAt, now)}`,
      ]
        .filter(Boolean)
        .join(" · "),
      view.focusIdle && h("span", { class: "idle" }, " · idle"),
    ),
    meter("Context window", focus.contextUsedPct, contextDetail(focus)),
  );
}

function limitsCard(view: ThemeView): HTMLElement {
  const rows = LIMIT_ORDER.flatMap((kind) => {
    const limit = view.limits[kind];
    return limit
      ? [meter(LIMIT_NAMES[kind], limit.usedPct, limitDetail(limit, view.now))]
      : [];
  });
  return h(
    "section",
    { class: "card", "aria-labelledby": "limits-title" },
    h("h2", { id: "limits-title" }, "Plan limits"),
    ...(rows.length > 0
      ? rows
      : [
          h(
            "p",
            { class: "meta" },
            "Not reported yet. Claude Code sends them after the first response, on Pro and Max plans.",
          ),
        ]),
  );
}

function sessionsCard(view: ThemeView): HTMLElement | null {
  const sessions = view.provider?.sessions ?? [];
  if (sessions.length < 2) return null;
  const rows = sessions.map((s) =>
    h(
      "tr",
      s.id === view.focus?.id ? { "aria-current": "true" } : {},
      h("th", { scope: "row" }, s.label),
      h("td", {}, s.model ?? "unknown"),
      h("td", { class: "num" }, percent(s.contextUsedPct)),
      h("td", {}, ago(s.updatedAt, view.now)),
    ),
  );
  return h(
    "section",
    { class: "card", "aria-labelledby": "sessions-title" },
    h("h2", { id: "sessions-title" }, "Sessions"),
    h(
      "table",
      {},
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          h("th", { scope: "col" }, "Session"),
          h("th", { scope: "col" }, "Model"),
          h("th", { scope: "col", class: "num" }, "Context"),
          h("th", { scope: "col" }, "Updated"),
        ),
      ),
      h("tbody", {}, ...rows),
    ),
  );
}

/** Draws the whole Dashboard for one view, replacing what was there. */
export function renderDashboard(container: HTMLElement, view: ThemeView): void {
  container.replaceChildren(
    focusCard(view),
    limitsCard(view),
    ...[sessionsCard(view)].filter((el): el is HTMLElement => el !== null),
  );
}
