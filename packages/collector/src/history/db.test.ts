import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUCKET_MS,
  HistoryDb,
  KEY_TTL_MS,
  bucketStart,
  totalTokens,
  type UsageRecord,
} from "./db.ts";

/** A "now" past every test bucket. */
const FAR = Date.parse("2100-01-01T00:00:00Z");

const t0 = Date.parse("2026-12-27T10:00:00Z");

function record(key: string, at: number, model = "m", n = 1): UsageRecord {
  return {
    key,
    at,
    model,
    input: n,
    output: 2 * n,
    cacheCreation: 3 * n,
    cacheRead: 4 * n,
  };
}

let db: HistoryDb;
afterEach(() => db.close());

describe("HistoryDb", () => {
  it("counts each response once, into 15-minute buckets per model", () => {
    db = new HistoryDb(":memory:");
    const mark = { offset: 10, ino: 1 };
    expect(
      db.ingest("a", mark, [
        record("k1", t0 + 1),
        record("k1", t0 + 1),
        record("k2", t0 + 60_000),
      ]),
    ).toBe(2);
    // Seen in another file (a resumed session copies earlier lines).
    expect(
      db.ingest("b", mark, [
        record("k2", t0 + 60_000),
        record("k3", t0 + BUCKET_MS, "other"),
      ]),
    ).toBe(1);
    expect(db.buckets(t0, t0 + 2 * BUCKET_MS)).toEqual([
      {
        start: t0,
        model: "m",
        input: 2,
        output: 4,
        cacheCreation: 6,
        cacheRead: 8,
        responses: 2,
      },
      {
        start: t0 + BUCKET_MS,
        model: "other",
        input: 1,
        output: 2,
        cacheCreation: 3,
        cacheRead: 4,
        responses: 1,
      },
    ]);
    expect(db.tokensSince(t0, FAR)).toEqual({ tokens: 30, first: t0 });
    expect(db.tokensSince(t0 + BUCKET_MS, FAR)).toEqual({
      tokens: 10,
      first: t0 + BUCKET_MS,
    });
    expect(db.tokensSince(t0 + 2 * BUCKET_MS, FAR)).toEqual({
      tokens: 0,
      first: null,
    });
  });

  it("leaves future buckets out of totals until their time", () => {
    db = new HistoryDb(":memory:");
    db.ingest("a", { offset: 1, ino: 1 }, [
      record("now", t0),
      record("later", t0 + 10 * BUCKET_MS),
    ]);
    expect(db.tokensSince(0, t0).tokens).toBe(10);
    expect(db.tokensSince(0, t0 + 10 * BUCKET_MS).tokens).toBe(20);
  });

  it("keeps no file paths, only their hashes", () => {
    const dir = mkdtempSync(join(tmpdir(), "pt-db-"));
    try {
      const path = join(dir, "history.sqlite");
      db = new HistoryDb(path);
      db.ingest("/Users/me/secret-project/s.jsonl", { offset: 1, ino: 1 }, []);
      db.close();
      expect(readFileSync(path).includes("secret-project")).toBe(false);
      db = new HistoryDb(path);
      expect(db.mark("/Users/me/secret-project/s.jsonl")).toEqual({
        offset: 1,
        ino: 1,
      });
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("remembers how far each file was read", () => {
    db = new HistoryDb(":memory:");
    expect(db.mark("a")).toBeNull();
    db.ingest("a", { offset: 10, ino: 7 }, []);
    db.ingest("a", { offset: 25, ino: 7 }, []);
    expect(db.mark("a")).toEqual({ offset: 25, ino: 7 });
  });

  it("drops old dedup keys, and keeps the counts", () => {
    db = new HistoryDb(":memory:");
    db.ingest("a", { offset: 1, ino: 1 }, [record("old", t0)]);
    db.prune(t0 + KEY_TTL_MS + 1);
    // The key is gone, so the same record would count again: only after
    // its transcript has been deleted, which is why the TTL is long.
    expect(db.ingest("a", { offset: 1, ino: 1 }, [record("old", t0)])).toBe(1);
    db.prune(t0);
    expect(db.ingest("a", { offset: 1, ino: 1 }, [record("old", t0)])).toBe(0);
  });

  it("rolls back a failed batch, offset included", () => {
    db = new HistoryDb(":memory:");
    const bad = { ...record("k", t0), input: Number.NaN };
    expect(() =>
      db.ingest("a", { offset: 9, ino: 1 }, [record("ok", t0), bad]),
    ).toThrow();
    expect(db.mark("a")).toBeNull();
    expect(db.tokensSince(0, FAR).tokens).toBe(0);
  });

  it("keeps its file private and its data across restarts", () => {
    const dir = mkdtempSync(join(tmpdir(), "pt-db-"));
    try {
      const path = join(dir, "home", "history.sqlite");
      db = new HistoryDb(path);
      db.ingest("a", { offset: 1, ino: 1 }, [record("k", t0)]);
      db.close();
      expect(statSync(path).mode & 0o777).toBe(0o600);
      expect(statSync(join(dir, "home")).mode & 0o777).toBe(0o700);
      db = new HistoryDb(path);
      expect(db.tokensSince(0, FAR).tokens).toBe(10);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("buckets and totals", () => {
    db = new HistoryDb(":memory:");
    expect(bucketStart(t0 + BUCKET_MS - 1)).toBe(t0);
    expect(
      totalTokens({ input: 1, output: 2, cacheCreation: 3, cacheRead: 4 }),
    ).toBe(10);
  });
});
