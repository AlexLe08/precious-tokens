// The Dashboard's tokens card: today's total and burn rate, a column
// chart over a chosen range, a table view of the same numbers, and each
// model's share. One series, so one hue (the series color), text in the
// text inks, and every number also written out.

import type {
  History,
  HistoryPoint,
  HistoryRange,
} from "@precious-tokens/core";
import { tokens } from "./format.ts";

const SVG = "http://www.w3.org/2000/svg";
const WIDTH = 600;
const HEIGHT = 160;
const PLOT_TOP = 18;
const PLOT_BOTTOM = 136;
const GAP = 2;

const RANGE_NAMES: Record<HistoryRange, string> = {
  "24h": "24 hours",
  "7d": "7 days",
  "30d": "30 days",
};

const hourFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
});
const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

/** How a point's start is named: its hour, or its day. */
export function pointLabel(history: History, point: HistoryPoint): string {
  if (history.step === "hour") return hourFormat.format(point.start);
  return (history.range === "7d" ? dayFormat : dateFormat).format(point.start);
}

/** The chart's one-sentence summary, for its accessible name. */
export function summary(history: History): string {
  const total = history.points.reduce((sum, p) => sum + p.tokens, 0);
  const per = history.step === "hour" ? "hour" : "day";
  const head = `Tokens per ${per} over the last ${RANGE_NAMES[history.range]}: ${tokens(total, true)} in all`;
  const peak = history.points.reduce<HistoryPoint | null>(
    (best, p) => (p.tokens > (best?.tokens ?? 0) ? p : best),
    null,
  );
  return peak
    ? `${head}; the busiest ${per} was ${pointLabel(history, peak)}, with ${tokens(peak.tokens, true)}.`
    : `${head}.`;
}

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** A bar with a rounded data end and a square base on the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function chart(history: History): SVGElement {
  const root = svg("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    class: "token-chart",
    role: "img",
    "aria-label": summary(history),
  });
  const max = Math.max(0, ...history.points.map((p) => p.tokens));
  const n = Math.max(1, history.points.length);
  const slot = WIDTH / n;
  const plot = PLOT_BOTTOM - PLOT_TOP;
  root.append(
    svg("line", {
      x1: 0,
      x2: WIDTH,
      y1: PLOT_BOTTOM,
      y2: PLOT_BOTTOM,
      class: "axis",
    }),
    svg("line", {
      x1: 0,
      x2: WIDTH,
      y1: PLOT_TOP,
      y2: PLOT_TOP,
      class: "grid",
    }),
  );
  const top = svg("text", { x: 0, y: PLOT_TOP - 6, class: "axis-label" });
  top.textContent = max > 0 ? tokens(max, true) : "No tokens yet";
  root.append(top);
  history.points.forEach((p, i) => {
    const label = `${pointLabel(history, p)}: ${tokens(p.tokens)} tokens`;
    const group = svg("g", { class: "bar" });
    const title = svg("title", {});
    title.textContent = label;
    // The hover target is the whole column, bigger than the bar.
    group.append(
      title,
      svg("rect", {
        x: i * slot,
        y: PLOT_TOP,
        width: slot,
        height: plot,
        class: "hit",
      }),
    );
    if (p.tokens > 0 && max > 0) {
      const h = Math.max(1, (p.tokens / max) * plot);
      const w = Math.max(1, slot - GAP);
      group.append(
        svg("path", {
          d: barPath(i * slot + GAP / 2, PLOT_BOTTOM - h, w, h),
          class: "fill",
        }),
      );
    }
    root.append(group);
  });
  const first = history.points[0];
  const last = history.points.at(-1);
  if (first && last) {
    for (const [p, x, anchor] of [
      [first, 0, "start"],
      [last, WIDTH, "end"],
    ] as const) {
      const t = svg("text", {
        x,
        y: HEIGHT - 4,
        "text-anchor": anchor,
        class: "axis-label",
      });
      t.textContent = pointLabel(history, p);
      root.append(t);
    }
  }
  return root;
}

