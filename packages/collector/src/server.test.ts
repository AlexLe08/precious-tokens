import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  allowRequest,
  startServer,
  staticTable,
  type RunningServer,
} from "./server.ts";
import { UsageStore } from "./store.ts";

describe("allowRequest", () => {
  const ok = (headers: IncomingHttpHeaders, dev = false) =>
    allowRequest(headers, 41437, dev);

  it("allows our own host, with or without same-origin markers", () => {
    expect(ok({ host: "127.0.0.1:41437" })).toBe(true);
    expect(
      ok({ host: "localhost:41437", "sec-fetch-site": "same-origin" }),
    ).toBe(true);
    expect(ok({ host: "127.0.0.1:41437", "sec-fetch-site": "none" })).toBe(
      true,
    );
    expect(
      ok({ host: "127.0.0.1:41437", origin: "http://127.0.0.1:41437" }),
    ).toBe(true);
  });

  it("refuses other hosts, which is what DNS rebinding sends", () => {
    expect(ok({})).toBe(false);
    expect(ok({ host: "evil.example:41437" })).toBe(false);
    expect(ok({ host: "127.0.0.1:9999" })).toBe(false);
    expect(ok({ host: "127.0.0.1" })).toBe(false);
  });

  it("refuses requests browsers mark as cross-site or same-site", () => {
    expect(
      ok({ host: "127.0.0.1:41437", "sec-fetch-site": "cross-site" }),
    ).toBe(false);
    expect(ok({ host: "127.0.0.1:41437", "sec-fetch-site": "same-site" })).toBe(
      false,
    );
  });

  it("refuses a foreign or null Origin", () => {
    expect(
      ok({ host: "127.0.0.1:41437", origin: "https://evil.example" }),
    ).toBe(false);
    expect(ok({ host: "127.0.0.1:41437", origin: "null" })).toBe(false);
    expect(
      ok({ host: "127.0.0.1:41437", origin: "https://127.0.0.1:41437" }),
    ).toBe(false);
  });

  it("needs the Origin to match the Host exactly", () => {
    expect(
      ok({ host: "127.0.0.1:41437", origin: "http://localhost:41437" }),
    ).toBe(false);
  });

  it("allows the Vite dev server only in dev mode", () => {
    // Behind Vite's proxy, Host and Origin are both the dev server's.
    const dev = { host: "localhost:5173", origin: "http://localhost:5173" };
    expect(ok(dev)).toBe(false);
    expect(ok(dev, true)).toBe(true);
  });
});

describe("staticTable", () => {
  it("maps every servable file under the directory to its URL", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pt-static-"));
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), "<!doctype html>");
    writeFileSync(join(dir, "assets", "app.js"), "");
    writeFileSync(join(dir, "notes.md"), "");
    const table = await staticTable(dir);
    expect([...table.keys()].sort()).toEqual([
      "/",
      "/assets/app.js",
      "/index.html",
    ]);
    expect(table.get("/assets/app.js")?.type).toMatch(/javascript/);
  });

  it("is empty without a directory", async () => {
    expect((await staticTable(null)).size).toBe(0);
    expect((await staticTable("/no/such/dir")).size).toBe(0);
  });
});

