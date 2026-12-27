// The Dashboard as a theme: plain numbers and meters, no motion, and the
// tokens card with its chart.

import type { HistoryRange } from "@precious-tokens/core";
import type { Theme, ThemeContext } from "@precious-tokens/core/theme";
import { renderDashboard } from "../dashboard.ts";
import { tokensCard, type TokensCard } from "../tokens.ts";

/** History is fetched again at most this often while tokens change. */
export const HISTORY_EVERY_MS = 2_000;

export function dashboardTheme(now: () => number = Date.now): Theme {
  let live: HTMLElement | null = null;
  let card: TokensCard | null = null;
  let ctx: ThemeContext | null = null;
  let range: HistoryRange = "24h";
  let fetchedAt = -Infinity;
  let shownToday: number | null | undefined;
  // Only the latest request's answer is drawn, whatever order they land in.
  let request = 0;
  let later: ReturnType<typeof setTimeout> | null = null;

  function load(): void {
    if (!ctx || !card) return;
    const mine = ++request;
    fetchedAt = now();
    ctx.history(range).then(
      (history) => {
        if (mine === request) card?.setHistory(history);
      },
      () => {},
    );
  }

  return {
    manifest: {
      id: "dashboard",
      name: "Dashboard",
      description: "Plain numbers, meters and a chart of tokens over time.",
      metrics: ["context", "limits", "tokens"],
      reducedMotion: "static-only",
      preferredSize: { width: 720, height: 760 },
      showsAllNumbers: true,
    },
    mount(el, context) {
      ctx = context;
      live = document.createElement("div");
      live.className = "dashboard-live";
      card = tokensCard(range, (next) => {
        range = next;
        load();
      });
      el.append(live, card.element);
      load();
    },
    update(view) {
      if (live) renderDashboard(live, view);
      card?.setTotals(view.tokensToday, view.burnRatePerHour);
      if (view.tokensToday === shownToday) return;
      shownToday = view.tokensToday;
      // At most one fetch per interval; a change inside it is fetched
      // when the interval ends, so the chart never stays behind.
      if (later) return;
      const wait = fetchedAt + HISTORY_EVERY_MS - now();
      if (wait <= 0) {
        load();
      } else {
        later = setTimeout(() => {
          later = null;
          load();
        }, wait);
      }
    },
    unmount() {
      request++;
      if (later) clearTimeout(later);
      later = null;
      live?.parentElement?.replaceChildren();
      live = null;
      card = null;
      ctx = null;
    },
  };
}
