// Journal of andromeda build.py/sanity.py runs and Pi sessions, read by the Herdr app.
// One JSON object per line in ~/.local/state/andromeda-journal.jsonl. The zsh side is in dot/.zsh_work.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TAIL_LINES = 20;
// shortcut: long lines (compiler commands) are cut to keep the journal small; raise if the cut hides results.
const TAIL_LINE_CHARS = 300;

// A heredoc's body: text (a file being written, a script fed to python), not commands.
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g;

// A command that runs build.py or sanity.py, not one that reads or edits them (same rule as is_andromeda_run in
// .zsh_work, which leaves heredocs alone: typed commands rarely have one). The Herdr app's tickets/work.js isRun() copies it.
export function isAndromedaRun(command: string): boolean {
  const c = command.replace(HEREDOC, "");
  return (
    /(^|[;&|(\n]\s*)(\S*\/)?(build|sanity)\.py(\s|[;&|)]|$)/.test(c) ||
    /(^|\s|\/)python[0-9.]*\s+(-\S*\s+)*(\S*\/)?(build|sanity)\.py(\s|[;&|)]|$)/.test(c)
  );
}

// The andromeda folder cwd is in: the nearest ~/andromeda* folder with a sourceme.
export function andromedaRoot(cwd: string, home = homedir()): string | undefined {
  for (let d = cwd; d.startsWith(join(home, "andromeda")); d = dirname(d)) {
    if (existsSync(join(d, "sourceme"))) return d;
  }
  return undefined;
}

export function tail(output: string): string {
  return output
    .replace(/\n+$/, "")
    .split("\n")
    .slice(-TAIL_LINES)
    .map((line) => line.slice(0, TAIL_LINE_CHARS))
    .join("\n");
}

function branch(dir: string): Promise<string | undefined> {
  return new Promise((resolve) =>
    execFile("git", ["-C", dir, "symbolic-ref", "--short", "-q", "HEAD"], { timeout: 5000 }, (error, stdout) =>
      resolve(error ? undefined : stdout.trim() || undefined),
    ),
  );
}

async function append(cwd: string, root: string | undefined, entry: Record<string, unknown>): Promise<void> {
  const line = {
    t: Math.floor(Date.now() / 1000),
    host: hostname().split(".")[0],
    root,
    cwd,
    branch: await branch(cwd),
    rom_branch: root ? await branch(join(root, "rom")) : undefined,
    ...entry,
  };
  const dir = join(homedir(), ".local", "state");
  await mkdir(dir, { recursive: true });
  // JSON.stringify drops undefined fields; code stays when null.
  await appendFile(join(dir, "andromeda-journal.jsonl"), `${JSON.stringify(line)}\n`);
}

export default function journalExtension(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    const root = andromedaRoot(ctx.cwd);
    if (!root) return; // Sessions outside an andromeda folder do not belong to a ticket.
    void append(ctx.cwd, root, {
      kind: "session",
      session: ctx.sessionManager.getSessionId(),
      file: ctx.sessionManager.getSessionFile(),
    }).catch(() => {});
  });

  pi.on("tool_result", (event, ctx) => {
    const command = (event.input as { command?: unknown }).command;
    if (event.toolName !== "bash" || typeof command !== "string" || !isAndromedaRun(command)) return;
    // Absent on timeout or abort.
    const result = event.structuredContent as
      | { output?: string; exit_code?: number; wall_time_seconds?: number }
      | undefined;
    const text =
      result?.output ??
      event.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
    void append(ctx.cwd, andromedaRoot(ctx.cwd) ?? process.env.ANDROMEDA_ROOT, {
      kind: "run",
      cmd: command,
      code: result?.exit_code ?? null,
      secs: result?.wall_time_seconds === undefined ? undefined : Math.round(result.wall_time_seconds),
      tail: tail(text),
      session: ctx.sessionManager.getSessionId(),
    }).catch(() => {});
  });
}
