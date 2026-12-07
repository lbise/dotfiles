/**
 * The terminal Pi runs in: a herdr-core terminal or a Rex block. It names the state directory and
 * types Pi back in on restart.
 */

export type Terminal = { kind: "herdr" | "rex"; id: string };

/**
 * A Rex block (REX_BLOCK) or a herdr-core terminal (HC_TERMINAL_ID); null in any other terminal.
 * A server started from one kind of terminal passes its variable on to every terminal it runs, so
 * with both set, TERM_PROGRAM (set by the innermost terminal; Rex sets "rex") decides.
 */
export function currentTerminal(env: Record<string, string | undefined> = process.env): Terminal | null {
  const rex = env.REX_BLOCK;
  const herdr = env.HC_TERMINAL_ID;
  if (rex && (!herdr || env.TERM_PROGRAM === "rex")) return { kind: "rex", id: rex };
  return herdr ? { kind: "herdr", id: herdr } : null;
}

/** The state directory's name: a herdr-core id as it is, a Rex block id with ":" as "-" (`block-<uuid>`). Null when unsafe as a path. */
export function stateDirName(terminal: Terminal): string | null {
  const name = terminal.kind === "rex" ? terminal.id.replace(":", "-") : terminal.id;
  return /^[\w.-]+$/.test(name) && !/^\.+$/.test(name) ? name : null;
}

/** The command line that types `text` into the terminal and submits it. */
export function sendArgs(terminal: Terminal, text: string): string[] {
  return terminal.kind === "rex" ? ["rex", "send", "--block", terminal.id, "--submit", text] : ["hc", "send", terminal.id, text];
}
