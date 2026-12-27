// Snowfall, as the brief describes it (docs/kickoff.md, "Theme ideas"):
// snow depth is the context window, read against a stake marked at 50,
// 80 and 95%; the storm's strength is the 5-hour limit's pressure; a
// snowman grows across the week with the weekly limit; /compact melts
// the drift; a limit reset brings a clear morning sky. One <canvas>,
// drawn only on the engine's frames. The engine's text layer, shown
// under the scene, carries every number in words, so the canvas is
// decoration (aria-hidden) and its labels are for a glance.

import type { ThemeView, UsageEvent } from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import { level, percent } from "../format.ts";

const NIGHT = ["#0b1a33", "#22406b"] as const;
const MORNING = ["#7fb2e5", "#f6d7a7"] as const;
const SNOW = "#f4f8ff";
const SNOW_SHADE = "#c9d8ee";
const STAKE = "#e0553d";
const COAL = "#1b1b1b";
const CARROT = "#f08a24";
const LABEL = "#ffffff";
const WARNING = "#fbb315";
const CRITICAL = "#ff6b6b";
const OUTLINE = "rgba(11, 26, 51, 0.9)";

/** Ground under the drift, as a share of the scene's height. */
const GROUND = 0.06;
/** How much of the height a full context window's drift takes. */
const DRIFT_SPAN = 0.6;
/** The snowman's height at the start and at the end of the week. */
const SNOWMAN_MIN = 0.12;
const SNOWMAN_SPAN = 0.3;
/** How long the clear morning sky lasts after a limit resets. */
export const CLEAR_SKY_MS = 60_000;

/** The y of the drift's surface for a context %, in a scene h tall. */
export function driftTop(pct: number | null, h: number): number {
  return h * (1 - GROUND - DRIFT_SPAN * ((pct ?? 0) / 100));
}

/** The snowman grows with the weekly limit used. */
export function snowmanHeight(pct: number | null, h: number): number {
  return h * (SNOWMAN_MIN + SNOWMAN_SPAN * ((pct ?? 0) / 100));
}

/** The storm: 20 flakes with no 5-hour pressure, 240 at the limit. */
export function flakeCount(fiveHourPct: number | null): number {
  return Math.round(20 + 220 * ((fiveHourPct ?? 0) / 100));
}

/** Sideways wind in px/s, stronger as the 5-hour limit fills. */
export function wind(fiveHourPct: number | null): number {
  return 90 * ((fiveHourPct ?? 0) / 100);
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

/** Text with a dark outline, readable over sky and snow alike. */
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
  /** Position as a share of the scene, so a resize keeps the spread. */
  x: number;
  y: number;
  r: number;
  speed: number;
  sway: number;
  phase: number;
}

