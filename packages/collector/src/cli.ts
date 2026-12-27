#!/usr/bin/env node
// precious-tokens: the command-line entry point.

import { fileURLToPath } from "node:url";
import { resolvePaths } from "./paths.ts";
import {
  installStatusLine,
  uninstallStatusLine,
} from "./statusline-install.ts";

const usage = `Usage: precious-tokens <command>

Commands:
  install-statusline    Send Claude Code's status line data to precious-tokens,
                        keeping your own status line
  uninstall-statusline  Put your previous status line back
`;

async function main(argv: string[]): Promise<number> {
  const paths = resolvePaths();
  switch (argv[0]) {
    case "install-statusline": {
      const forwarder = fileURLToPath(
        import.meta.resolve("@precious-tokens/statusline/forwarder.sh"),
      );
      const result = await installStatusLine(paths, forwarder);
      if (result.outcome === "updated") {
        console.log("Already installed; the forwarder script was updated.");
      } else {
        console.log(`Installed in ${paths.claudeSettings}.`);
        if (result.backup) console.log(`Backup: ${result.backup}`);
      }
      console.log(
        result.wrapped
          ? `Your status line still shows, through: ${result.wrapped}`
          : "No status line was set before, so a short default one shows.",
      );
      for (const warning of result.warnings) console.log(`Note: ${warning}`);
      return 0;
    }
    case "uninstall-statusline": {
      const result = await uninstallStatusLine(paths);
      if (result.outcome === "removed") {
        console.log(
          result.restored
            ? `Restored your status line: ${result.restored}`
            : "Removed; no status line was set before.",
        );
        if (result.backup) console.log(`Backup: ${result.backup}`);
      } else if (result.outcome === "changed-since-install") {
        console.log(
          `Your statusLine in ${paths.claudeSettings} no longer points at precious-tokens, so it was left alone.`,
        );
      } else {
        console.log("Not installed; nothing to do.");
      }
      return 0;
    }
    case undefined:
    case "help":
    case "--help":
    case "-h":
      console.log(usage);
      return 0;
    default:
      console.error(`Unknown command: ${argv[0]}\n\n${usage}`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
