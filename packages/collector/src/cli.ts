#!/usr/bin/env node
// precious-tokens: the command-line entry point.

import { fileURLToPath } from "node:url";
import { startDaemon } from "./daemon.ts";
import { resolvePaths } from "./paths.ts";
import { DEFAULT_PORT } from "./server.ts";
import {
  installStatusLine,
  uninstallStatusLine,
} from "./statusline-install.ts";

const usage = `Usage: precious-tokens <command>

Commands:
  start [--port N] [--dev]
                        Run the collector and its dashboard on 127.0.0.1
                        (port ${DEFAULT_PORT}, or PRECIOUS_TOKENS_PORT)
  install-statusline    Send Claude Code's status line data to precious-tokens,
                        keeping your own status line
  uninstall-statusline  Put your previous status line back
`;

async function main(argv: string[]): Promise<number> {
  const paths = resolvePaths();
  switch (argv[0]) {
    case "start": {
      const portFlag = argv.indexOf("--port");
      const port = Number(
        portFlag >= 0
          ? argv[portFlag + 1]
          : (process.env.PRECIOUS_TOKENS_PORT ?? DEFAULT_PORT),
      );
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        console.error("The port must be a whole number from 0 to 65535.");
        return 2;
      }
      const daemon = await startDaemon({
        paths,
        port,
        dev: argv.includes("--dev"),
        staticDir: fileURLToPath(
          new URL("../../renderer/dist/", import.meta.url),
        ),
      }).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
          throw new Error(
            `Port ${port} is in use: is precious-tokens already running? Use --port to pick another.`,
          );
        }
        throw error;
      });
      console.log(`precious-tokens is running at ${daemon.url}`);
      console.log(`Watching ${paths.spool}`);
      await new Promise<void>((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
      await daemon.stop();
      return 0;
    }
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
