import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolvePaths, type Paths } from "./paths.ts";
import {
  installStatusLine,
  isOurCommand,
  shellQuote,
  uninstallStatusLine,
} from "./statusline-install.ts";

const forwarderSource = fileURLToPath(
  new URL("../../statusline/forwarder.sh", import.meta.url),
);
const now = new Date("2026-12-27T12:00:00Z");

function setup(settings?: unknown): Paths {
  const home = mkdtempSync(join(tmpdir(), "pt-install-"));
  const paths = resolvePaths({}, home);
  if (settings !== undefined) {
    mkdirSync(paths.claudeDir, { recursive: true });
    writeFileSync(
      paths.claudeSettings,
      typeof settings === "string" ? settings : JSON.stringify(settings),
    );
  }
  return paths;
}

function settingsOf(paths: Paths): Record<string, unknown> {
  return JSON.parse(readFileSync(paths.claudeSettings, "utf8")) as Record<
    string,
    unknown
  >;
}

describe("resolvePaths", () => {
  it("uses ~/.claude and ~/.precious-tokens by default", () => {
    const paths = resolvePaths({}, "/Users/a");
    expect(paths.claudeSettings).toBe("/Users/a/.claude/settings.json");
    expect(paths.claudeProjects).toBe("/Users/a/.claude/projects");
    expect(paths.forwarder).toBe("/Users/a/.precious-tokens/bin/statusline.sh");
    expect(paths.spool).toBe("/Users/a/.precious-tokens/spool/claude-code");
  });

  it("follows CLAUDE_CONFIG_DIR and PRECIOUS_TOKENS_HOME", () => {
    const paths = resolvePaths(
      { CLAUDE_CONFIG_DIR: "/c", PRECIOUS_TOKENS_HOME: "/p" },
      "/Users/a",
    );
    expect(paths.claudeSettings).toBe("/c/settings.json");
    expect(paths.wrappedCommand).toBe("/p/wrapped-command");
  });
});

describe("shellQuote", () => {
  it("leaves plain paths alone", () => {
    expect(shellQuote("/Users/a/.precious-tokens/bin/statusline.sh")).toBe(
      "/Users/a/.precious-tokens/bin/statusline.sh",
    );
  });

  it("quotes spaces and quotes", () => {
    expect(shellQuote("/Volumes/My Drive/it's")).toBe(
      `'/Volumes/My Drive/it'\\''s'`,
    );
  });
});

