import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parsePayload } from "./payload.ts";

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          `../../../../fixtures/claude-code/statusline/${name}`,
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  );
}

const at = 1_798_356_208_000;

describe("parsePayload with real payloads", () => {
  it("reads a payload after a response", () => {
    const parsed = parsePayload(fixture("03-after-response.json"), at);
    expect(parsed).toEqual({
      session: {
        id: "91f26597-a357-4529-808d-2255565e95ac",
        label: "demo",
        model: "Opus 5.5",
        contextUsedPct: 3,
        contextTokens: 28117,
        contextWindowSize: 1_000_000,
        costUsd: 0.225008,
        updatedAt: at,
      },
      limits: [
        { kind: "5h", usedPct: 7, resetsAt: 1_798_365_000_000, stale: false },
        {
          kind: "weekly",
          usedPct: 37,
          resetsAt: 1_798_405_200_000,
          stale: false,
        },
      ],
      transcriptPath:
        "/Users/example/.claude/projects/-Users-example-projects-demo/91f26597-a357-4529-808d-2255565e95ac.jsonl",
      emptyContext: false,
    });
  });

  it("has no limits and an empty context at session start", () => {
    const parsed = parsePayload(fixture("01-session-start.json"), at);
    expect(parsed?.limits).toEqual([]);
    expect(parsed?.session.contextUsedPct).toBeNull();
    expect(parsed?.session.contextTokens).toBe(0);
    expect(parsed?.emptyContext).toBe(true);
  });

  it("sees the empty context right after /compact", () => {
    const parsed = parsePayload(fixture("04-after-compact.json"), at);
    expect(parsed?.emptyContext).toBe(true);
    expect(parsed?.limits).toHaveLength(2);
  });
});

describe("parsePayload with unexpected input", () => {
  it("needs a session id", () => {
    expect(parsePayload({}, at)).toBeNull();
    expect(parsePayload({ session_id: "" }, at)).toBeNull();
    expect(parsePayload({ session_id: 42 }, at)).toBeNull();
    expect(parsePayload(null, at)).toBeNull();
    expect(parsePayload([1], at)).toBeNull();
  });

  it("turns wrong types into null instead of failing", () => {
    const parsed = parsePayload(
      {
        session_id: "s",
        model: "not an object",
        context_window: {
          used_percentage: "12",
          total_input_tokens: Number.NaN,
          context_window_size: null,
        },
        cost: { total_cost_usd: "free" },
        rate_limits: {
          five_hour: { used_percentage: "50" },
          seven_day: "full",
        },
      },
      at,
    );
    expect(parsed?.session).toMatchObject({
      label: "Claude Code",
      model: null,
      contextUsedPct: null,
      contextTokens: null,
      contextWindowSize: null,
      costUsd: null,
    });
    expect(parsed?.limits).toEqual([]);
  });

  it("clamps percentages and keeps a window without a reset time", () => {
    const parsed = parsePayload(
      {
        session_id: "s",
        context_window: { used_percentage: 140 },
        rate_limits: {
          five_hour: { used_percentage: -5 },
          spend_limit: { used_percentage: 62.8, resets_at: 10 },
        },
      },
      at,
    );
    expect(parsed?.session.contextUsedPct).toBe(100);
    expect(parsed?.limits).toEqual([
      { kind: "5h", usedPct: 0, resetsAt: null, stale: false },
      { kind: "spend", usedPct: 62.8, resetsAt: 10_000, stale: false },
    ]);
  });

  it("prefers the session name, then the project folder, then cwd", () => {
    expect(
      parsePayload({ session_id: "s", session_name: "Refactor" }, at)?.session
        .label,
    ).toBe("Refactor");
    expect(
      parsePayload(
        {
          session_id: "s",
          workspace: { project_dir: "/a/b/app" },
          cwd: "/a/b/app/src",
        },
        at,
      )?.session.label,
    ).toBe("app");
    expect(
      parsePayload({ session_id: "s", cwd: "/x/site" }, at)?.session.label,
    ).toBe("site");
    expect(
      parsePayload({ session_id: "s", model: { id: "claude-x" } }, at)?.session
        .model,
    ).toBe("claude-x");
  });

  it("only calls a context empty when there is a context to look at", () => {
    expect(parsePayload({ session_id: "s" }, at)?.emptyContext).toBe(false);
    expect(
      parsePayload(
        {
          session_id: "s",
          context_window: {
            total_input_tokens: 0,
            current_usage: { input_tokens: 0 },
          },
        },
        at,
      )?.emptyContext,
    ).toBe(false);
  });
});
