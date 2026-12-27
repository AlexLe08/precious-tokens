// Wires the collector together: the store, the adapters that feed it and
// the server that shows it.

import { createHistoryAdapter } from "./claude-code/history.ts";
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
  const db = new HistoryDb(options.paths.history);
  const history = createHistoryAdapter(options.paths, db, store);
  async function stopAdapters(): Promise<void> {
    await history.stop();
    await live.stop();
    db.close();
    store.close();
  }
  try {
    await history.start();
    const server = await startServer({
      store,
      port: options.port,
      dev: options.dev,
      staticDir: options.staticDir,
      history: (range) => historyFor(db, "claude-code", range, Date.now()),
    });
    return {
      url: server.url,
      store,
      history: history.scanned,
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
