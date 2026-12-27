// Confirms a compaction from the session's transcript, which records it
// as a `system` record with subtype `compact_boundary`
// (docs/formats/claude-code.md).

import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { relative, isAbsolute } from "node:path";

/** How much of the transcript's end to read. A boundary is recent. */
const TAIL_BYTES = 256 * 1024;

/**
 * The path, resolved, if it is a .jsonl file inside `projectsDir`; else
 * null. The path comes from a spool file, so it is only trusted to point
 * where Claude Code keeps transcripts (decision 0011's threat model).
 */
export async function confinedTranscript(
  path: string,
  projectsDir: string,
): Promise<string | null> {
  try {
    const [file, root] = await Promise.all([
      realpath(path),
      realpath(projectsDir),
    ]);
    const inside = relative(root, file);
    if (inside.startsWith("..") || isAbsolute(inside)) return null;
    return file.endsWith(".jsonl") ? file : null;
  } catch {
    return null;
  }
}

/**
 * Whether the transcript holds a compact_boundary record stamped at or
 * after `since` (epoch milliseconds).
 */
export async function compactedSince(
  path: string,
  projectsDir: string,
  since: number,
): Promise<boolean> {
  const file = await confinedTranscript(path, projectsDir);
  if (file === null) return false;
  // Non-blocking, so a FIFO named like a transcript can't hang the read;
  // anything but a regular file is then refused.
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) return false;
    const { size } = info;
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    // The first line may be cut off mid-record; it fails to parse and is
    // skipped.
    for (const line of buffer.toString("utf8").split("\n").reverse()) {
      if (!line.includes("compact_boundary")) continue;
      try {
        const record = JSON.parse(line) as Record<string, unknown>;
        if (record.type !== "system" || record.subtype !== "compact_boundary") {
          continue;
        }
        const at = Date.parse(String(record.timestamp));
        if (Number.isFinite(at) && at >= since) return true;
      } catch {
        continue;
      }
    }
    return false;
  } finally {
    await handle.close();
  }
}
