// The Claude Code live adapter: watches the spool the status line
// forwarder writes (docs/decisions/0011-status-line-ingestion-through-a-spool.md)
// and feeds each payload to the store.

import { constants } from "node:fs";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { watch, type FSWatcher } from "chokidar";
import type { Paths } from "../paths.ts";
import type { ProviderInfo, UsageStore } from "../store.ts";
import { parsePayload } from "./payload.ts";
import { compactedSince } from "./transcript.ts";

const CLAUDE_CODE: ProviderInfo = {
  id: "claude-code",
  displayName: "Claude Code",
  capabilities: ["context", "limits", "cost", "tokensToday", "burnRate"],
};

/** Larger spool files are ignored: real payloads are a few KB. */
const MAX_PAYLOAD_BYTES = 1024 * 1024;
/** A session not heard from for this long leaves the live view. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
/** A .tmp file this old was left by a cancelled forwarder run. */
const TMP_TTL_MS = 60 * 1000;
const CLEANUP_EVERY_MS = 10 * 60 * 1000;

export interface LiveAdapter {
  /** Resolves once the spool's existing files are loaded. */
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Removes stale temp files and sessions; runs on a timer too. */
  cleanup(): Promise<void>;
}

async function readPayload(
  file: string,
): Promise<{ raw: unknown; mtime: number } | null> {
  let handle;
  try {
    // Non-blocking, so a FIFO dropped in the spool can't hang the daemon;
    // the isFile check below then skips it.
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > MAX_PAYLOAD_BYTES) return null;
    const text = await handle.readFile("utf8");
    return {
      raw: JSON.parse(text) as unknown,
      mtime: Math.round(info.mtimeMs),
    };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

export function createLiveAdapter(
  paths: Paths,
  store: UsageStore,
  now: () => number = Date.now,
): LiveAdapter {
  const provider = CLAUDE_CODE.id;
  let watcher: FSWatcher | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let ready = false;
  /** Which session each spool file last held, for when it is deleted. */
  const sessionOfFile = new Map<string, string>();

  async function ingest(file: string): Promise<void> {
    const read = await readPayload(file);
    if (!read) return;
    const parsed = parsePayload(read.raw, read.mtime);
    if (!parsed) return;
    const { session } = parsed;
    const previous = store.session(provider, session.id);
    sessionOfFile.set(file, session.id);
    store.upsertSession(provider, session, ready);
    if (parsed.limits.length > 0) {
      store.setLimits(provider, parsed.limits, read.mtime, ready);
    }
    if (
      ready &&
      parsed.emptyContext &&
      previous &&
      (previous.contextTokens ?? 0) > 0 &&
      parsed.transcriptPath
    ) {
      // Tokens back to zero means /compact or a resume; only the
      // transcript can tell them apart.
      const compacted = await compactedSince(
        parsed.transcriptPath,
        paths.claudeProjects,
        previous.updatedAt,
      ).catch(() => false);
      if (compacted) {
        store.emit({
          type: "compacted",
          provider,
          sessionId: session.id,
          at: session.updatedAt,
        });
      }
    }
  }

  async function cleanup(): Promise<void> {
    const time = now();
    let names: string[];
    try {
      names = await readdir(paths.spool);
    } catch {
      return;
    }
    for (const name of names) {
      const file = join(paths.spool, name);
      const isTmp = name.startsWith(".") && name.endsWith(".tmp");
      if (!isTmp && !name.endsWith(".json")) continue;
      try {
        const age = time - (await stat(file)).mtimeMs;
        if (age > (isTmp ? TMP_TTL_MS : SESSION_TTL_MS)) {
          await rm(file, { force: true });
        }
      } catch {
        continue;
      }
    }
    for (const session of store.sessionsBefore(
      provider,
      time - SESSION_TTL_MS,
    )) {
      store.removeSession(provider, session.id);
    }
  }

  return {
    async start() {
      store.registerProvider(CLAUDE_CODE);
      await mkdir(paths.spool, { recursive: true, mode: 0o700 });
      const w = watch(paths.spool, {
        depth: 0,
        // Dotfiles are the forwarder's temp files.
        ignored: (path, stats) =>
          basename(path).startsWith(".") ||
          (stats?.isFile() === true && !path.endsWith(".json")),
      });
      watcher = w;
      // Events are handled one at a time, in order, so a session's
      // reports can't overtake each other.
      let queue = Promise.resolve();
      const enqueue = (file: string) => {
        queue = queue.then(() => ingest(file)).catch(() => undefined);
      };
      w.on("add", enqueue);
      w.on("change", enqueue);
      // Through the queue too, so a read already under way can't bring a
      // deleted session back.
      w.on("unlink", (file) => {
        queue = queue.then(() => {
          const id = sessionOfFile.get(file);
          sessionOfFile.delete(file);
          if (id) store.removeSession(provider, id);
        });
      });
      try {
        await new Promise<void>((resolve, reject) => {
          w.once("ready", resolve);
          w.once("error", reject);
        });
      } catch (error) {
        await w.close();
        watcher = null;
        throw error;
      }
      // Later errors (a permission change, too many watches) are reported
      // but don't stop the daemon; an unheard "error" event would crash it.
      w.on("error", (error) => {
        console.error(`Watching ${paths.spool}: ${String(error)}`);
      });
      await queue;
      ready = true;
      await cleanup();
      timer = setInterval(() => void cleanup(), CLEANUP_EVERY_MS);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      await watcher?.close();
      watcher = null;
    },
    cleanup,
  };
}
