// The token history store (docs/decisions/0014-history-store-in-node-sqlite.md):
// usage counted once per response into 15-minute buckets per model, the
// keys that make it once, and how far each transcript has been read.
// All three change in one transaction, so a crash can't count twice.

import { createHash } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";

export const BUCKET_MS = 15 * 60 * 1000;
/** Dedup keys older than this are dropped: their transcripts are gone. */
export const KEY_TTL_MS = 40 * 24 * 60 * 60 * 1000;

/** One response's usage, as parsed from a transcript line. */
export interface UsageRecord {
  key: string;
  at: number;
  model: string;
  input: number;
  output: number;
  cacheCreation: number;
  cacheRead: number;
}

export interface FileMark {
  offset: number;
  ino: number;
}

export interface Bucket {
  start: number;
  model: string;
  input: number;
  output: number;
  cacheCreation: number;
  cacheRead: number;
  responses: number;
}

/**
 * Files are remembered by a hash of their path, so the store holds no
 * project names (decision 0014's threat model).
 */
function fileKey(path: string): string {
  return createHash("sha256").update(path).digest("hex");
}

export function bucketStart(at: number): number {
  return Math.floor(at / BUCKET_MS) * BUCKET_MS;
}

/** Tokens as ccusage counts them: every kind added up. */
export function totalTokens(
  b: Omit<Bucket, "start" | "model" | "responses">,
): number {
  return b.input + b.output + b.cacheCreation + b.cacheRead;
}

export class HistoryDb {
  readonly #db: DatabaseSync;
  readonly #seen: StatementSync;
  readonly #add: StatementSync;
  readonly #mark: StatementSync;
  readonly #getMark: StatementSync;
  readonly #since: StatementSync;
  readonly #range: StatementSync;

  /** `path` is a file, or ":memory:" for tests. */
  constructor(path: string) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    }
    this.#db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS buckets (
        start INTEGER NOT NULL,
        model TEXT NOT NULL,
        input INTEGER NOT NULL DEFAULT 0,
        output INTEGER NOT NULL DEFAULT 0,
        cache_creation INTEGER NOT NULL DEFAULT 0,
        cache_read INTEGER NOT NULL DEFAULT 0,
        responses INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (start, model)
      );
      CREATE TABLE IF NOT EXISTS seen (
        key TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS files (
        path TEXT PRIMARY KEY,
        offset INTEGER NOT NULL,
        ino INTEGER NOT NULL
      );
    `);
    this.#seen = this.#db.prepare(
      "INSERT OR IGNORE INTO seen (key, at) VALUES (?, ?)",
    );
    this.#add = this.#db.prepare(`
      INSERT INTO buckets (start, model, input, output, cache_creation, cache_read, responses)
      VALUES (?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT (start, model) DO UPDATE SET
        input = input + excluded.input,
        output = output + excluded.output,
        cache_creation = cache_creation + excluded.cache_creation,
        cache_read = cache_read + excluded.cache_read,
        responses = responses + 1
    `);
    this.#mark = this.#db.prepare(
      "INSERT INTO files (path, offset, ino) VALUES (?, ?, ?) ON CONFLICT (path) DO UPDATE SET offset = excluded.offset, ino = excluded.ino",
    );
    this.#getMark = this.#db.prepare(
      "SELECT offset, ino FROM files WHERE path = ?",
    );
    this.#since = this.#db.prepare(`
      SELECT COALESCE(SUM(input + output + cache_creation + cache_read), 0) AS tokens,
             MIN(start) AS first
      FROM buckets WHERE start >= ? AND start <= ?
    `);
    this.#range = this.#db.prepare(`
      SELECT start, model, input, output, cache_creation AS cacheCreation,
             cache_read AS cacheRead, responses
      FROM buckets WHERE start >= ? AND start < ? ORDER BY start, model
    `);
  }

  /** Where reading `path` should resume, or null if it never was. */
  mark(path: string): FileMark | null {
    const row = this.#getMark.get(fileKey(path)) as
      { offset: number; ino: number } | undefined;
    return row ? { offset: row.offset, ino: row.ino } : null;
  }

  /**
   * Counts each record not seen before and moves the file's mark, in
   * one transaction. Returns how many records were new.
   */
  ingest(path: string, mark: FileMark, records: UsageRecord[]): number {
    let added = 0;
    this.#db.exec("BEGIN");
    try {
      for (const r of records) {
        if (this.#seen.run(r.key, r.at).changes === 0) continue;
        this.#add.run(
          bucketStart(r.at),
          r.model,
          r.input,
          r.output,
          r.cacheCreation,
          r.cacheRead,
        );
        added++;
      }
      this.#mark.run(fileKey(path), mark.offset, mark.ino);
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
    return added;
  }

  /**
   * Tokens in buckets from `from` up to the one holding `now`, and the
   * first bucket's start. Buckets dated later (a skewed clock, a crafted
   * line) don't count until their time comes.
   */
  tokensSince(
    from: number,
    now: number,
  ): { tokens: number; first: number | null } {
    const row = this.#since.get(from, bucketStart(now)) as {
      tokens: number;
      first: number | null;
    };
    return { tokens: row.tokens, first: row.first };
  }

  /** Buckets with `from <= start < to`, oldest first. */
  buckets(from: number, to: number): Bucket[] {
    return this.#range.all(from, to) as unknown as Bucket[];
  }

  /** Drops dedup keys older than KEY_TTL_MS. */
  prune(now: number): void {
    this.#db.prepare("DELETE FROM seen WHERE at < ?").run(now - KEY_TTL_MS);
  }

  close(): void {
    if (this.#db.isOpen) this.#db.close();
  }
}
