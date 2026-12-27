// The Dashboard as a theme: plain numbers and meters, no motion.

import type { Theme } from "@precious-tokens/core/theme";
import { renderDashboard } from "../dashboard.ts";

export function dashboardTheme(): Theme {
  let container: HTMLElement | null = null;
  return {
    manifest: {
      id: "dashboard",
      name: "Dashboard",
      description: "Plain numbers and meters.",
      metrics: ["context", "limits"],
      reducedMotion: "static-only",
      preferredSize: { width: 720, height: 560 },
      showsAllNumbers: true,
    },
    mount(el) {
      container = el;
    },
    update(view) {
      if (container) renderDashboard(container, view);
    },
    unmount() {
      container?.replaceChildren();
      container = null;
    },
  };
}
