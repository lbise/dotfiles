/**
 * Herdr chat for pi: the Pi half of the chat view in the Herdr desktop app (and of drovx, the Rex client).
 *
 * Publishes the live session state to a per-terminal state directory, runs the commands the app
 * drops into its inbox, and registers the ask_user tool. The file protocol is the contract with
 * the Herdr mod: docs/herdr-chat.md.
 *
 * Every pi session loads this file, so it stays inert outside a herdr-core terminal or Rex block, and no
 * handler lets an error reach pi: errors end up in state.error.
 */

import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { existsSync, type FSWatcher, mkdirSync, readFileSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";

import { createAsker, describeAnswer, MAX_QUESTIONS, type Question, readQuestions } from "./ask.ts";
import { coldCache, lastReplies, modelKey, WARN_REBILL_USD } from "./cache.ts";
import { type Command, takeInbox } from "./inbox.ts";
import { type SessionInfo, sessionItems, treeItems } from "./lists.ts";
import { type LoginRuntime, runLogin } from "./login.ts";
import { createPublisher, writeJsonAtomic } from "./publish.ts";
import { checkLatest, fetchLatest, relaunch, relaunchCommand, release, releaseState, selfUpdate } from "./release.ts";
import { type Step, stepKind, stepLabel } from "./steps.ts";
import { currentTerminal, sendArgs, stateDirName, type Terminal } from "./terminal.ts";

/** Sent by the usage extension: [{ key, text, label?, percent?, resets?, detail?, tone?, note?, noteTone? }] in footer order, plain text. */
const USAGE_EVENT = "usage:status";
const TASKS_EVENT = "delegate:tasks"; // the delegate extension's running subagents
const FUSION_PHASE_EVENT = "copilot-fusion:phase"; // a Copilot Fusion review the copilot-fusion extension runs
/**
 * Pi allows session control (new, resume, tree) only in a command handler, so the inbox runs this
 * command of its own through sendUserMessage: an extension command runs before anything reaches the
 * conversation. Not listed in commands.json; typed by hand it does nothing.
 */
export const SESSION_COMMAND = "herdr-chat-internal-session";
const TICK_MS = 1000;
const MAX_ERROR = 200;

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const COMMAND_KINDS: Record<string, string> = { skill: "skill", prompt: "prompt", extension: "command" };

type Turn = { startedAt: number; endedAt: number | null; steps: Step[] };
type Task = {
  id: string;
  background: boolean;
  startedAt: number;
  taskId: string | null;
  title: string;
  agent: string;
  status: string;
  sessionPath: string | null;
  currentTool: string | null;
  model: string | null;
  turns: number;
  tokens: number;
  cost: number;
};

/** The delegate extension's task list, keeping only well-formed rows and known fields. */
export function parseTasks(data: unknown): Task[] {
  if (!Array.isArray(data)) return [];
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const num = (v: unknown) => (Number.isFinite(v) ? (v as number) : 0);
  return data
    .filter((t) => typeof t?.id === "string" && typeof t?.title === "string" && typeof t?.agent === "string" && typeof t?.status === "string")
    .map((t) => ({
      id: t.id, background: t.background === true, startedAt: num(t.startedAt), taskId: str(t.taskId),
      title: t.title, agent: t.agent, status: t.status, sessionPath: str(t.sessionPath),
      currentTool: str(t.currentTool), model: str(t.model), turns: num(t.turns), tokens: num(t.tokens), cost: num(t.cost),
    }));
}

type UsageEntry = {
  key: string;
  text: string;
  label?: string;
  percent?: number;
  resets?: string;
  detail?: string;
  tone?: string;
  note?: string;
  noteTone?: string;
};

/** Pi's SessionManager.list(), loaded when needed: plain `node --test` cannot import pi. */
async function listSessions(cwd: string, sessionDir: string): Promise<SessionInfo[]> {
  const { SessionManager } = await import("@earendil-works/pi-coding-agent");
  return SessionManager.list(cwd, sessionDir);
}

type ModelRef = { provider: string; id: string };

/** Pi's version, loaded when needed: plain `node --test` cannot import pi. Null when unknown. */
async function piVersion(): Promise<string | null> {
  try {
    const { VERSION } = await import("@earendil-works/pi-coding-agent");
    return typeof VERSION === "string" ? VERSION : null;
  } catch {
    return null;
  }
}

type Source = { sourceInfo?: { path?: string } };

/** What Pi loaded for this session, as its startup listing shows it: info.json. */
export function resourceInfo(pi: ExtensionAPI, c: ExtensionContext) {
  const commands = pi.getCommands() as (Source & { name: string; description?: string; source: string })[];
  // shortcut: an event's context has no getSystemPromptOptions() (only a command's), so context files
  // are the paths of the system prompt's <project_instructions> and skills those with a /skill:
  // command (none when enableSkillCommands is off); use the options once events get them.
  const context = [...c.getSystemPrompt().matchAll(/<project_instructions path="([^"]+)">/g)].map((match) => ({ path: match[1] }));
  // shortcut: Pi gives extensions no list of extensions, so one that registers no command or tool
  // is missing; read Pi's list once extensions can.
  const extensions = new Set<string>();
  for (const item of [...commands.filter((command) => command.source === "extension"), ...(pi.getAllTools() as Source[])]) {
    const path = item.sourceInfo?.path;
    if (path && !path.startsWith("builtin:") && !path.startsWith("<")) extensions.add(path);
  }
  const listed = (source: string) =>
    commands
      .filter((command) => command.source === source)
      .map((command) => ({
        name: source === "skill" ? command.name.replace(/^skill:/, "") : command.name,
        description: command.description ?? "",
        path: command.sourceInfo?.path ?? null,
      }));
  return {
    v: 1,
    context,
    skills: listed("skill"),
    prompts: listed("prompt"),
    extensions: [...extensions].sort().map((path) => ({ path })),
  };
}

/** The device id some logins send (OpenAI's), from Pi's global settings as /login takes it. */
async function deviceIdReader(cwd: string): Promise<() => string> {
  const { SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const settings = SettingsManager.create(cwd);
  return () => settings.getOrCreateDeviceId();
}

/**
 * The scope the chat last set, kept for the whole process: Pi resolves its scope only at startup and
 * gives extensions no way to change it, so a new instance after /new, /resume or /reload would show
 * the startup scope again. shortcut: Pi's own Ctrl+P keeps the startup scope until Pi restarts; drop
 * this once Pi lets extensions set the scope.
 */
const SCOPE_KEY = Symbol.for("herdr-chat.scope");
const scopeStore = globalThis as { [SCOPE_KEY]?: ModelRef[] };

/** The model and thinking level last chosen in this process, which a new session (/new) starts with instead of Pi's defaults. */
const LAST_KEY = Symbol.for("herdr-chat.last");
const lastStore = globalThis as { [LAST_KEY]?: { model?: ModelRef; thinking?: string } };

/** Saves the scope as Pi's /scoped-models does: `enabledModels` in the global settings, none for all. */
async function saveEnabledModels(cwd: string, patterns: string[] | undefined) {
  const { SettingsManager } = await import("@earendil-works/pi-coding-agent");
  const settings = SettingsManager.create(cwd);
  settings.setEnabledModels(patterns);
  await settings.flush();
  const [failed] = settings.drainErrors();
  if (failed) throw new Error(`scope: settings not saved: ${failed.error.message}`);
}

/**
 * Whether another pi started this process. Pi sets PI_CODING_AGENT=true in its own environment
 * before extensions load, so process.env cannot tell; the environment the process was started
 * with can. Linux only: elsewhere the answer is no.
 */
export function startedByPi(environFile = "/proc/self/environ"): boolean {
  try {
    return readFileSync(environFile, "utf8").split("\0").includes("PI_CODING_AGENT=true");
  } catch {
    return false;
  }
}

/** The levels pi offers for a model. Mirrors pi-ai's getSupportedThinkingLevels(), which plain `node --test` cannot import. */
export function thinkingLevels(model: { reasoning?: boolean; thinkingLevelMap?: Record<string, unknown> } | undefined): string[] {
  if (!model) return THINKING_LEVELS.slice(0, 6);
  if (!model.reasoning) return ["off"];
  return THINKING_LEVELS.filter((level) => {
    const mapped = model.thinkingLevelMap?.[level];
    return mapped !== null && (mapped !== undefined || (level !== "xhigh" && level !== "max"));
  });
}

const modelRef = (model: { provider: string; id: string; name?: string }) => ({
  provider: model.provider,
  id: model.id,
  name: model.name ?? model.id,
});

function messageText(message: any): string {
  if (!Array.isArray(message?.content)) return "";
  return message.content
    .filter((block: any) => block?.type === "text" && typeof block.text === "string")
    .map((block: any) => block.text)
    .join("\n\n");
}

async function loadImages(paths: unknown) {
  if (paths === undefined) return [];
  if (!Array.isArray(paths)) throw new Error("prompt: images must be a list of paths");
  return Promise.all(
    paths.map(async (path) => {
      const mimeType = IMAGE_TYPES[extname(String(path)).toLowerCase()];
      if (!mimeType) throw new Error(`prompt: not an image: ${path}`);
      return { type: "image" as const, data: (await readFile(String(path))).toString("base64"), mimeType };
    })
  );
}

export default function (pi: ExtensionAPI) {
  const terminal = currentTerminal();
  const name = terminal && stateDirName(terminal);
  if (!terminal || !name || startedByPi()) return;
  activate(pi, join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "herdr-chat", name), undefined, undefined, undefined, undefined, terminal);
}

/** Wires the extension to the state directory `dir`. Nothing is written until a session with a UI starts. */
/** Where Pi's newest release and its update come from, and how Pi starts again; tests replace them. */
const RELEASE_IO = { latest: fetchLatest, update: selfUpdate, relaunch };

export function activate(
  pi: ExtensionAPI,
  dir: string,
  sessions = listSessions,
  saveScope = saveEnabledModels,
  deviceId = deviceIdReader,
  io = RELEASE_IO,
  terminal: Terminal = { kind: "herdr", id: basename(dir) },
) {
  const inboxDir = join(dir, "inbox");

  /** Set while a session with a UI runs; everything else is a no-op without it. */
  let ctx: ExtensionContext | undefined;
  let error: string | null = null;
  let working = false;
  /** A compaction, or a branch summary of the inbox's tree command, runs. */
  let compacting = false;
  /** The inbox's session command, waiting for SESSION_COMMAND to run it. */
  let pending: { command: Command; resolve: () => void; reject: (err: unknown) => void } | undefined;
  let turn: Turn | null = null;
  let streaming: { message: unknown; thinking: boolean } | null = null;
  let usage: UsageEntry[] = [];
  let tasks: Task[] = [];
  let git: { root: string; branch: string } | null = null;
  // Derived from the session entries, recomputed only when their number changes.
  let entries = -1;
  let stale = false; // the branch moved: context and cost need a recount though entries did not change
  let cost: number | null = null;
  let context: { tokens: number | null; window: number | null } = { tokens: null, window: null };
  /** Model key -> epoch ms of its last request in this session (reply or cache-warming refresh). */
  let lastUsed = new Map<string, number>();

  let watcher: FSWatcher | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;
  let offInput: (() => void) | undefined;
  let scanning = false;
  let rescan = false;
  let toolRegistered = false;
  let loggingIn = false;

  const publisher = createPublisher(join(dir, "state.json"), build, (err) => {
    error = short(err); // not fail(): a write that keeps failing must not reschedule itself
  });
  const asker = createAsker(() => publisher.schedule());

  function short(err: unknown): string {
    const text = err instanceof Error ? err.message : String(err);
    return text.replace(/\s+/g, " ").slice(0, MAX_ERROR);
  }

  function fail(err: unknown) {
    error = short(err);
    if (ctx) publisher.schedule();
  }

  const same = (a: ModelRef, b: ModelRef) => a.provider === b.provider && a.id === b.id;

  /** The models Ctrl+P cycles through: the scope, else every model with credentials. */
  function cycleModels(c: ExtensionContext) {
    const available = c.modelRegistry.getAvailable();
    const scope = scopeStore[SCOPE_KEY];
    const scoped = scope ? available.filter((m) => scope.some((s) => same(s, m))) : c.scopedModels.map((s) => s.model);
    return scoped.length ? scoped : available;
  }

  /**
   * The model the next prompt is billed on: a virtual model (Copilot Fusion, say) has no price of
   * its own and routes to the model that answered last, so its cache is that model's.
   */
  function pricedModel(c: ExtensionContext) {
    if (c.model?.api !== "pi-virtual") return c.model;
    const entries = c.sessionManager.getBranch();
    for (let i = entries.length - 1; i >= 0; i--) {
      const m = (entries[i] as any).type === "message" ? (entries[i] as any).message : null;
      if (m?.role === "assistant" && m.stopReason !== "error" && m.stopReason !== "aborted") return c.modelRegistry.find(m.provider, m.model);
    }
    return undefined;
  }

  function build() {
    const c = ctx!;
    const all = c.sessionManager.getEntries();
    if (all.length !== entries || stale) {
      entries = all.length;
      stale = false;
      // As Pi's session stats: messages, compactions, branch summaries and usage entries carry usage.
      const total = all.reduce((sum, entry: any) => sum + ((entry.type === "message" ? entry.message : entry).usage?.cost?.total ?? 0), 0);
      cost = Math.round(total * 1e4) / 1e4;
      const used = c.getContextUsage();
      context = { tokens: used?.tokens ?? null, window: used?.contextWindow ?? null };
    }
    return {
      v: 1,
      pid: process.pid,
      updated: 0,
      sessionFile: c.sessionManager.getSessionFile() ?? null,
      sessionId: c.sessionManager.getSessionId(),
      title: c.sessionManager.getSessionName() ?? null,
      cwd: c.cwd,
      status: asker.current() ? "asking" : compacting ? "compacting" : working ? "working" : "idle",
      entries,
      leaf: c.sessionManager.getLeafId() ?? null,
      model: c.model ? modelRef(c.model) : null,
      thinking: pi.getThinkingLevel(),
      models: cycleModels(c).map(modelRef),
      thinkingLevels: thinkingLevels(c.model),
      context,
      cache: coldCache(pricedModel(c), context.tokens, lastUsed, Date.now(), WARN_REBILL_USD),
      cost,
      git,
      usage,
      turn,
      tasks,
      stream: streaming ? { text: messageText(streaming.message), thinking: streaming.thinking } : null,
      ask: asker.current(),
      draft: c.ui.getEditorText(),
      pi: releaseState(),
      error,
    };
  }

  async function refreshGit(c: ExtensionContext) {
    try {
      const run = async (...args: string[]) => {
        const { stdout, code, killed } = await pi.exec("git", args, { cwd: c.cwd, timeout: 2000 });
        return code !== 0 || killed ? "" : stdout.trim();
      };
      const root = await run("rev-parse", "--show-toplevel");
      // A detached HEAD has no current branch: show its commit.
      git = root ? { root: basename(root), branch: (await run("branch", "--show-current")) || (await run("rev-parse", "--short", "HEAD")) } : null;
      if (ctx) publisher.schedule();
    } catch (err) {
      fail(err);
    }
  }

  async function run(command: Command, c: ExtensionContext) {
    switch (command.type) {
      case "prompt": {
        const text = typeof command.text === "string" ? command.text : "";
        const images = await loadImages(command.images);
        if (!text.trim() && !images.length) throw new Error("prompt: nothing to send");
        // deliverAs only matters while the agent works; slash commands, skills and templates expand as if typed.
        pi.sendUserMessage(images.length ? [{ type: "text", text }, ...images] : text, {
          deliverAs: "steer",
          expandPromptTemplates: true,
        });
        return;
      }
      case "abort":
        c.abort();
        return;
      case "quit":
        // As Pi's double Ctrl+C: out now, even mid-run (shutdown alone waits for idle).
        c.abort();
        c.shutdown();
        return;
      case "model": {
        const model = c.modelRegistry.find(String(command.provider), String(command.id));
        if (!model) throw new Error(`model: ${command.provider}/${command.id} not found`);
        if (!(await pi.setModel(model))) throw new Error(`model: no credentials for ${model.provider}`);
        return;
      }
      case "cycle": {
        const back = command.direction === "backward" ? -1 : 1;
        if (command.what === "thinking") {
          const levels = thinkingLevels(c.model);
          pi.setThinkingLevel(levels[(levels.indexOf(pi.getThinkingLevel()) + back + levels.length) % levels.length] as any);
          return;
        }
        if (command.what !== "model") throw new Error(`cycle: unknown ${command.what}`);
        const models = cycleModels(c);
        const at = c.model ? models.findIndex((m) => same(m, c.model!)) : -1;
        const next = models[(at + back + models.length) % models.length];
        if (!next || (c.model && same(next, c.model))) return;
        if (!(await pi.setModel(next))) throw new Error(`model: no credentials for ${next.provider}`);
        return;
      }
      case "scope": {
        if (!Array.isArray(command.models)) throw new Error("scope: models must be a list");
        const available = c.modelRegistry.getAvailable();
        const scope = available.filter((m) => (command.models as ModelRef[]).some((s) => same(s, m))).map(({ provider, id }) => ({ provider, id }));
        // As /scoped-models: none or every model means no scope.
        const all = !scope.length || scope.length === available.length;
        scopeStore[SCOPE_KEY] = all ? [] : scope;
        await saveScope(c.cwd, all ? undefined : scope.map((m) => `${m.provider}/${m.id}`));
        return;
      }
      case "thinking":
        if (!THINKING_LEVELS.includes(command.level as string)) throw new Error(`thinking: unknown level ${command.level}`);
        pi.setThinkingLevel(command.level as any);
        return;
      case "answer":
        asker.answer(command.id, command.value); // false for an id that already got its answer: nothing to do
        return;
      case "login": {
        if (loggingIn) throw new Error("login: a login is already running");
        if (asker.current()) throw new Error("login: answer the open question first");
        // shortcut: Pi gives extensions no login API, so this takes the runtime Pi's own /login uses from behind
        // ctx.modelRegistry (a private field); drop it once Pi exposes login to extensions.
        const runtime = (c.modelRegistry as any).runtime as LoginRuntime | undefined;
        if (typeof runtime?.login !== "function") throw new Error("login: this Pi has no login the chat can reach; run /login in Pi");
        const getDeviceId = await deviceId(c.cwd);
        const ask = (questions: Question[], signal?: AbortSignal) => asker.ask(c.ui, questions, signal);
        loggingIn = true;
        // Not awaited: the inbox must stay free for the answers to its questions.
        void runLogin(runtime, ask, typeof command.provider === "string" ? command.provider : "", getDeviceId)
          .then(async (name) => {
            if (name) await ask([{ question: `Logged in to ${name}`, context: "Its models are in the model picker.", options: [{ label: "OK" }], multi: false }]);
          })
          .catch(fail)
          .finally(() => {
            loggingIn = false;
          });
        return;
      }
      case "update": {
        const r = release();
        if (r.update?.status === "running") throw new Error("update: Pi is already updating");
        r.update = { status: "running" };
        // Not awaited: the inbox stays free while npm works.
        void io
          .update(pi.exec.bind(pi), r.version)
          .then((installed) => void (r.update = { status: "done", version: installed ?? r.latest }))
          .catch((err) => {
            r.update = null;
            fail(`update: ${short(err)}`);
          })
          .finally(() => ctx && publisher.schedule());
        return;
      }
      case "restart": {
        if (working || compacting || !c.isIdle()) throw new Error(`restart: wait, Pi is ${compacting ? "compacting" : "working"}`);
        const file = c.sessionManager.getSessionFile() ?? null;
        // Pi writes the session file with the first message: before it, there is nothing to resume.
        const command = relaunchCommand(file && existsSync(file) ? file : null);
        if (!command) throw new Error(`restart: cannot type the session path ${file}`);
        const cli = sendArgs(terminal, command)[0];
        const found = await pi.exec("sh", ["-c", `command -v ${cli}`], { timeout: 2000 });
        if (found.code !== 0) throw new Error(`restart: ${cli} is not on Pi's PATH`);
        io.relaunch(terminal, process.pid, command);
        c.shutdown();
        return;
      }
      case "draft":
        c.ui.setEditorText(typeof command.text === "string" ? command.text : "");
        return;
      case "session":
        if (working || compacting || !c.isIdle()) throw new Error(`session: wait, Pi is ${compacting ? "compacting" : "working"}`);
        if (command.action === "compact") {
          // ctx.compact() needs no command context; it reports through its callbacks.
          compacting = true;
          c.compact({
            customInstructions: typeof command.instructions === "string" && command.instructions.trim() ? command.instructions.trim() : undefined,
            onComplete: () => {
              compacting = false;
              if (ctx) publisher.schedule();
            },
            onError: (err) => {
              compacting = false;
              fail(err);
            },
          });
          return;
        }
        if (!["new", "resume", "tree", "fork", "reload"].includes(command.action as string)) throw new Error(`session: unknown action ${command.action}`);
        if (command.action === "resume" && !(typeof command.path === "string" && command.path.endsWith(".jsonl") && existsSync(command.path))) {
          throw new Error(`session: no session file ${command.path}`);
        }
        if ((command.action === "tree" || command.action === "fork") && !(typeof command.entryId === "string" && c.sessionManager.getEntry(command.entryId))) {
          throw new Error(`session: no entry ${command.entryId}`);
        }
        await new Promise<void>((resolve, reject) => {
          pending = { command, resolve, reject };
          pi.sendUserMessage(`/${SESSION_COMMAND}`, { expandPromptTemplates: true });
        });
        return;
      case "list":
        if (command.what === "sessions") {
          const sm = c.sessionManager;
          const items = sessionItems(await sessions(sm.getCwd(), sm.getSessionDir()), sm.getSessionFile());
          writeJsonAtomic(join(dir, "sessions.json"), { v: 1, at: Date.now(), items });
        } else if (command.what === "tree") {
          const sm = c.sessionManager;
          const leaf = sm.getLeafId();
          writeJsonAtomic(join(dir, "tree.json"), { v: 1, at: Date.now(), leaf, items: treeItems(sm.getTree(), leaf, c.cwd) });
        } else if (command.what === "models") {
          const available = c.modelRegistry.getAvailable();
          const scoped = cycleModels(c);
          const now = Date.now();
          const items = available.map((m) => ({
            ...modelRef(m),
            scoped: scoped.length < available.length && scoped.some((s) => same(s, m)),
            current: !!c.model && same(c.model, m),
            rebill: coldCache(m, context.tokens, lastUsed, now)?.usd ?? null,
          }));
          writeJsonAtomic(join(dir, "models.json"), { v: 1, at: Date.now(), items });
        } else {
          throw new Error(`list: unknown list ${command.what}`);
        }
        return;
      default:
        throw new Error(`unknown command type ${command.type}`);
    }
  }

  /** Runs a session command with the command context only SESSION_COMMAND gets. */
  async function sessionCommand(command: Command, c: ExtensionCommandContext) {
    const cancelled = (result: { cancelled: boolean }) => {
      if (result.cancelled) throw new Error(`session: ${command.action} was cancelled`);
    };
    switch (command.action) {
      case "reload":
        // As /reload: this instance shuts down and the reloaded one takes over state.json.
        await c.reload();
        return;
      case "new":
        return cancelled(await c.newSession());
      case "resume":
        return cancelled(await c.switchSession(command.path as string));
      case "fork":
        // As /fork, but keeping the entry itself: the new session ends with that reply.
        return cancelled(await c.fork(command.entryId as string, { position: "at" }));
      case "tree": {
        const id = command.entryId as string;
        if (id === c.sessionManager.getLeafId()) return; // already there, as in /tree
        const summarize = command.summarize === true;
        if (summarize) compacting = true;
        try {
          return cancelled(await c.navigateTree(id, { summarize }));
        } finally {
          compacting = false;
        }
      }
    }
  }

  /** Runs the inbox one command at a time; a scan asked for meanwhile runs right after. */
  async function scan() {
    if (scanning) {
      rescan = true;
      return;
    }
    scanning = true;
    try {
      do {
        rescan = false;
        const { commands, errors } = await takeInbox(inboxDir);
        errors.forEach(fail);
        for (const command of commands) {
          if (!ctx) return;
          try {
            await run(command, ctx);
            if (!ctx) return; // the session was replaced: the new instance publishes
            error = null;
            publisher.schedule();
          } catch (err) {
            fail(err);
          }
        }
      } while (rescan);
    } catch (err) {
      fail(err);
    } finally {
      scanning = false;
    }
  }

  function registerAskTool() {
    if (toolRegistered) return;
    toolRegistered = true;
    pi.registerTool({
      name: "ask_user",
      label: "Ask user",
      description:
        `Ask the user 1 to ${MAX_QUESTIONS} questions and wait for their answers. Ask related questions together in one call rather than one after the other. Give each question 2 to 6 short, distinct options, each with a description when the label alone does not explain the trade-off; mark the one you would pick as recommended. Put what the user needs to decide (a short summary, a snippet to compare) in context. The user can also answer in their own words or add a comment to their choice. Set multi to let them choose several. Returns, per question, the chosen labels and the user's words.`,
      promptSnippet: "Ask the user a question with options when a decision is theirs to make",
      promptGuidelines: [
        "Use ask_user only for a real decision that belongs to the user and blocks the work: a choice between approaches with different trade-offs, a requirement you cannot infer, or a risky or irreversible action. Do not use ask_user for what the code or the conversation already answers, for routine confirmation, or to ask whether to continue; take the sensible default and say what you assumed.",
      ],
      // Plain JSON Schema: keeps this file free of runtime imports from pi.
      parameters: {
        type: "object",
        properties: {
          questions: {
            type: "array",
            minItems: 1,
            maxItems: MAX_QUESTIONS,
            description: `1 to ${MAX_QUESTIONS} independent questions, shown together`,
            items: {
              type: "object",
              properties: {
                question: { type: "string", description: "The question, in one or two sentences" },
                context: { type: "string", description: "Optional markdown shown under the question: what the user needs to decide" },
                options: {
                  type: "array",
                  description: "The choices, 2 to 6. Do not add an 'other' option: the user can always type an answer",
                  items: {
                    type: "object",
                    properties: {
                      label: { type: "string", description: "Short name of the choice" },
                      description: { type: "string", description: "What choosing it means" },
                      recommended: { type: "boolean", description: "The option you would pick; at most one per question" },
                    },
                    required: ["label"],
                  },
                },
                multi: { type: "boolean", description: "Let the user choose several options. Default: false" },
              },
              required: ["question", "options"],
            },
          },
        },
        required: ["questions"],
      } as any,
      executionMode: "sequential",
      async execute(_toolCallId, params: { questions?: unknown }, signal, _onUpdate, c) {
        try {
          const questions = readQuestions(params);
          const answer = await asker.ask(c.ui, questions, signal);
          return { content: [{ type: "text", text: describeAnswer(questions, answer) }], details: { answers: answer ?? null } };
        } catch (err) {
          fail(err);
          throw err;
        }
      },
    });
  }

  function stop() {
    watcher?.close();
    watcher = undefined;
    if (tick) clearInterval(tick);
    tick = undefined;
    offInput?.();
    offInput = undefined;
    publisher.stop();
  }

  /** Registers a handler that cannot throw into pi; each handled event schedules a state write. */
  function on(event: string, handler: (event: any, c: ExtensionContext) => unknown = () => {}) {
    (pi.on as any)(event, async (e: any, c: ExtensionContext) => {
      try {
        if (event === "session_start" ? !c.hasUI : !ctx) return;
        ctx = c;
        await handler(e, c);
        if (ctx) publisher.schedule();
      } catch (err) {
        fail(err);
      }
    });
  }

  pi.registerCommand(SESSION_COMMAND, {
    description: "Internal to herdr-chat: runs the Herdr app's session commands. Does nothing when typed",
    handler: async (_args, c) => {
      const job = pending;
      pending = undefined;
      if (!job) return;
      try {
        await sessionCommand(job.command, c);
        job.resolve();
      } catch (err) {
        job.reject(err);
      }
    },
  });

  pi.events.on(USAGE_EVENT, (data) => {
    if (!Array.isArray(data)) return;
    usage = data
      .filter((item) => typeof item?.key === "string" && typeof item?.text === "string")
      .map(({ key, text, label, percent, resets, detail, tone, note, noteTone }): UsageEntry => ({
        key,
        text,
        ...(typeof label === "string" && { label }),
        ...(Number.isFinite(percent) && { percent }),
        ...(typeof resets === "string" && { resets }),
        ...(typeof detail === "string" && { detail }),
        ...(typeof tone === "string" && { tone }),
        ...(typeof note === "string" && { note }),
        ...(typeof noteTone === "string" && { noteTone }),
      }));
    if (ctx) publisher.schedule();
  });

  // A Fusion review runs between Pi's turns, with no tool call to show it: it becomes a step of the turn.
  pi.events.on(FUSION_PHASE_EVENT, (data) => {
    const d = data as { id?: unknown; label?: unknown; model?: unknown; startedAt?: unknown; endedAt?: unknown; ok?: unknown } | undefined;
    if (!turn || typeof d?.id !== "string") return;
    const found = turn.steps.find((s) => s.id === d.id);
    if (found) {
      found.endedAt = typeof d.endedAt === "number" ? d.endedAt : Date.now();
      found.ok = d.ok !== false;
    } else {
      turn.steps.push({ id: d.id, kind: "other", name: "Fusion", label: `${d.label} by ${d.model}`, startedAt: typeof d.startedAt === "number" ? d.startedAt : Date.now(), endedAt: null });
    }
    if (ctx) publisher.schedule();
  });

  pi.events.on(TASKS_EVENT, (data) => {
    tasks = parseTasks(data);
    if (ctx) publisher.schedule();
  });

  on("session_start", async (event, c) => {
    stop();
    const last = lastStore[LAST_KEY];
    if (event?.reason === "new" && last) {
      const model = last.model && c.modelRegistry.find(last.model.provider, last.model.id);
      if (model && !(c.model && same(c.model, model))) await pi.setModel(model);
      if (last.thinking) pi.setThinkingLevel(last.thinking as any);
    }
    mkdirSync(inboxDir, { recursive: true, mode: 0o700 });
    lastUsed = lastReplies(c.sessionManager.getEntries());
    working = !c.isIdle(); // a reload can land in the middle of a run
    turn = working ? { startedAt: Date.now(), endedAt: null, steps: [] } : null;
    registerAskTool();
    writeJsonAtomic(join(dir, "commands.json"), {
      v: 1,
      commands: pi.getCommands().filter((command) => command.name !== SESSION_COMMAND).map((command) => ({
        name: command.name,
        description: command.description ?? "",
        kind: COMMAND_KINDS[command.source] ?? "command",
      })),
    });

    // The tick picks up what no event announces (a typed draft, entries added by other extensions)
    // and covers an inbox watcher that failed or missed a file.
    tick = setInterval(() => {
      checkLatest(io.latest, () => ctx && publisher.schedule());
      void scan();
      publisher.schedule();
    }, TICK_MS);
    tick.unref?.();
    try {
      watcher = watch(inboxDir, () => void scan());
      watcher.on("error", () => undefined);
    } catch {
      // the tick still scans
    }
    offInput = c.ui.onTerminalInput(() => {
      publisher.schedule(); // runs after pi handled the key, so the draft is current
      return undefined;
    });
    void refreshGit(c);
    void scan();
    writeJsonAtomic(join(dir, "info.json"), resourceInfo(pi, c));
    release().version ??= await piVersion();
    checkLatest(io.latest, () => ctx && publisher.schedule());
  });

  on("session_shutdown", () => {
    stop();
    ctx = undefined;
  });

  on("agent_start", () => {
    working = true;
    // A retry starts the agent again without settling: same turn.
    if (!turn || turn.endedAt !== null) turn = { startedAt: Date.now(), endedAt: null, steps: [] };
  });

  on("agent_settled", (_event, c) => {
    if (!c.isIdle()) return;
    const now = Date.now();
    working = false;
    streaming = null;
    if (turn && turn.endedAt === null) {
      turn.endedAt = now;
      for (const step of turn.steps) {
        if (step.endedAt !== null) continue;
        step.endedAt = now;
        step.ok = false;
      }
    }
    void refreshGit(c);
  });

  on("tool_execution_start", (event, c) => {
    if (event.parentToolCallId) return; // calls made by another tool are not in the transcript
    turn ??= { startedAt: Date.now(), endedAt: null, steps: [] };
    turn.steps.push({
      id: event.toolCallId,
      kind: stepKind(event.toolName),
      name: event.toolName,
      label: stepLabel(event.args, c.cwd),
      startedAt: Date.now(),
      endedAt: null,
    });
  });

  on("tool_execution_end", (event, c) => {
    const step = turn?.steps.findLast((s) => s.id === event.toolCallId);
    if (!step) return;
    step.endedAt = Date.now();
    step.ok = !event.isError;
    if (step.kind === "run") void refreshGit(c); // a command may have switched branch
  });

  on("message_start", (event) => {
    if (event.message?.role === "assistant") streaming = { message: event.message, thinking: false };
  });

  on("message_update", (event) => {
    if (event.message?.role !== "assistant") return;
    const type = event.assistantMessageEvent?.type;
    streaming = { message: event.message, thinking: type === "thinking_start" || type === "thinking_delta" };
  });

  on("message_end", (event) => {
    if (event.message?.role !== "assistant") return;
    streaming = null;
    const { provider, model: id } = event.message;
    if (typeof provider === "string" && typeof id === "string") lastUsed.set(modelKey({ provider, id }), Date.now());
  });

  // A refresh keeps the cache alive as a reply does.
  on("cache_warming_decision", (event, c) => {
    if (event.action === "warm" && c.model) lastUsed.set(modelKey(c.model), Date.now());
  });

  // Automatic compactions too; the manual ones of the inbox set the flag earlier.
  on("session_before_compact", () => void (compacting = true));
  on("session_compact", () => void (compacting = false));
  on("session_compact_failed", () => void (compacting = false));

  // The branch moved: the last turn may be on the branch left, and context and cost change.
  on("session_tree", () => {
    stale = true;
    if (!working) turn = null;
  });

  // Nothing to track, but the state they change should go out at once.
  on("model_select", (event) => {
    if (event.model) lastStore[LAST_KEY] = { ...lastStore[LAST_KEY], model: { provider: event.model.provider, id: event.model.id } };
  });
  on("thinking_level_select", (event) => {
    if (event.level) lastStore[LAST_KEY] = { ...lastStore[LAST_KEY], thinking: event.level };
  });

  for (const event of ["turn_end", "session_info_changed"]) {
    on(event);
  }
}
