import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HistoryDb } from "../history/db.ts";
import { resolvePaths, type Paths } from "../paths.ts";
import { UsageStore } from "../store.ts";
import {
  burnRate,
  createHistoryAdapter,
  startOfDay,
  type HistoryAdapter,
} from "./history.ts";

/** A "now" past every test bucket. */
const FAR = Date.parse("2100-01-01T00:00:00Z");

const fixture = new URL(
  "../../../../fixtures/claude-code/history",
  import.meta.url,
).pathname;
const now = Date.parse("2026-12-27T10:30:00Z");

let dir: string;
let paths: Paths;
let db: HistoryDb;
let store: UsageStore;
let adapter: HistoryAdapter | null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pt-history-"));
  paths = resolvePaths({
    CLAUDE_CONFIG_DIR: join(dir, "claude"),
    PRECIOUS_TOKENS_HOME: join(dir, "home"),
  });
  db = new HistoryDb(":memory:");
  store = new UsageStore(() => now);
  store.registerProvider({
    id: "claude-code",
    displayName: "Claude Code",
    capabilities: [],
  });
  adapter = null;
});
afterEach(async () => {
  await adapter?.stop();
  db.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function provider() {
  return store.snapshot().providers[0];
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++)
    await new Promise((r) => setTimeout(r, 50));
  expect(check()).toBe(true);
}

describe("history adapter", () => {
  it("counts every transcript once, subagents included", async () => {
    cpSync(fixture, paths.claudeProjects, { recursive: true });
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    // msg_1 (three lines, one response) 6110, msg_2 6055, the subagent's
    // haiku response 333; the "<synthetic>" one is not a model call.
    expect(db.tokensSince(0, FAR).tokens).toBe(12_498);
    expect(provider()?.tokensToday).toBe(12_498);
    expect(db.buckets(0, now + 1).map((b) => [b.model, b.responses])).toEqual([
      ["claude-opus-5-5", 1],
      ["claude-haiku-5-5", 1],
      ["claude-opus-5-5", 1],
    ]);
  });

  it("reads only what was appended, after a restart too", async () => {
    cpSync(fixture, paths.claudeProjects, { recursive: true });
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    await adapter.stop();
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    expect(db.tokensSince(0, FAR).tokens).toBe(12_498);
    appendFileSync(
      join(paths.claudeProjects, "-proj", "s1.jsonl"),
      JSON.stringify({
        type: "assistant",
        timestamp: "2026-12-27T10:29:00.000Z",
        requestId: "req_9",
        message: {
          id: "msg_9",
          model: "claude-opus-5-5",
          usage: { input_tokens: 0, output_tokens: 2 },
        },
      }) + "\n",
    );
    await until(() => provider()?.tokensToday === 12_500);
  });

  it("picks up a project folder made after it started", async () => {
    mkdirSync(paths.claudeProjects, { recursive: true });
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    expect(provider()?.tokensToday).toBe(0);
    mkdirSync(join(paths.claudeProjects, "-new"));
    cpSync(
      join(fixture, "-proj", "s1.jsonl"),
      join(paths.claudeProjects, "-new", "s.jsonl"),
    );
    await until(() => provider()?.tokensToday === 12_165);
  });

  it("starts with no projects folder at all", async () => {
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    expect(provider()?.tokensToday).toBe(0);
  });

  it("won't follow a link out of the projects folder", async () => {
    const outside = join(dir, "outside");
    cpSync(fixture, outside, { recursive: true });
    mkdirSync(paths.claudeProjects, { recursive: true });
    symlinkSync(
      join(outside, "-proj", "s1.jsonl"),
      join(paths.claudeProjects, "link.jsonl"),
    );
    writeFileSync(join(paths.claudeProjects, "notes.txt"), "assistant");
    adapter = createHistoryAdapter(paths, db, store, () => now);
    await adapter.start();
    await adapter.scanned;
    expect(db.tokensSince(0, FAR).tokens).toBe(0);
  });
});

describe("totals", () => {
  it("counts today from local midnight", () => {
    const midnight = startOfDay(now);
    expect(new Date(midnight).getHours()).toBe(0);
    expect(midnight).toBeLessThanOrEqual(now);
    expect(now - midnight).toBeLessThan(24 * 3_600_000);
  });

  it("gives a burn rate over the last 45 to 60 minutes", () => {
    const at = Date.parse("2026-12-27T10:00:00Z");
    db.ingest("f", { offset: 0, ino: 0 }, [
      {
        key: "a",
        at: at - 50 * 60_000,
        model: "m",
        input: 0,
        output: 1000,
        cacheCreation: 0,
        cacheRead: 0,
      },
      {
        key: "b",
        at: at - 10 * 60_000,
        model: "m",
        input: 0,
        output: 3000,
        cacheCreation: 0,
        cacheRead: 0,
      },
    ]);
    // At 10:00 the window starts at 9:15: only the 9:50 response counts, over 45 minutes.
    expect(burnRate(db, at)).toBe(4000);
    // Over an hour later, nothing is left in the window.
    expect(burnRate(db, at + 61 * 60_000)).toBe(0);
  });
});
