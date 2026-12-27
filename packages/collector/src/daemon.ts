// Wires the collector together: the store, the adapters that feed it and
// the server that shows it.

import {
  createHistoryAdapter,
  type HistoryAdapter,
} from "./claude-code/history.ts";
import { createLiveAdapter } from "./claude-code/live.ts";
import { HistoryDb } from "./history/db.ts";
import { historyFor } from "./history/query.ts";
import type { Paths } from "./paths.ts";
import { startServer } from "./server.ts";
import { UsageStore } from "./store.ts";

export interface DaemonOptions {
  paths: Paths;
  port?: number;
  dev?: boolean;
  staticDir?: string | null;
}

export interface Daemon {
  url: string;
  store: UsageStore;
  /** Resolves when the first scan of the transcripts is over. */
  history: Promise<void>;
  stop(): Promise<void>;
}

export async function startDaemon(options: DaemonOptions): Promise<Daemon> {
  const store = new UsageStore();
  const live = createLiveAdapter(options.paths, store);
  await live.start();
  let db: HistoryDb | null = null;
  let history: HistoryAdapter | null = null;
  try {
    db = new HistoryDb(options.paths.history);
    history = createHistoryAdapter(options.paths, db, store);
  } catch (error) {
    // A damaged or locked store costs the history, not the live view.
    console.error(
      "precious-tokens: history is off, the store can't be opened:",
      error,
    );
  }
  async function stopAdapters(): Promise<void> {
    await history?.stop();
    await live.stop();
    db?.close();
    store.close();
  }
  try {
    await history?.start();
    const historyDb = db;
    const server = await startServer({
      store,
      port: options.port,
      dev: options.dev,
      staticDir: options.staticDir,
      // No store, no route: /api/history is then 404 and charts say so.
      history: historyDb
        ? (range) => historyFor(historyDb, "claude-code", range, Date.now())
        : undefined,
    });
    return {
      url: server.url,
      store,
      history: history?.scanned ?? Promise.resolve(),
      async stop() {
        await server.close();
        await stopAdapters();
      },
    };
  } catch (error) {
    await stopAdapters();
    throw error;
  }
}
