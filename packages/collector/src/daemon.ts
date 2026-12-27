// Wires the collector together: the store, the adapters that feed it and
// the server that shows it.

import { createLiveAdapter } from "./claude-code/live.ts";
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
  stop(): Promise<void>;
}

export async function startDaemon(options: DaemonOptions): Promise<Daemon> {
  const store = new UsageStore();
  const live = createLiveAdapter(options.paths, store);
  await live.start();
  try {
    const server = await startServer({
      store,
      port: options.port,
      dev: options.dev,
      staticDir: options.staticDir,
    });
    return {
      url: server.url,
      store,
      async stop() {
        await server.close();
        await live.stop();
        store.close();
      },
    };
  } catch (error) {
    await live.stop();
    store.close();
    throw error;
  }
}
