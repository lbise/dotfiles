import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import wake from "../index.ts";

const control = fileURLToPath(new URL("../../../../../.agents/skills/factory/control.py", import.meta.url));
const respond = fileURLToPath(new URL("../../../../../../scripts/factory-respond", import.meta.url));

function project(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "factory-wake-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  git("init", "-q", "-b", "main");
  writeFileSync(join(cwd, ".gitignore"), "/.factory/\n");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=t@example.invalid", "commit", "--no-gpg-sign", "-qm", "base");
  function ctl(args: string[], owner = "control", input = "") {
    return JSON.parse(execFileSync("python3", [control, ...args], {
      cwd, env: { ...process.env, PI_SESSION_ID: owner }, input, encoding: "utf8", stdio: "pipe",
    }));
  }
  ctl(["init", "2", "2", "work"]);
  function queue(key = "1", owner = "control") {
    ctl(["reserve", key, "pilot-standard"], owner);
    ctl(["blocked", key, "need evidence"], owner);
    const state = ctl(["publish", key], owner, JSON.stringify({
      kind: "evidence", reason: "Check", next: "Assess", instructions: "Test",
    }));
    const requestId = state.inbox[key].requestId;
    const input = JSON.stringify({ runId: state.runId, requestId, ticket: key, note: "untrusted private text" });
    execFileSync(respond, [], { cwd, input });
    return requestId;
  }
  return { cwd, ctl, queue };
}

type Entry = { type: string; customType?: string; data?: unknown; details?: unknown; message?: unknown };
function session(t: TestContext, cwd: string, entries: Entry[] = []) {
  const messages: { customType: string; content: string; options: unknown; details: unknown }[] = [];
  const handlers: Record<string, (event: unknown, context: ExtensionContext) => void> = {};
  let command: (args: string, ctx: ExtensionContext) => Promise<void>;
  const identity = { owner: "control", file: join(cwd, "session"), trusted: true, busy: false, child: false };
  const ctx = {
    cwd, mode: "rpc", hasUI: true, ui: { notify() {} },
    isProjectTrusted: () => identity.trusted, isIdle: () => !identity.busy,
    sessionManager: {
      getSessionFile: () => identity.file, getSessionId: () => identity.owner,
      getHeader: () => identity.child ? { parentSession: "parent" } : {},
      getEntries: () => entries, getBranch: () => entries,
    },
  } as unknown as ExtensionContext;
  wake({
    on(name: string, handler: typeof handlers[string]) { handlers[name] = handler; },
    registerCommand(name: string, spec: { handler: typeof command }) {
      assert.equal(name, "factory-wake");
      command = spec.handler;
    },
    appendEntry(customType: string, data: unknown) { entries.push({ type: "custom", customType, data }); },
    sendMessage(message: typeof messages[number], options: unknown) {
      messages.push({ ...message, options });
      if (!identity.busy) entries.push({ type: "custom_message", ...message },
        { type: "message", message: { role: "assistant", stopReason: "stop" } });
    },
  } as unknown as ExtensionAPI);
  const start = () => handlers.session_start({}, ctx);
  const stop = () => handlers.session_shutdown({}, ctx);
  const enroll = (args = "on") => command(args, ctx);
  t.after(stop);
  return { identity, start, stop, enroll, messages, entries };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 80 && !check(); i++) await sleep(50);
  assert.ok(check(), "expected notification");
}

test("only explicit enrollment wakes idle Control; coalesces IDs, not evidence or authority", async t => {
  const p = project(t);
  const s = session(t, p.cwd);
  s.start();
  const ids = [p.queue(), p.queue("2")];
  await sleep(350);
  assert.equal(s.messages.length, 0);
  await s.enroll();
  await until(() => s.messages.length === 1);
  const [message] = s.messages;
  assert.equal(message.customType, "factory-replies");
  assert.deepEqual(message.options, { deliverAs: "followUp", triggerTurn: true });
  for (const id of ids) assert.ok(message.content.includes(id));
  assert.ok(!JSON.stringify(message).includes("untrusted private text"));
  assert.deepEqual(p.ctl(["wake"]).queued, ids);
  p.ctl(["progress", "1", "waiting", "Still waiting"]);
  await sleep(1300);
  assert.equal(s.messages.length, 1);
  s.stop();
  const reload = session(t, p.cwd, s.entries);
  reload.start();
  await sleep(500);
  assert.equal(reload.messages.length, 0);
});

test("busy follow-up lost before delivery gets one recovery, never an acknowledgement", async t => {
  const p = project(t);
  const busy = session(t, p.cwd);
  busy.identity.busy = true;
  await busy.enroll();
  await sleep(450); // Initial reconciliation sees an empty inbox.
  const id = p.queue();
  await until(() => busy.messages.length === 1);
  assert.deepEqual(busy.messages[0].options, { deliverAs: "followUp", triggerTurn: true });
  busy.stop();
  const retry = session(t, p.cwd, busy.entries);
  retry.identity.busy = true;
  retry.start();
  await until(() => retry.messages.length === 1);
  retry.stop();
  const again = session(t, p.cwd, retry.entries);
  again.start();
  await sleep(500);
  assert.equal(again.messages.length, 0);
  assert.deepEqual(p.ctl(["wake"]).queued, [id]);
});

test("offline delivery is scoped to the enrolled session, checkout, trust and run", async t => {
  const p = project(t);
  const s = session(t, p.cwd);
  await s.enroll();
  s.stop();
  const id = p.queue();
  const others = [{ owner: "other" }, { file: "copied" }, { file: "" }, { child: true }, { trusted: false }]
    .map(change => {
      const other = session(t, p.cwd, s.entries);
      Object.assign(other.identity, change);
      other.start();
      return other;
    });
  const back = session(t, p.cwd, s.entries);
  back.start();
  await until(() => back.messages.length === 1);
  p.ctl(["ack", id]);
  back.stop();
  const next = session(t, p.cwd, s.entries);
  next.start();
  await sleep(500);
  for (const other of [...others, s, next]) assert.deepEqual(other.messages, []);
  assert.equal(p.ctl(["pending"])[0].reply.state, "received");
});

test("a new run in the same session requires new enrollment", async t => {
  const p = project(t);
  const s = session(t, p.cwd);
  await s.enroll();
  s.stop();
  p.ctl(["init", "1", "1", "new run"]);
  p.queue();
  s.start();
  await sleep(500);
  assert.deepEqual(s.messages, []);
  await s.enroll();
  await until(() => s.messages.length === 1);
});

test("takeover, disable and shutdown prevent further delivery", async t => {
  const p = project(t);
  const old = session(t, p.cwd);
  await old.enroll();
  p.ctl(["takeover", "control"], "next");
  const next = session(t, p.cwd);
  next.identity.owner = "next";
  await next.enroll();
  await next.enroll("off");
  next.start();
  p.queue("1", "next");
  await sleep(1300);
  assert.deepEqual(old.messages, []);
  assert.deepEqual(next.messages, []);
});
