import {
  buildThemeView,
  type ProviderState,
  type SessionState,
} from "@precious-tokens/core";
import { describe, expect, it } from "vitest";
import { renderDashboard } from "./dashboard.ts";

const now = 1_798_357_000_000;

function session(overrides: Partial<SessionState> = {}): SessionState {
  return {
    id: "s1",
    label: "demo",
    model: "Opus 5.5",
    contextUsedPct: 3,
    contextTokens: 28117,
    contextWindowSize: 1_000_000,
    costUsd: 0.225,
    updatedAt: now - 120_000,
    ...overrides,
  };
}

function provider(overrides: Partial<ProviderState> = {}): ProviderState {
  return {
    id: "claude-code",
    displayName: "Claude Code",
    capabilities: ["context", "limits", "cost"],
    limits: [
      {
        kind: "5h",
        usedPct: 7,
        resetsAt: now + 2 * 3_600_000 + 600_000,
        stale: false,
      },
      {
        kind: "weekly",
        usedPct: 96,
        resetsAt: now + 26 * 3_600_000,
        stale: false,
      },
    ],
    limitsUpdatedAt: now,
    sessions: [session()],
    tokensToday: null,
    burnRatePerHour: null,
    ...overrides,
  };
}

function render(p: ProviderState | null): HTMLElement {
  const container = document.createElement("main");
  renderDashboard(
    container,
    buildThemeView({ generatedAt: now, providers: p ? [p] : [] }, now),
  );
  return container;
}

function meters(el: HTMLElement) {
  return [...el.querySelectorAll<HTMLElement>(".meter")].map((m) => ({
    name: m.querySelector(".meter-name")?.textContent,
    figure: m.querySelector(".meter-figure")?.textContent,
    detail: m.querySelector(".meter-detail")?.textContent,
    now: m.querySelector('[role="meter"]')?.getAttribute("aria-valuenow"),
    width: m.querySelector<HTMLElement>(".meter-fill")?.style.inlineSize,
  }));
}

describe("renderDashboard", () => {
  it("shows the focus session and plan limits as text and meters", () => {
    const el = render(provider());
    expect(el.querySelector("h2")?.textContent).toBe("demo");
    expect(el.querySelector(".meta")?.textContent).toBe(
      "Opus 5.5 · $0.23 this session · updated 2m ago",
    );
    expect(meters(el)).toEqual([
      {
        name: "Context window",
        figure: "3%",
        detail: "28,117 of 1M tokens",
        now: "3",
        width: "3%",
      },
      {
        name: "5-hour limit",
        figure: "7%",
        detail: "Resets in 2h 10m",
        now: "7",
        width: "7%",
      },
      {
        name: "Weekly limit",
        figure: "96%",
        detail: "⚠ Near the limit · Resets in 1d 2h",
        now: "96",
        width: "96%",
      },
    ]);
    expect(el.querySelector(".level-critical")).not.toBeNull();
  });

  it("says what isn't known instead of showing zero", () => {
    const el = render(
      provider({
        limits: [{ kind: "5h", usedPct: null, resetsAt: now - 1, stale: true }],
        sessions: [
          session({ contextUsedPct: null, contextTokens: 0, costUsd: null }),
        ],
      }),
    );
    const [context, fiveHour] = meters(el);
    expect(context?.figure).toBe("unknown");
    expect(context?.detail).toMatch(/first response/);
    expect(fiveHour?.figure).toBe("unknown");
    expect(fiveHour?.detail).toMatch(/waiting for Claude Code's next report/);
    const bar = el.querySelector('[role="meter"]');
    expect(bar?.getAttribute("aria-valuetext")).toBe("unknown");
    expect(bar?.getAttribute("aria-valuenow")).toBe("0");
  });

  it("explains how to start when there is no session or no limits", () => {
    const el = render(provider({ sessions: [], limits: [] }));
    expect(el.textContent).toMatch(/pnpm cli install-statusline/);
    expect(el.textContent).toMatch(/Not reported yet/);
    expect(render(null).textContent).toMatch(/No Claude Code session yet/);
  });

  it("lists every session once there are several, marking the one shown", () => {
    const el = render(
      provider({
        sessions: [
          session({ id: "a", label: "api", updatedAt: now - 1_000 }),
          session({
            id: "b",
            label: "web",
            model: null,
            updatedAt: now - 3 * 3_600_000,
          }),
        ],
      }),
    );
    const rows = [...el.querySelectorAll("tbody tr")].map((r) =>
      [...r.children].map((c) => c.textContent),
    );
    expect(rows).toEqual([
      ["api", "Opus 5.5", "3%", "just now"],
      ["web", "unknown", "3%", "3h ago"],
    ]);
    expect(el.querySelector('tr[aria-current="true"] th')?.textContent).toBe(
      "api",
    );
  });

  it("treats a session name as text, never markup", () => {
    const el = render(
      provider({
        sessions: [session({ label: '<img src=x onerror="alert(1)">' })],
      }),
    );
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("h2")?.textContent).toBe(
      '<img src=x onerror="alert(1)">',
    );
  });

  it("marks an idle session", () => {
    const el = render(
      provider({ sessions: [session({ updatedAt: now - 3_600_000 })] }),
    );
    expect(el.querySelector(".idle")?.textContent).toBe(" · idle");
  });
});
