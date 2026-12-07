/**
 * Pi's own release: the version running, the newest one on pi.dev, and the update and restart the
 * chat can start. One record per Pi process: it outlives the extension instances of /new and /reload.
 */

import { spawn } from "node:child_process";
import { homedir } from "node:os";

import { sendArgs, type Terminal } from "./terminal.ts";

const LATEST_URL = "https://pi.dev/api/latest-version"; // what Pi's own "Update Available" check asks
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const UPDATE_TIMEOUT_MS = 10 * 60 * 1000;

export type Update = { status: "running" } | { status: "done"; version: string | null };
export type Release = { version: string | null; latest: string | null; checkedAt: number; update: Update | null };
type Exec = (cmd: string, args: string[], options: { cwd?: string; timeout?: number }) => Promise<{ stdout: string; stderr: string; code: number; killed: boolean }>;

const RELEASE_KEY = Symbol.for("herdr-chat.release");
const store = globalThis as { [RELEASE_KEY]?: Release };

export function release(): Release {
  return (store[RELEASE_KEY] ??= { version: null, latest: null, checkedAt: -Infinity, update: null });
}

/** Asks pi.dev again when the last answer is older than six hours. `fetchLatest` resolves with a version or null. */
export function checkLatest(fetchLatest: () => Promise<string | null>, onChange: () => void, now = Date.now()) {
  const r = release();
  if (now - r.checkedAt < CHECK_EVERY_MS) return;
  r.checkedAt = now;
  void fetchLatest()
    .then((latest) => {
      if (latest) r.latest = latest;
      onChange();
    })
    .catch(() => undefined); // offline: Pi's own check stays quiet too
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/;

/** True when version `a` is newer than `b`. Versions that are not x.y.z count as newer when they differ, as in Pi's own check. */
export function newerVersion(a: string, b: string): boolean {
  const x = SEMVER.exec(a.trim());
  const y = SEMVER.exec(b.trim());
  if (!x || !y) return a.trim() !== b.trim();
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]);
  if (!x[4] !== !y[4]) return !x[4]; // a release is newer than its prereleases
  // shortcut: prerelease tags compared as text (rc.10 < rc.9); compare their parts if Pi ships such tags.
  return (x[4] ?? "") > (y[4] ?? "");
}

/** What state.json publishes: the newest release only when it is newer than the one running. */
export function releaseState() {
  const { version, latest, update } = release();
  return { version, latest: version && latest && newerVersion(latest, version) ? latest : null, update };
}

/** The newest Pi on pi.dev, or null when Pi's own check is off or pi.dev does not say. */
export async function fetchLatest(): Promise<string | null> {
  if (process.env.PI_OFFLINE || process.env.PI_SKIP_VERSION_CHECK) return null;
  const response = await fetch(LATEST_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return null;
  const data = (await response.json()) as { version?: unknown };
  return typeof data?.version === "string" && data.version.trim() ? data.version.trim() : null;
}

/**
 * Runs `pi update --self` with the Pi that runs now (this Node and this CLI, so its install, managed
 * or npm, and PI_SELF_UPDATE_COMMAND apply), then asks the `pi` on PATH its version, as `pi update`
 * does. Resolves with that version (null when there is no `pi` to ask); rejects with Pi's last line of
 * output when the update failed, or when the installed Pi is not newer than `running`.
 */
export async function selfUpdate(exec: Exec, running: string | null): Promise<string | null> {
  const result = await exec(process.execPath, [process.argv[1], "update", "--self"], { cwd: homedir(), timeout: UPDATE_TIMEOUT_MS });
  if (result.code !== 0 || result.killed) {
    const last = (result.stderr.trim() || result.stdout.trim()).split("\n").pop(); // the error, else what Pi said last
    throw new Error(result.killed ? "pi update took too long" : last || `pi update exited with ${result.code}`);
  }
  // pi update exits 0 also when the install it ran left the old version in place.
  const asked = await exec("pi", ["--version"], { cwd: homedir(), timeout: 30_000 }).catch(() => null);
  const installed = asked && asked.code === 0 ? asked.stdout.trim().split("\n").pop()?.trim() || null : null;
  if (installed && running && !newerVersion(installed, running)) throw new Error(`pi update ran, but pi --version still reports ${installed}`);
  return installed;
}

/** The command that starts Pi again on `sessionFile` (a new session when null). Null when the path cannot be quoted the same in bash, zsh and fish. */
export function relaunchCommand(sessionFile: string | null): string | null {
  if (!sessionFile) return "pi";
  return /['\\\n]/.test(sessionFile) ? null : `pi --session '${sessionFile}'`;
}

/**
 * Types `command` into `terminal` once process `pid` has exited: Herdr and Rex run agents in the
 * person's shell, which stays when Pi quits. Detached, so it outlives this process.
 */
export function relaunch(terminal: Terminal, pid: number, command: string) {
  // The pause lets the shell take the terminal back and draw its prompt.
  const script = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; sleep 0.5; shift; exec "$@"';
  spawn("sh", ["-c", script, "herdr-chat", String(pid), ...sendArgs(terminal, command)], { detached: true, stdio: "ignore" }).unref();
}