describe("startServer", () => {
  let server: RunningServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });

  function get(
    path: string,
    headers: Record<string, string> = {},
    method = "GET",
  ): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
    const port = server?.port ?? 0;
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: { host: `127.0.0.1:${port}`, ...headers },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk: Buffer) => (body += chunk.toString()));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end();
    });
  }

  async function start(staticDir: string | null = null) {
    const store = new UsageStore(() => 5);
    store.registerProvider({ id: "p", displayName: "P", capabilities: [] });
    server = await startServer({ store, port: 0, staticDir });
    return store;
  }

  it("serves history for a known range, and nothing else", async () => {
    const store = new UsageStore(() => 5);
    store.registerProvider({ id: "p", displayName: "P", capabilities: [] });
    const asked: string[] = [];
    server = await startServer({
      store,
      port: 0,
      staticDir: null,
      history: (range) => {
        asked.push(range);
        return { provider: "p", range, step: "hour", points: [], models: [] };
      },
    });
    const res = await get("/api/history?range=7d");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(JSON.parse(res.body)).toMatchObject({ range: "7d" });
    expect((await get("/api/history")).status).toBe(200);
    expect((await get("/api/history?range=1y")).status).toBe(400);
    expect((await get("/api/history?range=24h&model=x")).status).toBe(400);
    expect(
      (await get("/api/history?range=24h", { origin: "https://evil.example" }))
        .status,
    ).toBe(403);
    expect(asked).toEqual(["7d", "24h"]);
  });

  it("answers 500, and keeps running, when the history query fails", async () => {
    const store = new UsageStore(() => 5);
    store.registerProvider({ id: "p", displayName: "P", capabilities: [] });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    server = await startServer({
      store,
      port: 0,
      staticDir: null,
      history: () => {
        throw new Error("SQLITE_BUSY");
      },
    });
    expect((await get("/api/history?range=24h")).status).toBe(500);
    expect((await get("/api/state")).status).toBe(200);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("has no history route without a history source", async () => {
    await start();
    expect((await get("/api/history?range=24h")).status).toBe(404);
  });

  it("serves the state as JSON with protective headers", async () => {
    await start();
    const res = await get("/api/state");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ generatedAt: 5 });
    expect(res.headers["content-security-policy"]).toMatch(
      /frame-ancestors 'none'/,
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("refuses a foreign host and anything but GET and HEAD", async () => {
    await start();
    expect((await get("/api/state", { host: "evil.example" })).status).toBe(
      403,
    );
    expect((await get("/api/state", {}, "POST")).status).toBe(405);
    const head = await get("/api/state", {}, "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });

  it("serves built files, and nothing outside them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pt-static-"));
    writeFileSync(
      join(dir, "index.html"),
      "<!doctype html><title>dash</title>",
    );
    await start(dir);
    const index = await get("/");
    expect(index.body).toContain("dash");
    expect(index.headers["content-type"]).toMatch(/text\/html/);
    expect((await get("/../../etc/passwd")).status).toBe(404);
    expect((await get("/%2e%2e/%2e%2e/etc/passwd")).status).toBe(404);
    expect((await get("/missing.js")).status).toBe(404);
  });

  it("explains when the dashboard isn't built", async () => {
    await start();
    expect((await get("/")).body).toMatch(/isn't built yet/);
  });

  it("streams the state, then changes and events", async () => {
    const store = await start();
    const port = server?.port ?? 0;
    const received: string[] = [];
    const req = request({
      host: "127.0.0.1",
      port,
      path: "/api/events",
      headers: { host: `127.0.0.1:${port}` },
    });
    const opened = new Promise<void>((resolve) => {
      req.on("response", (res) => {
        expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
        res.on("data", (chunk: Buffer) => received.push(chunk.toString()));
        resolve();
      });
    });
    req.end();
    await opened;
    await expect.poll(() => received.join("")).toContain("event: state");

    store.emit({ type: "limitReset", provider: "p", kind: "5h", at: 9 });
    store.upsertSession(
      "p",
      {
        id: "s",
        label: "x",
        model: null,
        contextUsedPct: 1,
        contextTokens: 1,
        contextWindowSize: 1,
        costUsd: null,
        updatedAt: 1,
      },
      false,
    );
    await expect.poll(() => received.join("")).toContain('"kind":"5h"');
    await expect
      .poll(() => received.join("").split("event: state").length)
      .toBeGreaterThan(2);
    req.destroy();
  });

  it("turns away SSE clients beyond the limit", async () => {
    await start();
    const port = server?.port ?? 0;
    const open = await Promise.all(
      Array.from(
        { length: 16 },
        () =>
          new Promise<() => void>((resolve) => {
            const req = request({
              host: "127.0.0.1",
              port,
              path: "/api/events",
              headers: { host: `127.0.0.1:${port}` },
            });
            req.on("response", () => resolve(() => req.destroy()));
            req.end();
          }),
      ),
    );
    expect((await get("/api/events")).status).toBe(503);
    for (const close of open) close();
  });
});
