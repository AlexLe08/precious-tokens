import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readAppended } from "./lines.ts";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pt-lines-"));
  file = join(dir, "t.jsonl");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function read(
  from: { offset: number; ino: number } | null,
  chunk = 4,
  max = 64,
) {
  const lines: string[] = [];
  const result = await readAppended(
    file,
    from,
    (l) => lines.push(l),
    chunk,
    max,
  );
  return { lines, result };
}

describe("readAppended", () => {
  it("reads complete lines across chunks, and leaves a partial one for later", async () => {
    writeFileSync(file, "alpha\nbravo\ncharl");
    const first = await read(null);
    expect(first.lines).toEqual(["alpha", "bravo"]);
    expect(first.result?.offset).toBe(12);
    appendFileSync(file, "ie\ndelta\n");
    const second = await read(first.result);
    expect(second.lines).toEqual(["charlie", "delta"]);
    const third = await read(second.result);
    expect(third.lines).toEqual([]);
    expect(third.result?.offset).toBe(second.result?.offset);
  });

  it("skips a line longer than the limit without buffering it", async () => {
    writeFileSync(file, `short\n${"x".repeat(200)}\nafter\n`);
    const { lines, result } = await read(null, 8, 32);
    expect(lines).toEqual(["short", "after"]);
    expect(result?.offset).toBe(6 + 201 + 6);
  });

  it("starts over when the file shrank or was replaced", async () => {
    writeFileSync(file, "one\ntwo\n");
    const first = await read(null);
    writeFileSync(file, "new\n");
    expect((await read(first.result)).lines).toEqual(["new"]);
    const ino = first.result?.ino ?? 0;
    writeFileSync(file, "one\ntwo\nthree\n");
    expect((await read({ offset: 4, ino: ino + 1 })).lines).toEqual([
      "one",
      "two",
      "three",
    ]);
  });

  it("reads multi-byte text split across chunks", async () => {
    writeFileSync(file, "snö ❄ flake\n");
    expect((await read(null, 3)).lines).toEqual(["snö ❄ flake"]);
  });

  it("refuses what isn't a regular file, and a missing one", async () => {
    expect(
      await readAppended(join(dir, "missing.jsonl"), null, () => {}),
    ).toBeNull();
    const fifo = join(dir, "fifo.jsonl");
    execFileSync("mkfifo", [fifo]);
    expect(await readAppended(fifo, null, () => {})).toBeNull();
  });
});
