// Installs and removes the status line forwarder in Claude Code's
// settings.json (docs/decisions/0011-status-line-ingestion-through-a-spool.md).
// The user's settings are theirs: back them up, keep everything we don't
// own, write through a symlink rather than replacing it, and undo only
// what we did.

import { constants } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Paths } from "./paths.ts";

type Settings = Record<string, unknown>;

export interface InstallResult {
  outcome: "installed" | "updated";
  /** The status line we now wrap, or null when there was none. */
  wrapped: string | null;
  backup: string | null;
  warnings: string[];
}

export interface UninstallResult {
  outcome: "removed" | "not-installed" | "changed-since-install";
  restored: string | null;
  backup: string | null;
}

/** Quotes a path for the shell Claude Code runs the command in. */
export function shellQuote(path: string): string {
  if (/^[A-Za-z0-9_./~-]+$/.test(path)) return path;
  return `'${path.replaceAll("'", `'\\''`)}'`;
}

/** Whether the command is exactly the one install-statusline sets. */
export function isOurCommand(command: unknown, paths: Paths): boolean {
  if (typeof command !== "string") return false;
  const trimmed = command.trim();
  return trimmed === paths.forwarder || trimmed === shellQuote(paths.forwarder);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Reads settings.json; an absent file is an empty object. */
async function readSettings(
  file: string,
): Promise<{ settings: Settings; existed: boolean }> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { settings: {}, existed: false };
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      `${file} isn't valid JSON, so it was left alone. Fix it, then run this again.`,
    );
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${file} isn't a JSON object, so it was left alone.`);
  }
  return { settings: parsed as Settings, existed: true };
}

/**
 * Writes a file atomically. A symlink is followed and its target
 * replaced, so a settings file kept in a dotfiles repository stays linked.
 */
async function writeAtomic(
  file: string,
  text: string,
  mode = 0o600,
): Promise<void> {
  let target = file;
  try {
    target = await realpath(file);
    mode = (await stat(target)).mode & 0o777;
  } catch {
    // A new file: write it where it was asked for.
  }
  const tmp = join(dirname(target), `.${basename(target)}.precious-tokens.tmp`);
  // A temp file left by an earlier failed run would keep its old mode.
  await rm(tmp, { force: true });
  try {
    await writeFile(tmp, text, { mode, flag: "wx" });
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

async function backup(paths: Paths, now: Date): Promise<string> {
  await mkdir(paths.backups, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replaceAll(":", "-");
  const file = join(paths.backups, `settings-${stamp}.json`);
  await copyFile(paths.claudeSettings, file, constants.COPYFILE_EXCL);
  await chmod(file, 0o600);
  return file;
}

async function writeSettings(paths: Paths, settings: Settings): Promise<void> {
  await mkdir(paths.claudeDir, { recursive: true, mode: 0o700 });
  await writeAtomic(
    paths.claudeSettings,
    `${JSON.stringify(settings, null, 2)}\n`,
  );
}

export async function installStatusLine(
  paths: Paths,
  forwarderSource: string,
  now: Date = new Date(),
): Promise<InstallResult> {
  const { settings, existed } = await readSettings(paths.claudeSettings);

  await mkdir(dirname(paths.forwarder), { recursive: true, mode: 0o700 });
  await writeAtomic(paths.forwarder, await readFile(forwarderSource, "utf8"));
  await chmod(paths.forwarder, 0o700);

  const warnings: string[] = [];
  if (settings.disableAllHooks === true) {
    warnings.push(
      "disableAllHooks is true in your settings, which also turns the status line off, so no live data will arrive.",
    );
  }
  warnings.push(
    "A statusLine in a project's .claude/settings.json or settings.local.json, or in managed settings, overrides this one; those projects won't send live data.",
  );

  const current = settings.statusLine as Record<string, unknown> | undefined;
  if (current && isOurCommand(current.command, paths)) {
    const wrapped = (await exists(paths.wrappedCommand))
      ? await readFile(paths.wrappedCommand, "utf8")
      : null;
    return { outcome: "updated", wrapped, backup: null, warnings };
  }

  const backupFile = existed ? await backup(paths, now) : null;

  let wrapped: string | null = null;
  if (current && typeof current === "object") {
    await writeAtomic(paths.wrappedStatusLine, JSON.stringify(current));
    if (
      current.type === "command" &&
      typeof current.command === "string" &&
      current.command.trim() !== ""
    ) {
      wrapped = current.command;
      await writeAtomic(paths.wrappedCommand, wrapped);
    } else {
      await rm(paths.wrappedCommand, { force: true });
    }
  } else {
    await rm(paths.wrappedStatusLine, { force: true });
    await rm(paths.wrappedCommand, { force: true });
  }

  // Keep the user's padding, refreshInterval and anything else; only the
  // command becomes ours.
  settings.statusLine = {
    ...(current && typeof current === "object" ? current : {}),
    type: "command",
    command: shellQuote(paths.forwarder),
  };
  await writeSettings(paths, settings);

  return { outcome: "installed", wrapped, backup: backupFile, warnings };
}

export async function uninstallStatusLine(
  paths: Paths,
  now: Date = new Date(),
): Promise<UninstallResult> {
  const { settings, existed } = await readSettings(paths.claudeSettings);
  const current = settings.statusLine as Record<string, unknown> | undefined;

  if (!existed || !current || !isOurCommand(current.command, paths)) {
    const ours = await exists(paths.forwarder);
    return {
      outcome: ours ? "changed-since-install" : "not-installed",
      restored: null,
      backup: null,
    };
  }

  let original: Record<string, unknown> | null = null;
  if (await exists(paths.wrappedStatusLine)) {
    try {
      original = JSON.parse(
        await readFile(paths.wrappedStatusLine, "utf8"),
      ) as Record<string, unknown>;
    } catch {
      throw new Error(
        `${paths.wrappedStatusLine} is damaged, so your previous status line can't be restored automatically. Your settings were left alone; a backup from install time is in ${paths.backups}.`,
      );
    }
  }

  const backupFile = await backup(paths, now);
  let restored: string | null = null;
  if (original) {
    settings.statusLine = original;
    restored = typeof original.command === "string" ? original.command : null;
  } else {
    delete settings.statusLine;
  }
  await writeSettings(paths, settings);

  await rm(paths.wrappedStatusLine, { force: true });
  await rm(paths.wrappedCommand, { force: true });
  await rm(paths.forwarder, { force: true });

  return { outcome: "removed", restored, backup: backupFile };
}
