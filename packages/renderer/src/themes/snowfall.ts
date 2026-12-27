// Snowfall: a winter night. The snowdrift is the context window, read
// against a snow stake marked at 50, 80 and 95%; icicles on the eave are
// the plan limits; snow falls harder as the context fills, and a
// compaction is a gust that blows the drift away. One <canvas>, drawn
// only on the engine's frames. The engine's text layer, shown under the
// scene, carries every number in words, so the canvas is decoration
// (aria-hidden) and its labels are for a glance.

import type { LimitKind, ThemeView, UsageEvent } from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import { level, percent } from "../format.ts";

const SKY_TOP = "#0b1a33";
const SKY_BOTTOM = "#22406b";
const SNOW = "#f4f8ff";
const SNOW_SHADE = "#c9d8ee";
const ICE = "#bfe3ff";
const EAVE = "#3a2a20";
const STAKE = "#e0553d";
const LABEL = "#ffffff";
const WARNING = "#fbb315";
const CRITICAL = "#ff6b6b";
const OUTLINE = "rgba(11, 26, 51, 0.9)";

const LIMITS: Array<{ kind: LimitKind; name: string }> = [
  { kind: "5h", name: "5h" },
  { kind: "weekly", name: "Week" },
];

/** Ground under the drift, as a share of the scene's height. */
const GROUND = 0.06;
/** How much of the height a full context window's drift takes. */
const DRIFT_SPAN = 0.6;
const EAVE_HEIGHT = 0.07;
/** How much of the height a fully used limit's icicle hangs down. */
const ICICLE_SPAN = 0.42;
const GUST_MS = 1_200;

/** The y of the drift's surface for a context %, in a scene h tall. */
export function driftTop(pct: number | null, h: number): number {
  return h * (1 - GROUND - DRIFT_SPAN * ((pct ?? 0) / 100));
}

export function icicleLength(pct: number | null, h: number): number {
  return h * ICICLE_SPAN * ((pct ?? 0) / 100);
}

/** Heavier snow as the context fills: 30 flakes when empty, 220 full. */
export function flakeCount(pct: number | null): number {
  return Math.round(30 + 190 * ((pct ?? 0) / 100));
}

/** The icon that goes with a level, so color never says it alone. */
function icon(pct: number | null): string {
  const lvl = level(pct);
  return lvl === "critical" ? " ⚠" : lvl === "high" ? " ▲" : "";
}

function levelColor(pct: number | null): string {
  const lvl = level(pct);
  return lvl === "critical" ? CRITICAL : lvl === "high" ? WARNING : LABEL;
}

/** Text with a dark outline, readable over both sky and snow. */
function label(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  g.lineJoin = "round";
  g.lineWidth = 4;
  g.strokeStyle = OUTLINE;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}

interface Flake {
  x: number;
  y: number;
  r: number;
  speed: number;
  sway: number;
  phase: number;
}

