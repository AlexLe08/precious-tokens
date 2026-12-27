// RPG HUD, as the brief describes it (docs/kickoff.md, "Theme ideas"):
// the session as an adventurer's status panel. MP is the context window
// left, HP the 5-hour limit left, XP the tokens used (from M3's
// history), and a limit reset is a rest at the inn. Stamina, the weekly
// limit left, is an addition the brief doesn't name. Status effects say
// in words what the bars show. DOM and CSS only, no frame loop; the
// animations are CSS and switched off under reduced motion. Like
// Snowfall, the panel is decoration (aria-hidden): the engine's text
// layer says it all in words.

import type { LimitKind, ThemeView, UsageEvent } from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import { level } from "../format.ts";
import "./rpg.css";

/** How long a status effect from an event stays on the panel. */
export const EFFECT_MS = 60_000;
/** XP fills one level every million tokens. */
const TOKENS_PER_LEVEL = 1_000_000;

type BarKey = "mp" | "hp" | "sp";

interface Bar {
  key: BarKey;
  name: string;
  /** What is left is 100 minus what is used; unknown stays unknown. */
  left(view: ThemeView): number | null;
}

function remaining(used: number | null | undefined): number | null {
  return used === null || used === undefined ? null : Math.max(0, 100 - used);
}

const BARS: Bar[] = [
  { key: "mp", name: "MP", left: (v) => remaining(v.focus?.contextUsedPct) },
  { key: "hp", name: "HP", left: (v) => remaining(v.limits["5h"]?.usedPct) },
  {
    key: "sp",
    name: "Stamina",
    left: (v) => remaining(v.limits.weekly?.usedPct),
  },
];

const RESET_BAR: Partial<Record<LimitKind, { key: BarKey; name: string }>> = {
  "5h": { key: "hp", name: "HP" },
  weekly: { key: "sp", name: "Stamina" },
};

/** Level and progress for a token count; null until history supplies it. */
export function experience(
  tokens: number | null,
): { level: number; pct: number } | null {
  if (tokens === null) return null;
  return {
    level: Math.floor(tokens / TOKENS_PER_LEVEL) + 1,
    pct: ((tokens % TOKENS_PER_LEVEL) / TOKENS_PER_LEVEL) * 100,
  };
}

export interface Effect {
  id: string;
  text: string;
  until: number;
}

