import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startDaemon } from "./daemon.ts";
import { resolvePaths } from "./paths.ts";

describe("startDaemon", () => {
  it("serves the Claude Code provider's state until stopped", async () => {
    const paths = resolvePaths({}, mkdtempSync(join(tmpdir(), "pt-daemon-")));
    const daemon = await startDaemon({ paths, port: 0 });
    const res = await fetch(`${daemon.url}api/state`);
    const state = (await res.json()) as { providers: Array<{ id: string }> };
    expect(state.providers.map((p) => p.id)).toEqual(["claude-code"]);
    await daemon.stop();
    await expect(fetch(`${daemon.url}api/state`)).rejects.toThrow();
  });

  it("stops watching when the port is taken", async () => {
    const paths = resolvePaths({}, mkdtempSync(join(tmpdir(), "pt-daemon-")));
    const blocker = createServer();
    await new Promise<void>((resolve) =>
      blocker.listen(0, "127.0.0.1", resolve),
    );
    const address = blocker.address();
    const port = typeof address === "object" && address ? address.port : 0;
    await expect(startDaemon({ paths, port })).rejects.toMatchObject({
      code: "EADDRINUSE",
    });
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
  });
});