export function table(history: History): HTMLDetailsElement {
  const details = document.createElement("details");
  const summaryEl = document.createElement("summary");
  summaryEl.textContent = "Show as a table";
  const t = document.createElement("table");
  const head = t.createTHead().insertRow();
  for (const name of [
    history.step === "hour" ? "Hour" : "Day",
    "Tokens",
    "Input",
    "Output",
    "Cache write",
    "Cache read",
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = name;
    head.append(th);
  }
  const body = t.createTBody();
  for (const p of history.points) {
    const row = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = pointLabel(history, p);
    row.append(th);
    for (const v of [
      p.tokens,
      p.input,
      p.output,
      p.cacheCreation,
      p.cacheRead,
    ]) {
      row.insertCell().textContent = tokens(v);
    }
  }
  details.append(summaryEl, t);
  return details;
}

/** A share in whole percent, with "<1%" rather than a misleading 0. */
export function share(part: number, total: number): string {
  if (total <= 0) return "0%";
  const pct = (part / total) * 100;
  return pct > 0 && pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}

export function models(history: History): HTMLElement | null {
  const total = history.models.reduce((sum, m) => sum + m.tokens, 0);
  if (total === 0) return null;
  const section = document.createElement("div");
  const heading = document.createElement("h3");
  heading.id = "models-heading";
  heading.textContent = "By model";
  const list = document.createElement("ul");
  list.className = "models";
  list.setAttribute("aria-labelledby", "models-heading");
  for (const m of history.models) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "model-name";
    // A model name comes from a transcript: text only, never markup.
    name.textContent = m.model;
    const figure = document.createElement("span");
    figure.className = "model-figure";
    figure.textContent = `${tokens(m.tokens, true)} (${share(m.tokens, total)})`;
    item.append(name, figure);
    list.append(item);
  }
  section.append(heading, list);
  return section;
}

export interface TokensCard {
  element: HTMLElement;
  /** New totals from the live view. */
  setTotals(today: number | null, perHour: number | null): void;
  setHistory(history: History | null): void;
}

/** The card's frame; the range radios call `onRange` when changed. */
export function tokensCard(
  range: HistoryRange,
  onRange: (range: HistoryRange) => void,
): TokensCard {
  const element = document.createElement("section");
  element.className = "card tokens";
  element.setAttribute("aria-labelledby", "tokens-heading");
  const heading = document.createElement("h2");
  heading.id = "tokens-heading";
  heading.textContent = "Tokens";
  const stats = document.createElement("dl");
  stats.className = "stats";
  const today = document.createElement("dd");
  const rate = document.createElement("dd");
  for (const [name, value] of [
    ["Today", today],
    ["Burn rate", rate],
  ] as const) {
    const dt = document.createElement("dt");
    dt.textContent = name;
    const pair = document.createElement("div");
    pair.append(dt, value);
    stats.append(pair);
  }
  const picker = document.createElement("fieldset");
  picker.className = "range";
  const legend = document.createElement("legend");
  legend.textContent = "Range";
  picker.append(legend);
  for (const [value, name] of Object.entries(RANGE_NAMES)) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "token-range";
    input.value = value;
    input.checked = value === range;
    input.addEventListener("change", () => onRange(value as HistoryRange));
    label.append(input, ` ${name}`);
    picker.append(label);
  }
  const body = document.createElement("div");
  body.className = "tokens-body";
  body.textContent = "Loading history…";
  element.append(heading, stats, picker, body);
  return {
    element,
    setTotals(t, perHour) {
      today.textContent = t === null ? "unknown" : `${tokens(t, true)} tokens`;
      today.title = t === null ? "" : `${tokens(t)} tokens`;
      rate.textContent =
        perHour === null ? "unknown" : `${tokens(perHour, true)} an hour`;
    },
    setHistory(history) {
      // An open table stays open when the numbers refresh.
      const open = body.querySelector("details")?.open ?? false;
      if (history === null) {
        body.replaceChildren("History isn't available.");
        return;
      }
      const t = table(history);
      t.open = open;
      body.replaceChildren(
        chart(history),
        t,
        ...[models(history)].filter((m) => m !== null),
      );
    },
  };
}
