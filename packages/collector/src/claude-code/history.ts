// The Claude Code history adapter (docs/decisions/0014-history-store-in-node-sqlite.md):
// reads what each transcript appended into the history store, then
// gives the live store tokens today and the burn rate.

import { readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { watch, type FSWatcher } from "chokidar";
import {
  BUCKET_MS,
  bucketStart,
  type HistoryDb,
  type UsageRecord,
} from "../history/db.ts";
import { readAppended } from "../history/lines.ts";
import type { Paths } from "../paths.ts";
import type { UsageStore } from "../store.ts";
import { parseUsageLine } from "./usage.ts";

const PROVIDER = "claude-code";
/** Totals are refreshed this often, so the burn rate decays when idle. */
const REFRESH_MS = 60 * 1000;
/** Changes to one file are gathered this long before it is read. */
const SETTLE_MS = 250;

export interface HistoryAdapter {
  /** Starts watching; the first full scan carries on in the background. */
  start(): Promise<void>;
  /** Resolves when the first scan is over (for tests and the CLI). */
  scanned: Promise<void>;
  stop(): Promise<void>;
}

/** Local midnight before `now`, in the daemon's time zone. */
export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Tokens per hour over the current bucket and the three before it: 45
 * to 60 minutes of usage, divided by the time it covers.
 */
export function burnRate(db: HistoryDb, now: number): number {
  const from = bucketStart(now) - 3 * BUCKET_MS;
  const { tokens } = db.tokensSince(from, now);
  return tokens / ((now - from) / 3_600_000);
}

export function createHistoryAdapter(
  paths: Paths,
  db: HistoryDb,
  store: UsageStore,
  now: () => number = Date.now,
): HistoryAdapter {
  let watcher: FSWatcher | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  let root: string | null = null;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  // One file at a time, in order, so two reads of a file never overlap.
  let queue: Promise<void> = Promise.resolve();
  let resolveScanned: () => void = () => {};
  const scanned = new Promise<void>((resolve) => {
    resolveScanned = resolve;
  });

  function refresh(): void {
    if (stopped) return;
    const t = now();
    store.setTokens(
      PROVIDER,
      db.tokensSince(startOfDay(t), t).tokens,
      burnRate(db, t),
    );
  }

  /** The resolved path if it is a .jsonl file inside the projects folder. */
  async function confined(file: string): Promise<string | null> {
    if (!file.endsWith(".jsonl")) return null;
    try {
      // Resolved on first use: the folder may not exist when we start.
      root ??= await realpath(paths.claudeProjects);
      const real = await realpath(file);
      const inside = relative(root, real);
      return inside.startsWith("..") || isAbsolute(inside) ? null : real;
    } catch {
      return null;
    }
  }

  async function read(file: string): Promise<number> {
    const real = await confined(file);
    if (real === null || stopped) return 0;
    // Only the parsed counts are kept, about 100 bytes a response.
    const records: UsageRecord[] = [];
    const result = await readAppended(real, db.mark(real), (line) => {
      const record = parseUsageLine(line);
      if (record) records.push(record);
    });
    if (result === null || stopped) return 0;
    // Counted with the new offset in one transaction: a crash re-reads
    // what wasn't committed, and dedup makes that harmless.
    return db.ingest(real, result, records);
  }

  function enqueue(file: string): Promise<void> {
    queue = queue
      .then(async () => {
        if ((await read(file)) > 0) refresh();
      })
      .catch((error: unknown) => {
        console.error(`precious-tokens: could not read ${file}:`, error);
      });
    return queue;
  }

  function soon(file: string): void {
    const pending = timers.get(file);
    if (pending) clearTimeout(pending);
    timers.set(
      file,
      setTimeout(() => {
        timers.delete(file);
        void enqueue(file);
      }, SETTLE_MS),
    );
  }

  async function scan(): Promise<void> {
    let names: string[] = [];
    try {
      names = await readdir(paths.claudeProjects, { recursive: true });
    } catch {
      // No projects folder yet: nothing to read until Claude Code runs.
    }
    for (const name of names) {
      if (stopped) return;
      if (name.endsWith(".jsonl"))
        await enqueue(join(paths.claudeProjects, name));
    }
    refresh();
  }

  return {
    scanned,
    async start() {
      db.prune(now());
      refresh();
      watcher = watch(paths.claudeProjects, {
        ignoreInitial: true,
        followSymlinks: false,
        depth: 4,
        ignored: (path, stats) =>
          stats?.isFile() === true && !path.endsWith(".jsonl"),
      });
      watcher.on("add", soon).on("change", soon);
      watcher.on("error", (error: unknown) => {
        console.error("precious-tokens: watching transcripts failed:", error);
      });
      await new Promise<void>((resolve) => watcher?.once("ready", resolve));
      timer = setInterval(refresh, REFRESH_MS);
      timer.unref();
      void scan().finally(resolveScanned);
    },
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      for (const pending of timers.values()) clearTimeout(pending);
      timers.clear();
      await watcher?.close();
      watcher = null;
      await queue;
      resolveScanned();
    },
  };
}
