import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const forwarder = fileURLToPath(new URL("../forwarder.sh", import.meta.url));
const fixtures = fileURLToPath(
  new URL("../../../fixtures/claude-code/statusline/", import.meta.url),
);

function available(command: string): boolean {
  return spawnSync("sh", ["-c", `command -v ${command}`]).status === 0;
}

// macOS runs /bin/sh as bash in POSIX mode; Debian and Ubuntu use dash.
const shells = [
  ["sh"],
  ...(available("dash") ? [["dash"]] : []),
  ...(available("bash") ? [["bash", "--posix"]] : []),
];

function fixture(name: string): string {
  return readFileSync(join(fixtures, name), "utf8");
}

function run(input: string, options: { shell?: string[]; home?: string } = {}) {
  const home = options.home ?? mkdtempSync(join(tmpdir(), "pt-forwarder-"));
  const [shell = "sh", ...args] = options.shell ?? ["sh"];
  const result = spawnSync(shell, [...args, forwarder], {
    input,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: home,
      PRECIOUS_TOKENS_HOME: home,
      SHELL: "/bin/sh",
    },
  });
  return { ...result, home, spool: join(home, "spool", "claude-code") };
}

describe.each(shells)("the forwarder under %s", (...shell) => {
  it.each([
    ["01-session-start.json", "Opus 5.5"],
    ["02-start-with-limits.json", "Opus 5.5 · 5h 7%"],
    ["03-after-response.json", "Opus 5.5 · ctx 3% · 5h 7%"],
    ["04-after-compact.json", "Opus 5.5 · 5h 7%"],
    ["05-after-compact-response.json", "Opus 5.5 · ctx 3% · 5h 7%"],
  ])("saves %s and prints a default line", (name, line) => {
    const input = fixture(name);
    const result = run(input, { shell });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${line}\n`);
    const id = (JSON.parse(input) as { session_id: string }).session_id;
    expect(readFileSync(join(result.spool, `${id}.json`), "utf8")).toBe(input);
  });

  it("reads single-line JSON the same way", () => {
    const input = JSON.stringify(JSON.parse(fixture("03-after-response.json")));
    const result = run(input, { shell });
    expect(result.stdout).toBe("Opus 5.5 · ctx 3% · 5h 7%\n");
  });
});

describe("reading the payload", () => {
  it("doesn't take a context % from another section when it's missing", () => {
    const result = run(
      '{"session_id":"a","context_window":{"current_usage":{"input_tokens":1}},"rate_limits":{"five_hour":{"used_percentage":40}}}',
    );
    expect(result.stdout).toBe("Claude · 5h 40%\n");
  });

  it("doesn't read the next object when a section is null", () => {
    const result = run(
      '{"session_id":"a","rate_limits":{"five_hour":null,"seven_day":{"used_percentage":50}}}',
    );
    expect(result.stdout).toBe("Claude\n");
  });

  it("isn't thrown by braces and quotes inside strings", () => {
    const result = run(
      '{"session_id":"a","session_name":"a } \\" {","context_window":{"current_usage":null,"used_percentage":12}}',
    );
    expect(result.stdout).toBe("Claude · ctx 12%\n");
  });
});

describe("the spool", () => {
  it("is private to the user and holds no temp files afterwards", () => {
    const result = run(fixture("03-after-response.json"));
    expect(statSync(result.home).mode & 0o777).toBe(0o700);
    expect(statSync(result.spool).mode & 0o777).toBe(0o700);
    const files = readdirSync(result.spool);
    expect(files).toEqual(["91f26597-a357-4529-808d-2255565e95ac.json"]);
    expect(statSync(join(result.spool, files[0] ?? "")).mode & 0o777).toBe(
      0o600,
    );
  });

  it("keeps a crafted session id inside the spool", () => {
    const result = run('{"session_id":"../../../etc/pass wd"}');
    expect(readdirSync(result.spool)).toEqual(["etcpasswd.json"]);
  });

  it("files a payload without a session id as unknown", () => {
    const result = run('{"model":{"display_name":"Sonnet"}}');
    expect(result.stdout).toBe("Sonnet\n");
    expect(readdirSync(result.spool)).toEqual(["unknown.json"]);
  });

  it("still prints the status line when it can't write the spool", () => {
    const home = mkdtempSync(join(tmpdir(), "pt-forwarder-"));
    writeFileSync(join(home, "spool"), "a file where a folder should be");
    const result = run(fixture("03-after-response.json"), { home });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("Opus 5.5 · ctx 3% · 5h 7%\n");
    expect(result.stderr).toBe("");
  });
});

describe("a wrapped status line", () => {
  it("gets the same payload, and its output and exit code are ours", () => {
    const home = mkdtempSync(join(tmpdir(), "pt-forwarder-"));
    const seen = join(home, "seen.json");
    writeFileSync(
      join(home, "wrapped-command"),
      `cat > '${seen}'; echo "my own line"; exit 3`,
    );
    const input = fixture("03-after-response.json");
    const result = run(input, { home });
    expect(result.stdout).toBe("my own line\n");
    expect(result.status).toBe(3);
    expect(readFileSync(seen, "utf8")).toBe(input);
    expect(readdirSync(result.spool)).toHaveLength(1);
  });
});

describe.runIf(available("shellcheck"))("shellcheck", () => {
  it("finds nothing in the forwarder", () => {
    const result = spawnSync("shellcheck", ["--shell=sh", forwarder], {
      encoding: "utf8",
    });
    expect(result.stdout).toBe("");
    expect(result.status).toBe(0);
  });
});