/** Status effects: lasting ones from the numbers, then recent events. */
export function effects(
  view: ThemeView,
  recent: Effect[],
): Array<{ id: string; text: string }> {
  const out: Array<{ id: string; text: string }> = [];
  const mana = level(view.focus?.contextUsedPct ?? null);
  if (mana === "critical") {
    out.push({ id: "mana-out", text: "⚠ Out of mana: compact soon" });
  } else if (mana === "high") {
    out.push({ id: "mana-low", text: "▲ Low mana" });
  }
  const health = level(view.limits["5h"]?.usedPct ?? null);
  if (health === "critical") {
    out.push({ id: "near-defeat", text: "⚠ Near defeat" });
  } else if (health === "high") {
    out.push({ id: "wounded", text: "▲ Wounded" });
  }
  const stamina = level(view.limits.weekly?.usedPct ?? null);
  if (stamina === "critical") {
    out.push({ id: "exhausted", text: "⚠ Exhausted" });
  } else if (stamina === "high") {
    out.push({ id: "tired", text: "▲ Tired" });
  }
  if (view.focusIdle) out.push({ id: "idle", text: "Resting at camp (idle)" });
  for (const e of recent) {
    if (e.until > view.now) out.push({ id: e.id, text: e.text });
  }
  return out;
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function rpgTheme(now: () => number = Date.now): Theme {
  let root: HTMLElement | null = null;
  let view: ThemeView | null = null;
  let recent: Effect[] = [];
  const parts = new Map<string, HTMLElement>();

  function setBar(key: string, pct: number | null, figure: string): void {
    const fill = parts.get(`${key}-fill`);
    const text = parts.get(`${key}-figure`);
    // CSSOM, not a style attribute: the CSP allows only same-origin styles.
    if (fill) fill.style.inlineSize = `${pct ?? 0}%`;
    if (text) text.textContent = figure;
    parts.get(key)?.classList.toggle("unknown", pct === null);
  }

  function render(): void {
    if (!root) return;
    const focus = view?.focus ?? null;
    const name = parts.get("name");
    const title = parts.get("class");
    if (name) name.textContent = focus?.label ?? "No adventurer yet";
    if (title) {
      title.textContent = focus
        ? `${focus.model ?? "Unknown"} adventurer`
        : "Send a message in Claude Code to begin";
    }
    for (const bar of BARS) {
      const left = view ? bar.left(view) : null;
      setBar(bar.key, left, left === null ? "?" : `${Math.round(left)} / 100`);
      parts.get(bar.key)?.classList.toggle("low", left !== null && left <= 20);
    }
    const xp = experience(view?.tokensToday ?? null);
    setBar("xp", xp?.pct ?? null, xp ? `Level ${xp.level}` : "?");
    parts
      .get("effects")
      ?.replaceChildren(
        ...(view ? effects(view, recent) : []).map((e) =>
          el("li", `effect effect-${e.id}`, e.text),
        ),
      );
  }

  function addBar(container: HTMLElement, key: string, name: string): void {
    const row = el("div", `rpg-bar rpg-${key}`);
    const track = el("div", "rpg-track");
    const fill = el("div", "rpg-fill");
    track.append(fill);
    const figure = el("span", "rpg-figure");
    row.append(el("span", "rpg-label", name), track, figure);
    parts.set(key, row);
    parts.set(`${key}-fill`, fill);
    parts.set(`${key}-figure`, figure);
    container.append(row);
  }

  function addEffect(id: string, text: string): void {
    recent = [
      ...recent.filter((e) => e.id !== id),
      { id, text, until: now() + EFFECT_MS },
    ];
  }

  return {
    manifest: {
      id: "rpg-hud",
      name: "RPG HUD",
      description:
        "An adventurer's status panel: MP is the context window, HP the 5-hour limit.",
      metrics: ["context", "limits", "tokens"],
      reducedMotion: "supported",
      preferredSize: { width: 640, height: 380 },
      showsAllNumbers: false,
    },
    mount(container, ctx: ThemeContext) {
      root = el("div", "rpg");
      root.setAttribute("aria-hidden", "true");
      root.dataset.motion = ctx.reducedMotion ? "reduced" : "full";
      const header = el("div", "rpg-header");
      const who = el("div", "rpg-who");
      const name = el("div", "rpg-name");
      const title = el("div", "rpg-class");
      parts.set("name", name);
      parts.set("class", title);
      who.append(name, title);
      header.append(el("div", "rpg-crest", "✦"), who);
      root.append(header);
      for (const bar of BARS) addBar(root, bar.key, bar.name);
      addBar(root, "xp", "XP");
      const list = el("ul", "rpg-effects");
      parts.set("effects", list);
      root.append(list);
      container.append(root);
      render();
    },
    update(next) {
      view = next;
      recent = recent.filter((e) => e.until > next.now);
      render();
    },
    onEvent(event: UsageEvent) {
      if (event.type === "compacted") {
        addEffect("meditated", "Meditated: mana restored");
      } else if (event.type === "limitReset") {
        const bar = RESET_BAR[event.kind];
        if (!bar) return;
        addEffect(`inn-${bar.key}`, `Rested at the inn: ${bar.name} restored`);
        // Replay the inn's glow on the bar that came back.
        const row = parts.get(bar.key);
        row?.classList.remove("restored");
        void row?.offsetWidth;
        row?.classList.add("restored");
      } else {
        return;
      }
      render();
    },
    unmount() {
      root?.remove();
      root = null;
      parts.clear();
    },
  };
}
