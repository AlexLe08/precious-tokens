// The read-only localhost server (docs/decisions/0012-localhost-server-security.md):
// the renderer's built files and the API, from one origin, to the
// browser tab only. Data never enters through here.

import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import type { UsageStore } from "./store.ts";
import {
  isHistoryRange,
  type History,
  type HistoryRange,
} from "@precious-tokens/core";

export const DEFAULT_PORT = 41437;
/** The Vite dev server, allowed only with --dev. */
const DEV_PORT = 5173;
const MAX_SSE_CLIENTS = 16;
const HEARTBEAT_MS = 25_000;
/** Changes arriving together go out as one state message. */
const BROADCAST_DELAY_MS = 50;

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

function header(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Whether a request may be served: the Host must be this server (which
 * defeats DNS rebinding), and a request a browser marks as coming from
 * another site, or with an Origin that isn't ours, is refused.
 */
export function allowRequest(
  headers: IncomingHttpHeaders,
  port: number,
  dev = false,
): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (dev) hosts.push(`127.0.0.1:${DEV_PORT}`, `localhost:${DEV_PORT}`);
  const host = header(headers, "host");
  if (host === undefined || !hosts.includes(host)) return false;

  const site = header(headers, "sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;

  const origin = header(headers, "origin");
  if (origin !== undefined && origin !== `http://${host}`) return false;
  return true;
}

interface StaticFile {
  path: string;
  type: string;
}

/**
 * The files a directory holds, keyed by URL path. URLs are looked up
 * here and never joined to a filesystem path, so `..` or encoded tricks
 * can't reach anything else.
 */
export async function staticTable(
  dir: string | null,
): Promise<Map<string, StaticFile>> {
  const table = new Map<string, StaticFile>();
  if (dir === null) return table;
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch {
    return table;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const type = TYPES[extname(entry.name)];
    if (!type) continue;
    const url = `/${relative(dir, path).split(sep).join("/")}`;
    table.set(url, { path, type });
    if (url === "/index.html") table.set("/", { path, type });
  }
  return table;
}

export interface ServerOptions {
  store: UsageStore;
  port?: number;
  dev?: boolean;
  /** The renderer's build output, or null when there is none. */
  staticDir?: string | null;
  /** Token history for a range; without it /api/history is 404. */
  history?: (range: HistoryRange) => History;
}

export interface RunningServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

function send(
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Buffer,
  head = false,
): void {
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type });
  res.end(head ? undefined : body);
}

const NOT_BUILT = `<!doctype html><html lang="en"><title>precious-tokens</title><p>The dashboard isn't built yet. Run <code>pnpm build</code>, then reload. The data is at <a href="/api/state">/api/state</a>.</p></html>`;

export async function startServer(
  options: ServerOptions,
): Promise<RunningServer> {
  const { store, dev = false } = options;
  const files = await staticTable(options.staticDir ?? null);
  const clients = new Set<ServerResponse>();
  let port = options.port ?? DEFAULT_PORT;

  let pending: ReturnType<typeof setTimeout> | null = null;
  const broadcastState = () => {
    if (pending || clients.size === 0) return;
    pending = setTimeout(() => {
      pending = null;
      const message = `event: state\ndata: ${JSON.stringify(store.snapshot())}\n\n`;
      for (const client of clients) client.write(message);
    }, BROADCAST_DELAY_MS);
  };
  const offChange = store.onChange(broadcastState);
  const offEvent = store.onEvent((event) => {
    const message = `event: usage-event\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) client.write(message);
  });
  const heartbeat = setInterval(() => {
    for (const client of clients) client.write(": ping\n\n");
  }, HEARTBEAT_MS);
  heartbeat.unref();

  const server = createServer((req, res) => {
    if (!allowRequest(req.headers, port, dev)) {
      send(res, 403, "text/plain; charset=utf-8", "Forbidden");
      return;
    }
    const head = req.method === "HEAD";
    if (req.method !== "GET" && !head) {
      res.setHeader("Allow", "GET, HEAD");
      send(res, 405, "text/plain; charset=utf-8", "Method not allowed");
      return;
    }
    const [path = "/", query = ""] = (req.url ?? "/").split("?");

    if (path === "/api/state") {
      send(
        res,
        200,
        "application/json; charset=utf-8",
        JSON.stringify(store.snapshot()),
        head,
      );
      return;
    }
    if (path === "/api/history" && options.history) {
      // One known parameter with one of three known values; anything
      // else is refused rather than guessed at.
      const params = new URLSearchParams(query);
      const range = params.get("range") ?? "24h";
      if (
        !isHistoryRange(range) ||
        [...params.keys()].some((k) => k !== "range")
      ) {
        send(res, 400, "text/plain; charset=utf-8", "Bad range", head);
        return;
      }
      let body: string;
      try {
        body = JSON.stringify(options.history(range));
      } catch (error) {
        // A busy or closed store costs this request, not the daemon.
        console.error("precious-tokens: history query failed:", error);
        send(
          res,
          500,
          "text/plain; charset=utf-8",
          "History unavailable",
          head,
        );
        return;
      }
      send(res, 200, "application/json; charset=utf-8", body, head);
      return;
    }
    if (path === "/api/events") {
      if (clients.size >= MAX_SSE_CLIENTS) {
        send(res, 503, "text/plain; charset=utf-8", "Too many connections");
        return;
      }
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        Connection: "keep-alive",
      });
      res.write(
        `retry: 2000\nevent: state\ndata: ${JSON.stringify(store.snapshot())}\n\n`,
      );
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }

    const file = files.get(path);
    if (!file) {
      if (path === "/" && files.size === 0) {
        send(res, 200, "text/html; charset=utf-8", NOT_BUILT, head);
      } else {
        send(res, 404, "text/plain; charset=utf-8", "Not found", head);
      }
      return;
    }
    readFile(file.path).then(
      (body) => send(res, 200, file.type, body, head),
      () => send(res, 404, "text/plain; charset=utf-8", "Not found", head),
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // Loopback only: other machines can't connect.
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (address && typeof address === "object") port = address.port;

  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    async close() {
      offChange();
      offEvent();
      clearInterval(heartbeat);
      if (pending) clearTimeout(pending);
      for (const client of clients) client.end();
      clients.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
