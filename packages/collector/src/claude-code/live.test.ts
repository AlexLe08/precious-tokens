import type { UsageEvent } from "@precious-tokens/core";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { resolvePaths, type Paths } from "../paths.ts";
import { UsageStore } from "../store.ts";
import { createLiveAdapter, SESSION_TTL_MS, type LiveAdapter } from "./live.ts";
import { compactedSince } from "./transcript.ts";

const fixtures = fileURLToPath(
  new URL("../../../../fixtures/claude-code/", import.meta.url),
);
const boundary = Date.parse("2026-12-27T07:23:37.990Z");

/** When the status line fixtures were recorded, in seconds. */
const RECORDED_AT = 1_798_357_000;
const DAY = 86_400;

/**
 * A recorded payload, its limits moved forward by whole days to be
 * ahead of the clock. Their resets_at times are absolute: once one
 * passes, the store's reset check announces it, at a moment that races
 * these tests.
 */
function payload(name: string): Record<string, unknown> {
  const data = JSON.parse(
    readFileSync(join(fixtures, "statusline", name), "utf8"),
  ) as Record<string, unknown>;
  const limits = data.rate_limits as
    Record<string, { resets_at?: number }> | undefined;
  const elapsed = Math.floor(Date.now() / 1000) - RECORDED_AT;
  const shift = Math.max(0, Math.ceil(elapsed / DAY)) * DAY;
  for (const window of Object.values(limits ?? {})) {
    if (typeof window.resets_at === "number") window.resets_at += shift;
  }
  return data;
}

/** Writes a spool file the way the forwarder does: temp file, then rename. */
function spoolWrite(
  paths: Paths,
  id: string,
  data: unknown,
  mtime?: number,
): void {
  mkdirSync(paths.spool, { recursive: true });
  const tmp = join(paths.spool, `.${id}.tmp`);
  writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data));
  if (mtime !== undefined) utimesSync(tmp, mtime / 1000, mtime / 1000);
  renameSync(tmp, join(paths.spool, `${id}.json`));
}

let adapter: LiveAdapter | null = null;
afterEach(async () => {
  await adapter?.stop();
  adapter = null;
});

function setup(now: () => number = Date.now) {
  const home = mkdtempSync(join(tmpdir(), "pt-live-"));
  const paths = resolvePaths({}, home);
  const store = new UsageStore(now);
  const events: UsageEvent[] = [];
  store.onEvent((e) => events.push(e));
  adapter = createLiveAdapter(paths, store, now);
  return { paths, store, events, adapter };
}

const id = "91f26597-a357-4529-808d-2255565e95ac";

