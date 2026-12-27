// The theme engine: themes only draw. The engine owns everything a theme
// must not get wrong on its own (docs/ARCHITECTURE.md, "Renderer and
// themes"): which theme is shown and remembering it, the text layer with
// every number, what screen readers hear, one capped frame loop that
// stops while the page is hidden, and the reduced-motion flag.

import {
  buildThemeView,
  type History,
  type HistoryRange,
  type ThemeView,
  type UsageEvent,
  type UsageState,
} from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import type { Announcer } from "./announcer.ts";
import { renderTextLayer } from "./text-layer.ts";

export const STORAGE_KEY = "precious-tokens.theme";
/** Themes animate at up to 30 fps: smooth enough, and half the CPU of 60. */
export const FRAME_MS = 1000 / 30;

export interface EngineOptions {
  stage: HTMLElement;
  textLayer: HTMLElement;
  announcer: Pick<Announcer, "announce">;
  themes: Theme[];
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  reducedMotionQuery?: MediaQueryList | null;
  now?: () => number;
  raf?: (callback: FrameRequestCallback) => number;
  /** Where themes get token history; none means they get null. */
  history?: (range: HistoryRange) => Promise<History | null>;
  doc?: Document;
}

export class ThemeEngine {
  readonly themes: Theme[];
  #options: EngineOptions;
  #theme: Theme | null = null;
  #state: UsageState | null = null;
  #view: ThemeView | null = null;
  #frameCallbacks: Array<(time: number) => void> = [];
  #frameScheduled = false;
  /** Bumped on every mount, so an unmounted theme's context goes inert. */
  #generation = 0;
  #lastFrame = Number.NEGATIVE_INFINITY;
  #now: () => number;
  #raf: (callback: FrameRequestCallback) => number;
  #doc: Document;

  constructor(options: EngineOptions) {
    if (options.themes.length === 0) throw new Error("No themes to show");
    this.#options = options;
    this.themes = options.themes;
    this.#now = options.now ?? Date.now;
    this.#raf = options.raf ?? ((cb) => requestAnimationFrame(cb));
    this.#doc = options.doc ?? document;
    options.reducedMotionQuery?.addEventListener("change", () => {
      // A theme reads the flag when it mounts; mounting again is the one
      // way every theme is sure to honour the change.
      if (this.#theme) this.#mount(this.#theme);
    });
    this.#doc.addEventListener("visibilitychange", () => {
      if (!this.#doc.hidden) this.#schedule();
    });
  }

  get current(): Theme | null {
    return this.#theme;
  }

  /** The view the current theme last drew. */
  get view(): ThemeView | null {
    return this.#view;
  }

  /** Shows the saved theme, or the first one. */
  start(): void {
    let saved: string | null = null;
    try {
      saved = this.#options.storage?.getItem(STORAGE_KEY) ?? null;
    } catch {
      // Blocked storage only means the choice isn't remembered.
    }
    const theme =
      this.themes.find((t) => t.manifest.id === saved) ?? this.themes[0];
    if (theme) this.#mount(theme);
  }

  /** Switches theme and remembers the choice. Unknown ids are ignored. */
  select(id: string): void {
    const theme = this.themes.find((t) => t.manifest.id === id);
    if (!theme || theme === this.#theme) return;
    this.#mount(theme);
    try {
      this.#options.storage?.setItem(STORAGE_KEY, id);
    } catch {
      // Full or blocked storage: the theme still switches, just isn't kept.
    }
  }

  setState(state: UsageState): void {
    this.#state = state;
    this.redraw();
  }

  /** Builds the view again, for times that age between updates. */
  redraw(): void {
    if (!this.#state) return;
    const prev = this.#view;
    this.#view = buildThemeView(this.#state, this.#now());
    this.#theme?.update(this.#view, prev);
    renderTextLayer(this.#options.textLayer, this.#view);
  }

  onEvent(event: UsageEvent): void {
    this.#options.announcer.announce(event);
    this.#theme?.onEvent?.(event);
  }

  #mount(theme: Theme): void {
    this.#theme?.unmount();
    this.#frameCallbacks = [];
    this.#generation++;
    const { stage, textLayer } = this.#options;
    stage.replaceChildren();
    stage.dataset.theme = theme.manifest.id;
    // A theme that writes out every number makes the text layer a repeat,
    // for sighted readers and screen readers alike.
    textLayer.hidden = theme.manifest.showsAllNumbers;
    this.#theme = theme;
    theme.mount(stage, this.#context());
    if (this.#view) theme.update(this.#view, null);
  }

  #context(): ThemeContext {
    const query = this.#options.reducedMotionQuery;
    const generation = this.#generation;
    return {
      get reducedMotion() {
        return query?.matches ?? false;
      },
      requestFrame: (callback) => {
        if (generation !== this.#generation) return;
        this.#frameCallbacks.push(callback);
        this.#schedule();
      },
      history: async (range) => {
        if (generation !== this.#generation || !this.#options.history)
          return null;
        try {
          const history = await this.#options.history(range);
          // The theme may have been switched away from meanwhile.
          return generation === this.#generation ? history : null;
        } catch {
          return null;
        }
      },
    };
  }

  #schedule(): void {
    if (this.#frameScheduled || this.#frameCallbacks.length === 0) return;
    // Hidden pages get no frames at all; visibilitychange restarts them.
    if (this.#doc.hidden) return;
    this.#frameScheduled = true;
    this.#raf((time) => this.#frame(time));
  }

  #frame(time: number): void {
    this.#frameScheduled = false;
    if (time - this.#lastFrame >= FRAME_MS - 1) {
      this.#lastFrame = time;
      const callbacks = this.#frameCallbacks;
      this.#frameCallbacks = [];
      for (const callback of callbacks) {
        // One theme bug mustn't stop every later frame.
        try {
          callback(time);
        } catch (error) {
          reportError(error);
        }
      }
    }
    this.#schedule();
  }
}
