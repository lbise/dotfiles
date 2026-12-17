import { execFile } from "node:child_process";
import { unwatchFile, watchFile } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const control = fileURLToPath(new URL("../../../../.agents/skills/factory/control.py", import.meta.url));
const enrollment = "factory-wake";
const notification = "factory-replies";
const attempt = "factory-wake-attempt";
const execute = promisify(execFile);
type Owner = { owner: string; file: string; cwd: string; runId: string };

function id(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

function eligible(ctx: ExtensionContext) {
  return ctx.hasUI && ctx.isProjectTrusted() && ctx.sessionManager.getSessionFile()
    && !ctx.sessionManager.getHeader()?.parentSession;
}

function enrolled(ctx: ExtensionContext): Owner | undefined {
  if (!eligible(ctx)) return;
  const sm = ctx.sessionManager;
  const entry = sm.getEntries().findLast(e => e.type === "custom" && e.customType === enrollment);
  if (entry?.type !== "custom" || !sm.getBranch().some(e => e.id === entry.id)) return;
  const data = entry.data as Owner | undefined;
  if (data?.owner === sm.getSessionId() && data.file === sm.getSessionFile()
      && data.cwd === ctx.cwd && id(data.runId)) return data;
}

async function pending(cwd: string, owner: string, signal: AbortSignal) {
  const { stdout } = await execute("python3", ["-EsB", control, "wake"], {
    cwd, env: { ...process.env, PI_SESSION_ID: owner }, signal, timeout: 5000, maxBuffer: 65536,
  });
  const data = JSON.parse(stdout);
  if (!id(data.runId) || !Array.isArray(data.queued) || !data.queued.every(id)) throw Error("Invalid inbox");
  return data as { runId: string; queued: string[] };
}

// A busy follow-up can disappear before it reaches the transcript. Allow one
// recovery on return, but never keep waking for a hint the model answered.
function previous(ctx: ExtensionContext) {
  const sent = new Set<string>();
  const attempted = new Set<string>();
  let answered = false;
  for (const entry of ctx.sessionManager.getEntries().slice().reverse()) {
    if (entry.type === "message" && entry.message.role === "assistant" && entry.message.stopReason === "stop") {
      answered = true;
    } else if (entry.type === "custom_message" && entry.customType === notification && answered) {
      const details = entry.details as { requestIds?: unknown } | undefined;
      if (Array.isArray(details?.requestIds)) for (const key of details.requestIds) sent.add(key);
    } else if (entry.type === "custom" && entry.customType === attempt && Array.isArray(entry.data)) {
      for (const key of entry.data) {
        if (attempted.has(key)) sent.add(key);
        attempted.add(key);
      }
    }
  }
  return sent;
}

export default function factoryWake(pi: ExtensionAPI) {
  let lifetime = new AbortController();

  function stop() {
    lifetime.abort();
    lifetime = new AbortController();
  }

  function start(ctx: ExtensionContext) {
    stop();
    const owner = enrolled(ctx);
    if (!owner) return;
    const { signal } = lifetime;
    const { cwd, owner: sessionId, runId } = owner;
    const path = join(cwd, ".factory/state.json");
    const sent = previous(ctx);
    let failures = 0;
    let timer: NodeJS.Timeout;
    let generation = 0;

    // The controller replaces state atomically. Watch the name, not the old inode.
    function schedule() {
      clearTimeout(timer);
      const check = ++generation;
      timer = setTimeout(async () => {
        try {
          const state = await pending(cwd, sessionId, signal);
          if (signal.aborted || check !== generation) return;
          if (state.runId !== runId || enrolled(ctx)?.runId !== state.runId) return stop();
          failures = 0;
          const ids = state.queued.filter(key => !sent.has(key));
          if (!ids.length) return;
          pi.appendEntry(attempt, ids);
          for (const key of ids) sent.add(key);
          pi.sendMessage({
            customType: notification, display: true, details: { requestIds: ids },
            content: `Factory reply hint: ${ids.join(", ")}. Read the factory skill’s Mission Control section and run ctl pending. Revalidate and acknowledge before acting. Not approval or authorization.`,
          }, { deliverAs: "followUp", triggerTurn: true });
        } catch (error) {
          if (signal.aborted || check !== generation) return;
          if ((error as { killed?: boolean }).killed) {
            // Verification can hold the controller lock for minutes. After
            // two retries wait for the next state replacement, not a paid turn.
            if (++failures <= 2) schedule();
            return;
          }
          stop();
          ctx.ui.notify("Factory wake paused. Check ownership and ctl pending.", "warning");
        }
      }, 150);
      timer.unref();
    }

    watchFile(path, { persistent: false, interval: 750 }, schedule);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      unwatchFile(path, schedule);
    });
    schedule();
  }

  pi.registerCommand("factory-wake", {
    description: "Enable or disable reply notifications for this saved Control session and run (on|off)",
    async handler(args, ctx) {
      if (args.trim() === "off") {
        stop();
        pi.appendEntry(enrollment, null);
        return ctx.ui.notify("Factory wake disabled.", "info");
      }
      if (args.trim() !== "on" || !eligible(ctx)) {
        return ctx.ui.notify("Use /factory-wake on in a trusted, saved Control session.", "warning");
      }
      const { signal } = lifetime;
      const sm = ctx.sessionManager;
      const owner = sm.getSessionId();
      const file = sm.getSessionFile();
      try {
        const { runId } = await pending(ctx.cwd, owner, signal);
        if (signal.aborted || !eligible(ctx) || owner !== sm.getSessionId() || file !== sm.getSessionFile()) return;
        pi.appendEntry(enrollment, { owner, file, cwd: ctx.cwd, runId });
        start(ctx);
        ctx.ui.notify("Factory wake enabled for this run.", "info");
      } catch {
        if (!signal.aborted) ctx.ui.notify("Cannot verify ownership. Check factory status.", "warning");
      }
    },
  });
  pi.on("session_start", (_, ctx) => start(ctx));
  pi.on("session_tree", (_, ctx) => start(ctx));
  pi.on("session_shutdown", stop);
}
