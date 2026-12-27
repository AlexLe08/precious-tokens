// Turns one Claude Code status line payload into the normalized model
// (docs/formats/claude-code.md). The payload comes from a file any
// process of the user could write, so every field is checked for type
// and anything unexpected becomes null rather than an error.

import { basename } from "node:path";
import type {
  LimitKind,
  LimitWindow,
  SessionState,
} from "@precious-tokens/core";

export interface ParsedPayload {
  session: SessionState;
  /** The windows this payload reported; empty when it had none. */
  limits: LimitWindow[];
  transcriptPath: string | null;
  /**
   * True when the payload looks like the first one after /compact: no
   * tokens and no last-call usage. A new or resumed session looks the
   * same, so the caller confirms with the transcript.
   */
  emptyContext: boolean;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function percent(value: unknown): number | null {
  const n = number(value);
  return n === null ? null : Math.min(100, Math.max(0, n));
}

const windows: Array<[string, LimitKind]> = [
  ["five_hour", "5h"],
  ["seven_day", "weekly"],
  ["spend_limit", "spend"],
];

/**
 * Parses a payload received (written to the spool) at `receivedAt`, in
 * epoch milliseconds. Returns null when it has no usable session id.
 */
export function parsePayload(
  raw: unknown,
  receivedAt: number,
): ParsedPayload | null {
  const payload = object(raw);
  const id = text(payload?.session_id);
  if (payload === null || id === null) return null;

  const model = object(payload.model);
  const workspace = object(payload.workspace);
  const context = object(payload.context_window);
  const cost = object(payload.cost);
  const projectDir = text(workspace?.project_dir) ?? text(payload.cwd);

  const tokens = number(context?.total_input_tokens);
  const session: SessionState = {
    id,
    label:
      text(payload.session_name) ??
      (projectDir ? basename(projectDir) : null) ??
      "Claude Code",
    model: text(model?.display_name) ?? text(model?.id),
    contextUsedPct: percent(context?.used_percentage),
    contextTokens: tokens,
    contextWindowSize: number(context?.context_window_size),
    costUsd: number(cost?.total_cost_usd),
    updatedAt: receivedAt,
  };

  const limits: LimitWindow[] = [];
  const rateLimits = object(payload.rate_limits);
  for (const [key, kind] of windows) {
    const window = object(rateLimits?.[key]);
    const usedPct = percent(window?.used_percentage);
    if (usedPct === null) continue;
    const resetsAt = number(window?.resets_at);
    limits.push({
      kind,
      usedPct,
      // Claude Code reports epoch seconds.
      resetsAt: resetsAt === null ? null : resetsAt * 1000,
      stale: false,
    });
  }

  return {
    session,
    limits,
    transcriptPath: text(payload.transcript_path),
    emptyContext:
      context !== null && (tokens ?? 0) === 0 && context.current_usage == null,
  };
}
