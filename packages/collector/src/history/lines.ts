// Reads what was appended to a file since an offset, line by line,
// without holding the file in memory (decision 0014's threat model).

import { constants } from "node:fs";
import { open } from "node:fs/promises";

const CHUNK_BYTES = 1024 * 1024;
/** A longer line is skipped rather than buffered. */
const MAX_LINE_BYTES = 16 * 1024 * 1024;

export interface AppendedLines {
  /** The offset just past the last complete line read. */
  offset: number;
  ino: number;
}

/**
 * Calls `onLine` for each complete line from `offset` on, and returns
 * where the next read should start. A last line without its newline is
 * left for next time: Claude Code may be mid-write. A file that is not a
 * regular file yields nothing. If the file shrank or was replaced (its
 * inode changed), reading starts over from 0.
 */
export async function readAppended(
  file: string,
  from: { offset: number; ino: number } | null,
  onLine: (line: string) => void,
  chunkBytes = CHUNK_BYTES,
  maxLineBytes = MAX_LINE_BYTES,
): Promise<AppendedLines | null> {
  let handle;
  try {
    // Non-blocking, so a FIFO named like a transcript can't hang us.
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) return null;
    const ino = Number(info.ino);
    let offset =
      from && from.ino === ino && from.offset <= info.size ? from.offset : 0;
    const buffer = Buffer.alloc(chunkBytes);
    let pending: Buffer[] = [];
    let pendingBytes = 0;
    let skipping = false;
    let position = offset;
    while (position < info.size) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(chunkBytes, info.size - position),
        position,
      );
      if (bytesRead === 0) break;
      let start = 0;
      for (;;) {
        const newline = buffer.indexOf(10, start);
        if (newline === -1 || newline >= bytesRead) break;
        if (!skipping) {
          pending.push(buffer.subarray(start, newline));
          onLine(Buffer.concat(pending).toString("utf8"));
        }
        pending = [];
        pendingBytes = 0;
        skipping = false;
        start = newline + 1;
        offset = position + start;
      }
      if (!skipping && start < bytesRead) {
        pendingBytes += bytesRead - start;
        if (pendingBytes > maxLineBytes) {
          skipping = true;
          pending = [];
        } else {
          // Copy: the buffer is reused for the next chunk.
          pending.push(Buffer.from(buffer.subarray(start, bytesRead)));
        }
      }
      position += bytesRead;
    }
    return { offset, ino };
  } finally {
    await handle.close();
  }
}
