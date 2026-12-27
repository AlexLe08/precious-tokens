import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseUsageLine } from "./usage.ts";

const line = (
  over: Record<string, unknown> = {},
  message: Record<string, unknown> = {},
) =>
  JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-27T10:00:05.000Z",
    requestId: "req_1",
    message: {
      id: "msg_1",
      model: "claude-opus-5-5",
      usage: {
        input_tokens: 1,
        output_tokens: 2,
        cache_creation_input_tokens: 3,
        cache_read_input_tokens: 4,
      },
      ...message,
    },
    ...over,
  });

describe("parseUsageLine", () => {
  it("reads one response's usage, keyed by message and request", () => {
    expect(parseUsageLine(line())).toEqual({
      key: "msg_1:req_1",
      at: Date.parse("2026-12-27T10:00:05.000Z"),
      model: "claude-opus-5-5",
      input: 1,
      output: 2,
      cacheCreation: 3,
      cacheRead: 4,
    });
  });

  it("reads the recorded real transcript", () => {
    const text = readFileSync(
      new URL(
        "../../../../fixtures/claude-code/transcripts/compacted-session.jsonl",
        import.meta.url,
      ),
      "utf8",
    );
    const records = text
      .split("\n")
      .map(parseUsageLine)
      .filter((r) => r !== null);
    expect(records).toHaveLength(2);
    expect(records[1]).toMatchObject({
      model: "claude-opus-5-5",
      input: 2,
      cacheCreation: 10972,
      cacheRead: 17860,
      output: 4,
    });
  });

  it("skips what isn't a model response", () => {
    expect(
      parseUsageLine(JSON.stringify({ type: "user", message: "assistant" })),
    ).toBeNull();
    expect(parseUsageLine("not json, but says assistant")).toBeNull();
    expect(parseUsageLine('"assistant"')).toBeNull();
    expect(parseUsageLine(line({}, { usage: null }))).toBeNull();
    expect(parseUsageLine(line({ message: null }))).toBeNull();
    expect(parseUsageLine(line({}, { id: 5 }))).toBeNull();
    expect(parseUsageLine(line({ timestamp: "yesterday" }))).toBeNull();
    expect(parseUsageLine(line({}, { model: "<synthetic>" }))).toBeNull();
  });

  it("distrusts every field", () => {
    const r = parseUsageLine(
      line(
        { requestId: undefined },
        {
          model: "evil\u0000\u001b[31m" + "m".repeat(300),
          usage: {
            input_tokens: -5,
            output_tokens: "9",
            cache_creation_input_tokens: 1e15,
            cache_read_input_tokens: Infinity,
          },
        },
      ),
    );
    expect(r).toMatchObject({
      key: "msg_1:",
      input: 0,
      output: 0,
      cacheCreation: 1e9,
      cacheRead: 0,
    });
    expect(r?.model).toMatch(/^evil\[31m/);
    expect(r?.model).toHaveLength(100);
    expect(parseUsageLine(line({}, { model: 7 }))?.model).toBe("unknown");
  });
});
