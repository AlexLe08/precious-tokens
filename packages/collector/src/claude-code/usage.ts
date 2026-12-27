// Parses one transcript line into a response's usage, or null
// (docs/formats/claude-code.md, "Transcripts"). Transcripts are read as
// data from outside the project, so every field is checked
// (decision 0014's threat model).

import type { UsageRecord } from "../history/db.ts";

const MAX_COUNT = 1e9;
const MAX_MODEL = 100;

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Math.round(value), MAX_COUNT)
    : 0;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // Printable characters only, so a model name can't carry controls.
  const clean = value.replace(/[^\x20-\x7e]/g, "").slice(0, max);
  return clean === "" ? null : clean;
}

export function parseUsageLine(line: string): UsageRecord | null {
  // Most lines are user turns, tool output and the like; skip them
  // without parsing.
  if (!line.includes('"assistant"')) return null;
  let record: unknown;
  try {
    record = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof record !== "object" || record === null) return null;
  const r = record as Record<string, unknown>;
  if (r.type !== "assistant") return null;
  const message = r.message as Record<string, unknown> | null | undefined;
  if (typeof message !== "object" || message === null) return null;
  const usage = message.usage as Record<string, unknown> | null | undefined;
  if (typeof usage !== "object" || usage === null) return null;
  const id = text(message.id, 200);
  const at = typeof r.timestamp === "string" ? Date.parse(r.timestamp) : NaN;
  const model = text(message.model, MAX_MODEL) ?? "unknown";
  // Without an id the record can't be counted once; and Claude Code's
  // own "<synthetic>" messages are not model calls.
  if (id === null || !Number.isFinite(at) || model === "<synthetic>")
    return null;
  const requestId = text(r.requestId, 200) ?? "";
  return {
    key: `${id}:${requestId}`,
    at,
    model,
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheCreation: count(usage.cache_creation_input_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
  };
}