describe("the Claude Code live adapter", () => {
  it("loads the spool's existing files quietly, then reports changes", async () => {
    const { paths, store, events, adapter } = setup();
    spoolWrite(paths, id, payload("03-after-response.json"));
    await adapter.start();

    expect(store.session("claude-code", id)?.contextUsedPct).toBe(3);
    expect(store.snapshot().providers[0]?.limits).toHaveLength(2);
    expect(events).toEqual([]);

    spoolWrite(paths, "other", {
      ...payload("03-after-response.json"),
      session_id: "other",
    });
    await expect
      .poll(() => store.session("claude-code", "other"))
      .toBeDefined();
    expect(events.map((e) => e.type)).toContain("sessionStarted");
  });

  it("confirms a compaction from the transcript before announcing it", async () => {
    const { paths, store, events, adapter } = setup();
    const dir = join(paths.claudeProjects, "-Users-example-projects-demo");
    mkdirSync(dir, { recursive: true });
    const transcript = join(dir, `${id}.jsonl`);
    copyFileSync(
      join(fixtures, "transcripts", "compacted-session.jsonl"),
      transcript,
    );

    spoolWrite(
      paths,
      id,
      { ...payload("03-after-response.json"), transcript_path: transcript },
      boundary - 60_000,
    );
    await adapter.start();
    spoolWrite(
      paths,
      id,
      { ...payload("04-after-compact.json"), transcript_path: transcript },
      boundary + 5_000,
    );
    await expect.poll(() => events.map((e) => e.type)).toContain("compacted");
    expect(events.find((e) => e.type === "compacted")).toMatchObject({
      sessionId: id,
    });
    expect(store.session("claude-code", id)?.contextTokens).toBe(0);
  });

  it("doesn't call a resume a compaction", async () => {
    const { paths, store, events, adapter } = setup();
    const dir = join(paths.claudeProjects, "-Users-example-projects-demo");
    mkdirSync(dir, { recursive: true });
    const transcript = join(dir, `${id}.jsonl`);
    copyFileSync(
      join(fixtures, "transcripts", "compacted-session.jsonl"),
      transcript,
    );

    // Both reports come after the transcript's only compaction.
    spoolWrite(
      paths,
      id,
      {
        ...payload("05-after-compact-response.json"),
        transcript_path: transcript,
      },
      boundary + 60_000,
    );
    await adapter.start();
    spoolWrite(
      paths,
      id,
      { ...payload("01-session-start.json"), transcript_path: transcript },
      boundary + 120_000,
    );
    await expect
      .poll(() => store.session("claude-code", id)?.contextTokens)
      .toBe(0);
    expect(events.map((e) => e.type)).not.toContain("compacted");
  });

  it("ignores temp files, oversized files and files that aren't JSON", async () => {
    const { paths, store, adapter } = setup();
    mkdirSync(paths.spool, { recursive: true });
    writeFileSync(
      join(paths.spool, ".half.tmp"),
      JSON.stringify({ session_id: "half" }),
    );
    writeFileSync(join(paths.spool, "broken.json"), "{ nope");
    writeFileSync(
      join(paths.spool, "huge.json"),
      JSON.stringify({ session_id: "huge", pad: "x".repeat(1024 * 1024) }),
    );
    writeFileSync(
      join(paths.spool, "noid.json"),
      JSON.stringify({ model: {} }),
    );
    await adapter.start();
    expect(store.snapshot().providers[0]?.sessions).toEqual([]);
  });

  it("isn't held up by a FIFO in the spool or posing as a transcript", async () => {
    const { paths, store, adapter } = setup();
    mkdirSync(paths.spool, { recursive: true });
    execFileSync("mkfifo", [join(paths.spool, "trap.json")]);
    spoolWrite(paths, id, payload("03-after-response.json"));
    await adapter.start();
    expect(store.session("claude-code", id)).toBeDefined();

    const dir = join(paths.claudeProjects, "p");
    mkdirSync(dir, { recursive: true });
    const fifo = join(dir, "t.jsonl");
    execFileSync("mkfifo", [fifo]);
    expect(await compactedSince(fifo, paths.claudeProjects, 0)).toBe(false);
  });

  it("drops a session whose spool file is deleted", async () => {
    const { paths, store, adapter } = setup();
    spoolWrite(paths, id, payload("03-after-response.json"));
    await adapter.start();
    expect(store.session("claude-code", id)).toBeDefined();
    const { rmSync } = await import("node:fs");
    rmSync(join(paths.spool, `${id}.json`));
    await expect.poll(() => store.session("claude-code", id)).toBeUndefined();
  });

  it("cleans up abandoned temp files and sessions idle for a day", async () => {
    const now = Date.now();
    const { paths, store, adapter } = setup(() => now);
    spoolWrite(
      paths,
      "old",
      { session_id: "old" },
      now - SESSION_TTL_MS - 1_000,
    );
    spoolWrite(paths, "fresh", { session_id: "fresh" }, now - 1_000);
    const tmp = join(paths.spool, ".gone.1.tmp");
    writeFileSync(tmp, "{}");
    utimesSync(tmp, (now - 120_000) / 1000, (now - 120_000) / 1000);
    const newTmp = join(paths.spool, ".busy.2.tmp");
    writeFileSync(newTmp, "{}");

    await adapter.start();

    expect(existsSync(tmp)).toBe(false);
    expect(existsSync(newTmp)).toBe(true);
    expect(existsSync(join(paths.spool, "old.json"))).toBe(false);
    expect(store.session("claude-code", "old")).toBeUndefined();
    expect(store.session("claude-code", "fresh")).toBeDefined();
  });
});
