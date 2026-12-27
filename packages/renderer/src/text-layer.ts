// The text every theme shares: each number the theme draws, written
// out, so a playful theme never hides the real values from anyone
// (kickoff principle 3). Shown under the theme's scene.

import type { LimitKind, ThemeView } from "@precious-tokens/core";
import {
  LEVEL_LABELS,
  LIMIT_NAMES,
  duration,
  level,
  percent,
} from "./format.ts";

const ORDER: LimitKind[] = ["5h", "weekly", "spend"];

function item(
  name: string,
  value: number | null,
  extra: string | null,
): HTMLElement {
  const li = document.createElement("li");
  const label = LEVEL_LABELS[level(value)];
  const parts = [`${name} ${percent(value)}`, label, extra].filter(Boolean);
  li.textContent = parts.join(", ");
  return li;
}

/** The lines of text for one view, in reading order. */
export function textLayerLines(view: ThemeView): string[] {
  const list = document.createElement("ul");
  fill(list, view);
  return [...list.children].map((li) => li.textContent ?? "");
}

function fill(list: HTMLElement, view: ThemeView): void {
  if (view.focus) {
    list.append(
      item(
        `Context (${view.focus.label})`,
        view.focus.contextUsedPct,
        view.focusIdle ? "idle" : null,
      ),
    );
  } else {
    const li = document.createElement("li");
    li.textContent = "No Claude Code session yet";
    list.append(li);
  }
  for (const kind of ORDER) {
    const limit = view.limits[kind];
    if (!limit) continue;
    const resets =
      limit.stale || limit.resetsAt === null
        ? null
        : `resets in ${duration(limit.resetsAt - view.now)}`;
    list.append(item(LIMIT_NAMES[kind], limit.usedPct, resets));
  }
}

export function renderTextLayer(container: HTMLElement, view: ThemeView): void {
  const list = document.createElement("ul");
  list.className = "text-layer-list";
  fill(list, view);
  container.replaceChildren(list);
}
