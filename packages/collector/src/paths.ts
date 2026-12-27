import { homedir } from "node:os";
import { join } from "node:path";

/** Where precious-tokens and Claude Code keep their files. */
export interface Paths {
  /** Claude Code's config folder (`CLAUDE_CONFIG_DIR`, else ~/.claude). */
  claudeDir: string;
  claudeSettings: string;
  claudeProjects: string;
  /** Our own folder (`PRECIOUS_TOKENS_HOME`, else ~/.precious-tokens). */
  home: string;
  spool: string;
  /** The installed copy of the forwarder, which settings.json points at. */
  forwarder: string;
  /** The user's previous `statusLine` object, as JSON, for uninstall. */
  wrappedStatusLine: string;
  /** Its command alone, as plain text, for the forwarder to run. */
  wrappedCommand: string;
  backups: string;
  /** The token history store (decision 0014). */
  history: string;
}

export function resolvePaths(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): Paths {
  const claudeDir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  const ours = env.PRECIOUS_TOKENS_HOME || join(home, ".precious-tokens");
  return {
    claudeDir,
    claudeSettings: join(claudeDir, "settings.json"),
    claudeProjects: join(claudeDir, "projects"),
    home: ours,
    spool: join(ours, "spool", "claude-code"),
    forwarder: join(ours, "bin", "statusline.sh"),
    wrappedStatusLine: join(ours, "wrapped-statusline.json"),
    wrappedCommand: join(ours, "wrapped-command"),
    backups: join(ours, "backups"),
    history: join(ours, "history.sqlite"),
  };
}