/** A small deterministic random source, so still frames don't shimmer. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Shown {
  context: number | null;
  weekly: number | null;
}

export function snowfallTheme(now: () => number = Date.now): Theme {
  let ctx: ThemeContext | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let resize: ResizeObserver | null = null;
  let stopWatchingRatio: (() => void) | null = null;
  let view: ThemeView | null = null;
  let flakes: Flake[] = [];
  const rand = random(7);
  // What is drawn eases toward the view, so a change is seen happening:
  // after /compact the drift melts down rather than vanishing.
  const shown: Shown = { context: null, weekly: null };
  let clearSkyUntil = 0;
  let clearSkyTimer: ReturnType<typeof setTimeout> | null = null;
  /** The sky, painted once per size and time of day, then copied each frame. */
  let skyCache: { key: string; image: HTMLCanvasElement } | null = null;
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

  // A ResizeObserver doesn't fire when only the pixel ratio changes (the
  // window moved to a display with another density, or the page was
  // zoomed without its CSS size changing), and the canvas would then be
  // stretched and blurry. A resolution query matches only the ratio it
  // was made for, so after each change it is made again for the new one.
  function watchRatio(): void {
    stopWatchingRatio?.();
    stopWatchingRatio = null;
    if (typeof globalThis.matchMedia !== "function") return;
    const ratio = globalThis.devicePixelRatio || 1;
    const query = globalThis.matchMedia(`(resolution: ${ratio}dppx)`);
    const changed = (): void => {
      fitCanvas();
      watchRatio();
    };
    query.addEventListener("change", changed);
    stopWatchingRatio = () => query.removeEventListener("change", changed);
  }

  function makeFlake(anywhere: boolean): Flake {
    return {
      x: rand(),
      y: anywhere ? rand() : -0.02,
      r: 1 + rand() * 2.2,
      speed: 0.05 + rand() * 0.08,
      sway: 6 + rand() * 14,
      phase: rand() * Math.PI * 2,
    };
  }

  function fiveHour(): number | null {
    return view?.limits["5h"]?.usedPct ?? null;
  }

  function clearSky(): boolean {
    return now() < clearSkyUntil;
  }

  function syncFlakes(): void {
    const want = clearSky() ? 0 : flakeCount(fiveHour());
    while (flakes.length < want) flakes.push(makeFlake(true));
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

  function settle(step: number): void {
    shown.context = ease(
      shown.context,
      view?.focus?.contextUsedPct ?? null,
      step,
    );
    shown.weekly = ease(
      shown.weekly,
      view?.limits.weekly?.usedPct ?? null,
      step,
    );
  }

  function frame(time: number): void {
    if (!ctx || !canvas) return;
    const dt = lastTime ? Math.min(0.1, (time - lastTime) / 1000) : 0;
    lastTime = time;
    const { w, h } = size();
    if (flakes.length > 0 && clearSky()) syncFlakes();
    const surface = driftTop(shown.context, h) / Math.max(1, h);
    const drift = wind(fiveHour()) / Math.max(1, w);
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.x +=
        ((Math.sin(time / 900 + f.phase) * f.sway) / Math.max(1, w) + drift) *
        dt;
      if (f.y > surface || f.x > 1.02 || f.x < -0.02)
        Object.assign(f, makeFlake(false));
    }
    settle(Math.min(1, dt * 2));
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
    drawSky(g, w, h);

    drawFlakes(g, w, h);
    drawDrift(g, w, h, time);
    drawSnowman(g, w, h);
    drawStake(g, w, h);
    drawStorm(g, w);
  }

  function drawSky(g: CanvasRenderingContext2D, w: number, h: number): void {
    const colors = clearSky() ? MORNING : NIGHT;
    const key = `${w}x${h}:${colors[0]}`;
    if (skyCache?.key !== key) {
      const image = document.createElement("canvas");
      image.width = Math.max(1, w);
      image.height = Math.max(1, h);
      const sg = image.getContext("2d");
      if (sg) {
        const sky = sg.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, colors[0]);
        sky.addColorStop(1, colors[1]);
        sg.fillStyle = sky;
        sg.fillRect(0, 0, w, h);
      }
      skyCache = { key, image };
    }
    g.drawImage(skyCache.image, 0, 0, w, h);
  }

  function drawFlakes(g: CanvasRenderingContext2D, w: number, h: number): void {
    g.fillStyle = SNOW;
    for (const f of flakes) {
      g.beginPath();
      g.arc(f.x * w, f.y * h, f.r, 0, Math.PI * 2);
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
      g.lineTo(x, top + Math.sin(x / 70 + wave) * 4 + Math.sin(x / 23) * 2);
    }
    g.lineTo(w, h);
    g.closePath();
    const fill = g.createLinearGradient(0, top, 0, h);
    fill.addColorStop(0, SNOW);
    fill.addColorStop(1, SNOW_SHADE);
    g.fillStyle = fill;
    g.fill();
  }

  /** Stands on the drift, so it is always in view, and grows over the week. */
  function drawSnowman(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
  ): void {
    const weekly = view?.limits.weekly;
    if (!weekly) return;
    const x = w * 0.78;
    const base = driftTop(shown.context, h) + 6;
    // On a deep drift there is less sky: keep the head and label in view.
    const room = Math.max(0, base - 48);
    const height = Math.min(snowmanHeight(shown.weekly, h), room);
    const radii = [0.22, 0.16, 0.11].map((r) => r * height);
    let y = base;
    for (const r of radii) {
      y -= r;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = SNOW;
      g.fill();
      g.strokeStyle = SNOW_SHADE;
      g.lineWidth = 2;
      g.stroke();
      y -= r * 0.8;
    }
    const head = radii[2] ?? 0;
    const headY = y + head * 0.8;
    g.fillStyle = COAL;
    for (const dx of [-0.35, 0.35]) {
      g.beginPath();
      g.arc(
        x + dx * head,
        headY - head * 0.2,
        Math.max(1.5, head * 0.12),
        0,
        Math.PI * 2,
      );
      g.fill();
    }
    g.fillStyle = CARROT;
    g.beginPath();
    g.moveTo(x, headY);
    g.lineTo(x + head * 0.9, headY + head * 0.12);
    g.lineTo(x, headY + head * 0.24);
    g.closePath();
    g.fill();
    g.font = "600 14px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "bottom";
    const pct = weekly.usedPct;
    label(
      g,
      `Week ${percent(pct)}${icon(pct)}`,
      x,
      Math.max(22, headY - head - 6),
      levelColor(pct),
    );
    g.textAlign = "start";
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

  /** The storm's own figure, top right; or the morning after a reset. */
  function drawStorm(g: CanvasRenderingContext2D, w: number): void {
    g.font = "600 14px system-ui, sans-serif";
    g.textAlign = "end";
    g.textBaseline = "top";
    if (clearSky()) {
      label(g, "Limit reset: clear skies", w - 14, 12, LABEL);
    } else if (view?.limits["5h"]) {
      const pct = fiveHour();
      label(
        g,
        `Storm (5h) ${percent(pct)}${icon(pct)}`,
        w - 14,
        12,
        levelColor(pct),
      );
    }
    g.textAlign = "start";
  }

  return {
    manifest: {
      id: "snowfall",
      name: "Snowfall",
      description:
        "Snow piles up as the context fills; the storm is the 5-hour limit and the snowman the week.",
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
      watchRatio();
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
      if (event.type !== "limitReset") return;
      clearSkyUntil = now() + CLEAR_SKY_MS;
      syncFlakes();
      draw();
      // Bring the snow back when the morning is over, without waiting
      // for the next update (with reduced motion nothing else redraws).
      if (clearSkyTimer) clearTimeout(clearSkyTimer);
      clearSkyTimer = setTimeout(() => {
        clearSkyTimer = null;
        syncFlakes();
        draw();
      }, CLEAR_SKY_MS + 50);
    },
    unmount() {
      resize?.disconnect();
      stopWatchingRatio?.();
      stopWatchingRatio = null;
      if (clearSkyTimer) clearTimeout(clearSkyTimer);
      clearSkyTimer = null;
      canvas?.remove();
      resize = null;
      canvas = null;
      ctx = null;
      running = false;
      flakes = [];
      skyCache = null;
    },
  };
}