/** A tiny deterministic random source, so still frames don't shimmer. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Shown {
  context: number | null;
  limits: Partial<Record<LimitKind, number | null>>;
}

export function snowfallTheme(): Theme {
  let ctx: ThemeContext | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let resize: ResizeObserver | null = null;
  let view: ThemeView | null = null;
  let flakes: Flake[] = [];
  const rand = random(7);
  // What is drawn eases toward the view, so changes are seen happening.
  const shown: Shown = { context: null, limits: {} };
  let gustUntil = 0;
  let lastTime = 0;
  let running = false;

  function size(): { w: number; h: number } {
    return { w: canvas?.clientWidth ?? 0, h: canvas?.clientHeight ?? 0 };
  }

  function fitCanvas(): void {
    if (!canvas) return;
    const ratio = globalThis.devicePixelRatio || 1;
    const { w, h } = size();
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    draw();
  }

  function makeFlake(w: number, h: number, anywhere: boolean): Flake {
    return {
      x: rand() * w,
      y: anywhere ? rand() * h : -5,
      r: 1 + rand() * 2.2,
      speed: 18 + rand() * 30,
      sway: 6 + rand() * 14,
      phase: rand() * Math.PI * 2,
    };
  }

  function syncFlakes(): void {
    const { w, h } = size();
    const want = flakeCount(view?.focus?.contextUsedPct ?? null);
    while (flakes.length < want) flakes.push(makeFlake(w, h, true));
    flakes.length = want;
  }

  function ease(
    from: number | null,
    to: number | null,
    step: number,
  ): number | null {
    if (to === null) return null;
    if (from === null || ctx?.reducedMotion) return to;
    const next = from + (to - from) * step;
    return Math.abs(next - to) < 0.05 ? to : next;
  }

  function settle(step: number): boolean {
    const target = view;
    if (!target) return false;
    shown.context = ease(
      shown.context,
      target.focus?.contextUsedPct ?? null,
      step,
    );
    let moving = shown.context !== (target.focus?.contextUsedPct ?? null);
    for (const { kind } of LIMITS) {
      const to = target.limits[kind]?.usedPct ?? null;
      shown.limits[kind] = ease(shown.limits[kind] ?? null, to, step);
      moving ||= shown.limits[kind] !== to;
    }
    return moving;
  }

  function frame(time: number): void {
    if (!ctx || !canvas) return;
    const dt = lastTime ? Math.min(0.1, (time - lastTime) / 1000) : 0;
    lastTime = time;
    const { w, h } = size();
    const surface = driftTop(shown.context, h);
    const gust = time < gustUntil;
    for (const f of flakes) {
      f.y += (gust ? -f.speed * 1.5 : f.speed) * dt;
      f.x +=
        Math.sin(time / 900 + f.phase) * f.sway * dt + (gust ? 120 * dt : 0);
      if (f.y > surface || f.y < -10 || f.x > w + 10 || f.x < -10) {
        Object.assign(f, makeFlake(w, h, false));
      }
    }
    settle(Math.min(1, dt * 3));
    draw(time);
    ctx.requestFrame(frame);
  }

  function start(): void {
    if (running || !ctx || ctx.reducedMotion) return;
    running = true;
    lastTime = 0;
    ctx.requestFrame(frame);
  }

  function draw(time = 0): void {
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const ratio = canvas.width / Math.max(1, canvas.clientWidth);
    const { w, h } = size();
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, SKY_TOP);
    sky.addColorStop(1, SKY_BOTTOM);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    drawEave(g, w, h);
    drawFlakes(g);
    drawDrift(g, w, h, time);
    drawStake(g, w, h);
  }

  function drawFlakes(g: CanvasRenderingContext2D): void {
    g.fillStyle = SNOW;
    for (const f of flakes) {
      g.beginPath();
      g.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      g.fill();
    }
  }

  function drawDrift(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    time: number,
  ): void {
    const top = driftTop(shown.context, h);
    const wave = ctx?.reducedMotion ? 0 : time / 4000;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) {
      const y = top + Math.sin(x / 70 + wave) * 4 + Math.sin(x / 23) * 2;
      g.lineTo(x, y);
    }
    g.lineTo(w, h);
    g.closePath();
    const fill = g.createLinearGradient(0, top, 0, h);
    fill.addColorStop(0, SNOW);
    fill.addColorStop(1, SNOW_SHADE);
    g.fillStyle = fill;
    g.fill();
  }

  /** The stake measures the drift: ticks at the thresholds, and the figure. */
  function drawStake(g: CanvasRenderingContext2D, w: number, h: number): void {
    const x = Math.max(36, w * 0.1);
    const top = driftTop(100, h);
    g.fillStyle = STAKE;
    g.fillRect(x - 3, top - 10, 6, h * (1 - GROUND) - top + 10);
    g.font = "12px system-ui, sans-serif";
    g.textBaseline = "middle";
    for (const mark of [50, 80, 95]) {
      const y = driftTop(mark, h);
      g.fillStyle = STAKE;
      g.fillRect(x - 9, y - 1, 18, 2);
      label(g, `${mark}`, x + 12, y, LABEL);
    }
    const pct = view?.focus?.contextUsedPct ?? null;
    const text = view?.focus
      ? `Context ${percent(pct)}${icon(pct)}`
      : "No session yet";
    g.font = "600 15px system-ui, sans-serif";
    const y = Math.max(top, driftTop(shown.context, h) - 18);
    label(g, text, x + 36, y, levelColor(pct));
  }

  function drawEave(g: CanvasRenderingContext2D, w: number, h: number): void {
    const left = w * 0.55;
    const eave = h * EAVE_HEIGHT;
    g.fillStyle = EAVE;
    g.fillRect(left, 0, w - left, eave);
    g.fillStyle = SNOW;
    g.fillRect(left, eave - 4, w - left, 5);
    g.font = "13px system-ui, sans-serif";
    g.textBaseline = "top";
    LIMITS.forEach(({ kind, name }, i) => {
      if (!view?.limits[kind]) return;
      const x = left + (w - left) * (0.3 + i * 0.4);
      const length = icicleLength(shown.limits[kind] ?? null, h);
      g.fillStyle = ICE;
      g.beginPath();
      g.moveTo(x - 9, eave);
      g.lineTo(x + 9, eave);
      g.lineTo(x, eave + Math.max(4, length));
      g.closePath();
      g.fill();
      const pct = view.limits[kind]?.usedPct ?? null;
      const text = `${name} ${percent(pct)}${icon(pct)}`;
      g.textAlign = "center";
      label(g, text, x, eave + Math.max(4, length) + 6, levelColor(pct));
      g.textAlign = "start";
    });
  }

  return {
    manifest: {
      id: "snowfall",
      name: "Snowfall",
      description: "A snowdrift that deepens as the context fills.",
      metrics: ["context", "limits"],
      reducedMotion: "supported",
      preferredSize: { width: 720, height: 420 },
      showsAllNumbers: false,
    },
    mount(container, context) {
      ctx = context;
      canvas = document.createElement("canvas");
      canvas.className = "scene";
      // The text layer under the scene says all of this in words.
      canvas.setAttribute("aria-hidden", "true");
      canvas.dataset.motion = context.reducedMotion ? "reduced" : "full";
      container.append(canvas);
      if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(fitCanvas);
        resize.observe(canvas);
      }
      fitCanvas();
    },
    update(next) {
      view = next;
      syncFlakes();
      if (ctx?.reducedMotion) settle(1);
      draw();
      start();
    },
    onEvent(event: UsageEvent) {
      if (event.type === "compacted" && !ctx?.reducedMotion) {
        gustUntil = performance.now() + GUST_MS;
      }
    },
    unmount() {
      resize?.disconnect();
      canvas?.remove();
      resize = null;
      canvas = null;
      ctx = null;
      running = false;
      flakes = [];
    },
  };
}