describe("installStatusLine", () => {
  it("creates settings.json when there is none, without a backup", async () => {
    const paths = setup();
    const result = await installStatusLine(paths, forwarderSource, now);
    expect(result).toMatchObject({
      outcome: "installed",
      wrapped: null,
      backup: null,
    });
    expect(settingsOf(paths).statusLine).toEqual({
      type: "command",
      command: paths.forwarder,
    });
    expect(statSync(paths.forwarder).mode & 0o777).toBe(0o700);
    expect(readFileSync(paths.forwarder, "utf8")).toBe(
      readFileSync(forwarderSource, "utf8"),
    );
  });

  it("wraps an existing status line and keeps every other setting", async () => {
    const original = {
      model: "opus",
      permissions: { allow: ["Bash(ls)"] },
      statusLine: {
        type: "command",
        command: "~/.claude/statusline.sh",
        padding: 2,
        refreshInterval: 5,
      },
    };
    const paths = setup(original);
    const result = await installStatusLine(paths, forwarderSource, now);

    expect(result.outcome).toBe("installed");
    expect(result.wrapped).toBe("~/.claude/statusline.sh");
    expect(readFileSync(paths.wrappedCommand, "utf8")).toBe(
      "~/.claude/statusline.sh",
    );
    expect(result.backup).not.toBeNull();
    expect(JSON.parse(readFileSync(result.backup ?? "", "utf8"))).toEqual(
      original,
    );
    expect(settingsOf(paths)).toEqual({
      ...original,
      statusLine: {
        type: "command",
        command: paths.forwarder,
        padding: 2,
        refreshInterval: 5,
      },
    });
  });

  it("only refreshes the forwarder when run twice", async () => {
    const paths = setup({
      statusLine: { type: "command", command: "echo mine" },
    });
    await installStatusLine(paths, forwarderSource, now);
    const again = await installStatusLine(paths, forwarderSource, now);
    expect(again).toMatchObject({
      outcome: "updated",
      wrapped: "echo mine",
      backup: null,
    });
    expect(readdirSync(paths.backups)).toHaveLength(1);
  });

  it("writes through a symlinked settings.json, keeping the link", async () => {
    const paths = setup();
    const dotfiles = mkdtempSync(join(tmpdir(), "pt-dotfiles-"));
    const target = join(dotfiles, "claude-settings.json");
    writeFileSync(target, JSON.stringify({ theme: "dark" }));
    mkdirSync(paths.claudeDir, { recursive: true });
    symlinkSync(target, paths.claudeSettings);

    await installStatusLine(paths, forwarderSource, now);

    expect(lstatSync(paths.claudeSettings).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(target, "utf8"))).toMatchObject({
      theme: "dark",
      statusLine: { command: paths.forwarder },
    });
  });

  it("keeps the settings file's permissions", async () => {
    const paths = setup({});
    chmodSync(paths.claudeSettings, 0o644);
    await installStatusLine(paths, forwarderSource, now);
    expect(statSync(paths.claudeSettings).mode & 0o777).toBe(0o644);
  });

  it("leaves a settings file that isn't valid JSON alone", async () => {
    const paths = setup("{ not json");
    await expect(
      installStatusLine(paths, forwarderSource, now),
    ).rejects.toThrow(/isn't valid JSON/);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe("{ not json");
    expect(existsSync(paths.backups)).toBe(false);
  });

  it("leaves a settings file that isn't an object alone", async () => {
    const paths = setup([1, 2]);
    await expect(
      installStatusLine(paths, forwarderSource, now),
    ).rejects.toThrow(/isn't a JSON object/);
  });

  it("warns when hooks, and so the status line, are disabled", async () => {
    const paths = setup({ disableAllHooks: true });
    const result = await installStatusLine(paths, forwarderSource, now);
    expect(result.warnings.join(" ")).toMatch(/disableAllHooks/);
  });

  it("remembers a status line without a command, but wraps nothing", async () => {
    const paths = setup({ statusLine: { type: "static", padding: 1 } });
    const result = await installStatusLine(paths, forwarderSource, now);
    expect(result.wrapped).toBeNull();
    expect(existsSync(paths.wrappedCommand)).toBe(false);
    expect(JSON.parse(readFileSync(paths.wrappedStatusLine, "utf8"))).toEqual({
      type: "static",
      padding: 1,
    });
  });

  it("makes the forwarder run the wrapped status line", async () => {
    const paths = setup({
      statusLine: { type: "command", command: "echo wrapped-ok" },
    });
    await installStatusLine(paths, forwarderSource, now);
    const result = spawnSync("sh", [paths.forwarder], {
      input: '{"session_id":"s1"}',
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: paths.home,
        PRECIOUS_TOKENS_HOME: paths.home,
        SHELL: "/bin/sh",
      },
    });
    expect(result.stdout).toBe("wrapped-ok\n");
    expect(existsSync(join(paths.spool, "s1.json"))).toBe(true);
  });
});

describe("uninstallStatusLine", () => {
  it("restores the original status line exactly and removes our files", async () => {
    const original = {
      statusLine: { type: "command", command: "echo mine", padding: 2 },
      theme: "dark",
    };
    const paths = setup(original);
    await installStatusLine(paths, forwarderSource, now);
    const result = await uninstallStatusLine(
      paths,
      new Date("2026-12-27T13:00:00Z"),
    );
    expect(result).toMatchObject({ outcome: "removed", restored: "echo mine" });
    expect(settingsOf(paths)).toEqual(original);
    expect(existsSync(paths.forwarder)).toBe(false);
    expect(existsSync(paths.wrappedCommand)).toBe(false);
    expect(existsSync(paths.wrappedStatusLine)).toBe(false);
  });

  it("removes the status line when there was none before", async () => {
    const paths = setup({ theme: "dark" });
    await installStatusLine(paths, forwarderSource, now);
    const result = await uninstallStatusLine(
      paths,
      new Date("2026-12-27T13:00:00Z"),
    );
    expect(result).toMatchObject({ outcome: "removed", restored: null });
    expect(settingsOf(paths)).toEqual({ theme: "dark" });
  });

  it("leaves a status line the user changed since installing", async () => {
    const paths = setup({});
    await installStatusLine(paths, forwarderSource, now);
    const changed = {
      statusLine: { type: "command", command: "echo newer" },
    };
    writeFileSync(paths.claudeSettings, JSON.stringify(changed));
    const result = await uninstallStatusLine(paths, now);
    expect(result.outcome).toBe("changed-since-install");
    expect(settingsOf(paths)).toEqual(changed);
  });

  it("does nothing when it was never installed", async () => {
    expect((await uninstallStatusLine(setup(), now)).outcome).toBe(
      "not-installed",
    );
    expect((await uninstallStatusLine(setup({}), now)).outcome).toBe(
      "not-installed",
    );
  });
});

describe("isOurCommand", () => {
  it("recognises our forwarder, quoted or not", () => {
    const paths = resolvePaths({}, "/Users/a b");
    expect(isOurCommand(shellQuote(paths.forwarder), paths)).toBe(true);
    expect(isOurCommand("~/.claude/statusline.sh", paths)).toBe(false);
    expect(isOurCommand(undefined, paths)).toBe(false);
  });
});
