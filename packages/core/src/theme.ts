// The contract between the renderer's theme engine and a theme
// (docs/ARCHITECTURE.md, "Renderer and themes"). A theme is written
// against this file and the view alone. Its own entry point
// (@precious-tokens/core/theme), because it needs DOM types: core's
// tsconfig leaves it out, so the rest of core keeps no browser globals,
// and the renderer, which has the DOM types, checks it.

import type { History, HistoryRange } from "./history.ts";
import type { UsageEvent } from "./model.ts";
import type { ThemeView } from "./view.ts";

export interface ThemeManifest {
  id: string;
  name: string;
  /** One sentence for the theme picker. */
  description: string;
  metrics: Array<"context" | "limits" | "tokens">;
  /** "static-only": the theme has no motion to reduce. */
  reducedMotion: "supported" | "static-only";
  preferredSize: { width: number; height: number };
  /**
   * True when the theme itself shows every number as text, so the
   * engine's shared text layer would only repeat it.
   */
  showsAllNumbers: boolean;
}

export interface ThemeContext {
  /** Live: reads prefers-reduced-motion each time. */
  readonly reducedMotion: boolean;
  /**
   * Runs the callback on the engine's next frame (one loop for the page,
   * capped at 30 fps, paused while the page is hidden). Like
   * requestAnimationFrame, call it again from the callback to animate.
   */
  requestFrame(callback: (time: number) => void): void;
  /**
   * Token history over a range, for charts; null when it can't be had
   * (no collector, or an old one). Fetch it when the view's tokensToday
   * changes, not on every update.
   */
  history(range: HistoryRange): Promise<History | null>;
}

export interface Theme {
  manifest: ThemeManifest;
  mount(container: HTMLElement, ctx: ThemeContext): void;
  update(view: ThemeView, prev: ThemeView | null): void;
  /** For drawing a moment (a reset, a compaction); never for speech. */
  onEvent?(event: UsageEvent): void;
  unmount(): void;
}
