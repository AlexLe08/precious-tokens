import type { History } from "@precious-tokens/core";
import { describe, expect, it, vi } from "vitest";
import { chart, models, share, summary, table, tokensCard } from "./tokens.ts";

const start = new Date(2026, 11, 27, 0).getTime();

function history(values: number[], range: History["range"] = "24h"): History {
  return {
    provider: "claude-code",
    range,
    step: range === "24h" ? "hour" : "day",
    points: values.map((tokens, i) => ({
      start: start + i * 3_600_000,
      tokens,
      input: tokens,
      output: 0,
      cacheCreation: 0,
      cacheRead: 0,
    })),
    models: [
      { model: "claude-opus-5-5", tokens: 9_990 },
      { model: "claude-haiku-5-5", tokens: 10 },
    ],
  };
}

describe("chart", () => {
  it("draws one bar per non-empty point, each with a hover title", () => {
    const svg = chart(history([0, 500, 2_000_000]));
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.querySelectorAll(".bar")).toHaveLength(3);
    expect(svg.querySelectorAll(".fill")).toHaveLength(2);
    expect(
      [...svg.querySelectorAll("title")].map((t) => t.textContent),
    ).toEqual([
      expect.stringMatching(/: 0 tokens$/),
      expect.stringMatching(/: 500 tokens$/),
      expect.stringMatching(/: 2,000,000 tokens$/),
    ]);
    expect(svg.querySelector(".axis-label")?.textContent).toBe("2M");
  });

  it("says when there is nothing to show", () => {
    const svg = chart(history([0, 0]));
    expect(svg.querySelectorAll(".fill")).toHaveLength(0);
    expect(svg.querySelector(".axis-label")?.textContent).toBe("No tokens yet");
  });

  it("names itself with a summary of the numbers", () => {
    expect(summary(history([10, 3000, 20]))).toMatch(
      /^Tokens per hour over the last 24 hours: 3K in all; the busiest hour was .+, with 3K\.$/,
    );
    expect(summary(history([0], "7d"))).toBe(
      "Tokens per day over the last 7 days: 0 in all.",
    );
  });
});

describe("table and models", () => {
  it("writes every point out as a row", () => {
    const t = table(history([1, 2, 3]));
    expect(t.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(t.querySelector("thead th")?.textContent).toBe("Hour");
    expect(
      table(history([1], "30d")).querySelector("thead th")?.textContent,
    ).toBe("Day");
  });

  it("lists each model's share, never rounding a real share to 0%", () => {
    const list = models(history([1]));
    expect(list?.textContent).toContain("claude-opus-5-5");
    expect(
      [...(list?.querySelectorAll(".model-figure") ?? [])].map(
        (f) => f.textContent,
      ),
    ).toEqual(["10K (100%)", "10 (<1%)"]);
    expect(models({ ...history([0]), models: [] })).toBeNull();
    expect(share(0, 0)).toBe("0%");
    expect(share(50, 100)).toBe("50%");
  });
});

describe("tokensCard", () => {
  it("shows totals, unknowns, and keeps an open table open", () => {
    const onRange = vi.fn();
    const card = tokensCard("24h", onRange);
    // Radios only respond to clicks inside the document.
    document.body.append(card.element);
    card.setTotals(1_234_567, 98_000);
    expect(card.element.querySelector(".stats")?.textContent).toBe(
      "Today1.2M tokensBurn rate98K an hour",
    );
    card.setTotals(null, null);
    expect(card.element.querySelector(".stats")?.textContent).toBe(
      "TodayunknownBurn rateunknown",
    );
    expect(card.element.querySelector(".tokens-body")?.textContent).toBe(
      "Loading history…",
    );
    card.setHistory(history([1, 2]));
    const details = card.element.querySelector("details");
    if (details) details.open = true;
    card.setHistory(history([3, 4]));
    expect(card.element.querySelector("details")?.open).toBe(true);
    card.setHistory(null);
    expect(card.element.querySelector(".tokens-body")?.textContent).toBe(
      "History isn't available.",
    );
    const week =
      card.element.querySelector<HTMLInputElement>('input[value="7d"]');
    week?.click();
    expect(onRange).toHaveBeenCalledWith("7d");
    card.element.remove();
  });
});
