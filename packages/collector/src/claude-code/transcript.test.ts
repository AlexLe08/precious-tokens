import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compactedSince, confinedTranscript } from "./transcript.ts";

const realTranscript = fileURLToPath(
  new URL(
    "../../../../fixtures/claude-code/transcripts/compacted-session.jsonl",
    import.meta.url,
  ),
);
// The real compact_boundary record is stamped 2026-12-27T07:23:37.990Z.
const boundary = Date.parse("2026-12-27T07:23:37.990Z");

function projects(): { dir: string; transcript: string } {
  const dir = mkdtempSync(join(tmpdir(), "pt-projects-"));
  mkdirSync(join(dir, "-Users-example-projects-demo"));
  const transcript = join(dir, "-Users-example-projects-demo", "s.jsonl");
  copyFileSync(realTranscript, transcript);
  return { dir, transcript };
}

describe("compactedSince", () => {
  it("finds a compaction after the given time", async () => {
    const { dir, transcript } = projects();
    expect(await compactedSince(transcript, dir, boundary - 60_000)).toBe(true);
    expect(await compactedSince(transcript, dir, boundary)).toBe(true);
  });

  it("ignores a compaction from before the given time", async () => {
    const { dir, transcript } = projects();
    expect(await compactedSince(transcript, dir, boundary + 1)).toBe(false);
  });

  it("ignores lines that only mention compact_boundary, and broken lines", async () => {
    const { dir } = projects();
    const file = join(dir, "-Users-example-projects-demo", "t.jsonl");
    writeFileSync(
      file,
      [
        '{"type":"user","message":"what is a compact_boundary?","timestamp":"2030-01-01T00:00:00Z"}',
        '{"type":"system","subtype":"compact_boundary","timestamp":"not a date"}',
        "compact_boundary {not json",
      ].join("\n"),
    );
    expect(await compactedSince(file, dir, 0)).toBe(false);
  });
});

describe("confinedTranscript", () => {
  it("accepts a .jsonl file inside the projects directory", async () => {
    const { dir, transcript } = projects();
    expect(await confinedTranscript(transcript, dir)).toMatch(/s\.jsonl$/);
  });

  it("refuses files outside it, including through a symlink", async () => {
    const { dir } = projects();
    const outside = join(mkdtempSync(join(tmpdir(), "pt-outside-")), "x.jsonl");
    writeFileSync(outside, "{}");
    const link = join(dir, "-Users-example-projects-demo", "link.jsonl");
    symlinkSync(outside, link);
    expect(await confinedTranscript(outside, dir)).toBeNull();
    expect(await confinedTranscript(link, dir)).toBeNull();
    expect(await compactedSince(outside, dir, 0)).toBe(false);
  });

  it("refuses other file types and missing files", async () => {
    const { dir } = projects();
    const other = join(dir, "-Users-example-projects-demo", "notes.txt");
    writeFileSync(other, "");
    expect(await confinedTranscript(other, dir)).toBeNull();
    expect(
      await confinedTranscript(join(dir, "missing.jsonl"), dir),
    ).toBeNull();
  });
});
