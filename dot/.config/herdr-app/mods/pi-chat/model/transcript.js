// Pi's session file (JSONL, see Pi's docs/session-format.md) as a list of turns.
//
// Lines are fed as they arrive. Each one is parsed once and reduced to the little
// the chat shows (no image data, thinking and tool output cut short); a line that
// continues the active branch is folded into the last turn, and only a line that
// starts or switches a branch makes the turns be rebuilt from the kept entries.

import { DETAIL_MAX, clip, fileChange, stepDetail, stepKind, stepLabel, writeDiff } from "./tools.js";

/**
 * @typedef {object} ImageRef An image of a user message, without its data.
 * @property {string} entryId The session entry that holds it.
 * @property {number} index Its place in that message's `content` array.
 * @property {string} mimeType
 * @property {number} bytes Approximate size of the decoded image.
 *
 * @typedef {object} UserMessage
 * @property {string} text
 * @property {string|null} skill Name of the skill the message invoked (`/skill:name`); `text` is then what followed it.
 * @property {ImageRef[]} images
 * @property {boolean} [dismissed] Not a message: the user dismissed an ask_user call (`text` is "").
 *
 * @typedef {object} ChangedFile
 * @property {string} path
 * @property {number} added Lines added.
 * @property {number} removed Lines removed.
 * @property {string[]} [steps] In a turn's `files`: the ids of the steps that changed it, in order.
 *
 * @typedef {object} Step One tool call.
 * @property {string} id The tool call id: the same in state.json and in the session file.
 * @property {import("./tools.js").StepKind} kind
 * @property {string} name The tool's name.
 * @property {string} label One line, at most 200 characters.
 * @property {boolean} [ok] Absent while the tool runs; false when it failed or never finished.
 * @property {number} [durationMs] When known.
 * @property {number} [startedAt] Epoch ms on the agent's machine; only on a step still running.
 * @property {string} result The tool's text output, at most 50,000 characters.
 * @property {ChangedFile} [change] What an edit or write call changes.
 * @property {{ text: string, language: string }} [detail] The command or code in full, when the label cuts it.
 * @property {string} [diff] An edit's or write's change as Pi shows it: one line per
 *   line of the file, `+`, `-` or a space, the line number, a space, the text;
 *   a line of spaces and `...` where unchanged lines are left out.
 * @property {string} [image] A read that gave the model an image: the file's absolute path on Pi's machine.
 * @property {string} [readPath] A read call's file, absolute; becomes `image` when the result holds one.
 * @property {TaskRef} [task] A delegate call's subagent, from its result.
 * @property {AskQuestion[]} [ask] An ask_user call's questions.
 *
 * @typedef {object} AskQuestion
 * @property {string} question
 * @property {string} context Markdown, "" when none.
 * @property {Array<{ label: string, description: string, recommended: boolean }>} options
 *
 * @typedef {{ selected: string[], text: string }} AskReply One question's answer: the labels chosen and the user's own words.
 *
 * @typedef {object} TaskRef A subagent of the delegate extension, as its tool result or completion message names it.
 * @property {string} sessionPath Its session file.
 * @property {string} title
 * @property {string} agent
 * @property {string} status "running" (a background start), "completed", "failed", "aborted" or "interrupted".
 * @property {string|null} taskId
 *
 * @typedef {object} Narration Assistant text written before the turn's last tool call, or its thinking.
 * @property {string} key
 * @property {string} text Markdown.
 * @property {number} beforeStep Index in `steps` of the step it precedes.
 * @property {boolean} [thought] Thinking, not text.
 *
 * @typedef {object} Note Something that is neither the user nor the assistant.
 * @property {string} key
 * @property {"compaction"|"branch"|"custom"|"bash"|"fusion"} kind Context compacted (text: the summary), summary of a branch left behind, a message shown by an extension, a command the user ran with `!`, a Copilot Fusion card (`card`).
 * @property {string} title The extension's `customType`, or the command; else "".
 * @property {string} text At most 2000 characters.
 * @property {number} beforeStep Index in `steps` of the step it precedes.
 * @property {TaskRef} [task] A delegate completion's subagent.
 * @property {FusionCard} [card] A Copilot Fusion card: the copilot-fusion extension's `Card`
 *   (`route`: Standard's model and why; `plan`: High/Max's workflow and steps; `review`: a review step's verdict).
 *
 * @typedef {{ kind: string, level: string, [field: string]: any }} FusionCard
 * @typedef {{ level: string, model: string, phase: string, effort?: string, pattern?: string }} FusionTag Which Copilot Fusion step wrote a reply.
 *
 * @typedef {object} CacheEvent What the provider's prompt cache cost on top of the replies: a reply
 *   that sent again what the cache had lost (Pi's "Cache miss" notice), or Pi's refreshes keeping it warm.
 * @property {string} key
 * @property {"miss"|"warm"} kind
 * @property {number} tokens Miss: tokens billed again. Warm: the context kept.
 * @property {number} usd Miss: paid over the cache-read price. Warm: what the refreshes cost.
 * @property {string} provider
 * @property {number} [idleMs] Miss: since the request before it.
 * @property {boolean} [modelChanged] Miss: that request used another model.
 * @property {boolean} [during] Miss: not on the turn's first reply (a long tool run, say), so Pi was not idle.
 * @property {number} [count] Warm: refreshes in a row.
 *
 * @typedef {object} Prompt A request's prompt as billed, for cache misses.
 * @property {number} tokens input + cache read + cache write.
 * @property {number} read Tokens read from the cache.
 * @property {number} written Tokens written to the cache.
 * @property {number} paidUsd USD of the input and cache-write tokens.
 * @property {number} readUsd USD of the cache reads.
 * @property {number} totalUsd
 * @property {string} provider
 * @property {string} model `provider/id`.
 * @property {number|null} at When it was sent, epoch ms.
 *
 * @typedef {object} Turn From one user message to the next.
 * @property {string} key Stable for the life of the turn; use it as the list key.
 * @property {UserMessage|null} user Null when the turn was not opened by the user: an extension's message, or history that starts mid-turn.
 *   An answer to ask_user opens a turn too: the user's choices and words as the message; the asking turn's
 *   `answer` is then the questions, after the text of the message that asked.
 * @property {Step[]} steps
 * @property {Narration[]} narration
 * @property {Note[]} notes
 * @property {CacheEvent[]} cache Misses its replies paid, then the refreshes while it was the last turn.
 * @property {string} answer The assistant's text after the last tool call, as markdown.
 * @property {ChangedFile[]} files Files changed by the edit and write calls that succeeded.
 * @property {number|null} startedAt Epoch ms on the agent's machine.
 * @property {number|null} endedAt Null while the turn is live.
 * @property {number|null} durationMs
 * @property {{ provider: string, id: string }|null} model The model that wrote the last reply.
 * @property {FusionTag|null} [fusion] The Copilot Fusion step that wrote the last reply, when Fusion ran it.
 * @property {number} cost USD of the turn's replies, as their usage reports it.
 * @property {string|null} lastId Entry id of the turn's last reply.
 * @property {string|null} error Set when the turn ended in an error.
 * @property {boolean} aborted
 * @property {boolean} done The assistant's last message ended its reply (it asked for no tool).
 * @property {boolean} [live] The turn is running now. Set by mergeLive.
 * @property {boolean} [thinking] The model is thinking. Set by mergeLive.
 *
 * @typedef {{ type: "step", key: string, step: Step } | { type: "text", key: string, text: string, thought?: boolean } | { type: "note", key: string, note: Note }} TrailRow
 *
 * @typedef {object} Transcript
 * @property {{ id: string, cwd: string, parentSession: string|null }|null} header
 * @property {string|null} cwd Paths inside it are shown relative to it.
 * @property {Turn[]} turns The active branch. Read only: appendLines changes it in place.
 * @property {number} rev Goes up whenever `turns` changed.
 * @property {number} skipped Lines that were not session entries.
 * @property {Map<string, { step: Step, turn: Turn }>} steps The active branch's steps by id.
 * @property {Map<string, Entry>} entries Internal: every entry read, on any branch.
 * @property {string|null} leaf Internal: the tip of the active branch: the last entry in the file, or where Pi moved in its tree.
 * @property {number|null} lastAt Internal: when the last entry read was written.
 * @property {number} rebuilds Times the turns were rebuilt for another branch.
 * @property {Turn|null} current Internal: the turn that takes what comes next.
 * @property {Step[]} unresolved Internal: steps of the last assistant message that have no result yet.
 * @property {Array<{ key: string, text: string }>} pending Internal: assistant text that is the answer unless a tool call follows.
 * @property {Map<string, string>} keys Internal: entry id to turn key, where the key is not the entry id.
 * @property {string|null} reserved Internal: the key promised to the next turn (see mergeLive).
 * @property {{ step: Step, turn: Turn, entry: Entry }|null} asked Internal: an answered ask_user call whose message still has steps running.
 * @property {{ tokens: number, model: string, at: number|null, cached: boolean, readRate: number }|null} prev Internal: the last
 *   request on the branch (reply or cache refresh), as Pi's cache-miss notice compares with it; null after a compaction.
 *
 * @typedef {object} Entry One line of the file, reduced to what the chat keeps.
 * @property {string} id
 * @property {string|null} parentId
 * @property {number|null} at When it was written, epoch ms.
 * @property {"skip"|"user"|"assistant"|"result"|"note"|"warm"} kind `warm`: one of Pi's cache-warming refreshes.
 * @property {UserMessage} [user]
 * @property {Array<{ key: string, text: string, thought?: boolean } | { call: Omit<Step, "result"> }>} [parts] Assistant: text and tool calls, in order.
 * @property {string} [stop] Assistant: the stop reason.
 * @property {string|null} [error] Assistant.
 * @property {Turn["model"]} [model] Assistant.
 * @property {number} [cost] Assistant: USD.
 * @property {Prompt} [prompt] Assistant and warm.
 * @property {string} [callId] Result.
 * @property {boolean} [ok] Result.
 * @property {number} [durationMs] Result.
 * @property {Note["kind"]} [note] Note.
 * @property {string} [title] Note.
 * @property {boolean} [hidden] Note: the extension asked for it not to be shown.
 * @property {string} [text] Result and note.
 * @property {string} [diff] Result: an edit's diff.
 * @property {boolean} [image] Result: it holds an image.
 * @property {TaskRef} [task] Result of a delegate call, or its completion note.
 * @property {FusionCard} [card] Note: a Copilot Fusion card.
 * @property {FusionTag|null} [fusion] Assistant.
 * @property {AskReply[]} [replies] Result of an ask_user call the user answered.
 * @property {boolean} [dismissed] Result of an ask_user call the user dismissed.
 */

const TEXT_MAX = 2000;
const SKILL = /^<skill name="([^"]+)" location="[^"]+">\n[\s\S]*?\n<\/skill>(?:\n\n([\s\S]+))?$/;

/**
 * A message as the user typed it: `/skill:name rest` for one Pi expanded into the skill's body (as
 * Pi's draft holds it after a tree move), else the text unchanged.
 * @param {string} text
 */
export function typedText(text) {
  const skill = SKILL.exec(text);
  const rest = skill && skill[2] ? skill[2].trim() : "";
  return skill ? `/skill:${skill[1]}${rest ? ` ${rest}` : ""}` : text;
}

const TYPED_SKILL = /^\/skill:(\S+)(?:\s+([\s\S]*))?$/;

/**
 * A message as typed, split as the conversation holds it: `/skill:name rest` is skill `name` and text `rest`.
 * @param {string} text
 * @returns {{ skill: string|null, text: string }}
 */
export function splitSkill(text) {
  const skill = TYPED_SKILL.exec(text);
  return skill ? { skill: skill[1], text: (skill[2] || "").trim() } : { skill: null, text };
}

/**
 * @param {string|null} [cwd] Pi's working directory, in case the file's first line (which names it) is not read.
 * @returns {Transcript}
 */
export function createTranscript(cwd) {
  return {
    header: null,
    cwd: cwd || null,
    turns: [],
    rev: 0,
    skipped: 0,
    steps: new Map(),
    entries: new Map(),
    leaf: null,
    lastAt: null,
    rebuilds: 0,
    current: null,
    unresolved: [],
    pending: [],
    keys: new Map(),
    reserved: null,
    asked: null,
    prev: null,
  };
}

/**
 * Feeds complete lines of the session file, in file order.
 * @param {Transcript} transcript
 * @param {string[]} lines
 */
export function appendLines(transcript, lines) {
  let changed = false;
  for (const line of lines) {
    if (!line) continue;
    let raw;
    try {
      raw = JSON.parse(line);
    } catch {
      raw = null;
    }
    if (raw && raw.type === "session") {
      transcript.header = { id: raw.id, cwd: raw.cwd, parentSession: raw.parentSession || null };
      if (typeof raw.cwd === "string") transcript.cwd = raw.cwd;
      continue;
    }
    if (!raw || typeof raw.id !== "string" || typeof raw.type !== "string") {
      transcript.skipped++;
      continue;
    }
    if (transcript.entries.has(raw.id)) continue; // fed twice
    const entry = reduce(raw, transcript.cwd);
    const continues = transcript.leaf === null || entry.parentId === transcript.leaf;
    transcript.entries.set(entry.id, entry);
    transcript.leaf = entry.id;
    transcript.lastAt = entry.at;
    if (continues) fold(transcript, entry);
    else rebuild(transcript);
    changed = true;
  }
  if (changed) transcript.rev++;
}

/**
 * Makes `id` the tip of the active branch: Pi moved in its tree without writing
 * an entry. Null is the empty conversation (before the first message).
 * @param {Transcript} transcript
 * @param {string|null} id
 * @returns {boolean} False when that entry has not been read.
 */
export function moveLeaf(transcript, id) {
  if (id === transcript.leaf) return true;
  if (id !== null && !transcript.entries.has(id)) return false;
  transcript.leaf = id;
  rebuild(transcript);
  transcript.rev++;
  return true;
}

/**
 * A turn's steps, narration and notes in the order they happened, for the opened
 * view. Use `key` as the list key.
 * @param {Turn} turn
 * @returns {TrailRow[]}
 */
export function trail(turn) {
  /** @type {TrailRow[]} */
  const rows = [];
  let n = 0;
  let t = 0;
  for (let i = 0; i <= turn.steps.length; i++) {
    // Notes first: narration is set down together with the tool call it precedes,
    // so a note recorded at the same place came before that message.
    for (; n < turn.notes.length && turn.notes[n].beforeStep <= i; n++) {
      if (turn.notes[n].kind === "fusion") continue; // drawn as cards around the work line
      rows.push({ type: "note", key: turn.notes[n].key, note: turn.notes[n] });
    }
    for (; t < turn.narration.length && turn.narration[t].beforeStep <= i; t++) {
      const { key, text, thought } = turn.narration[t];
      rows.push(thought ? { type: "text", key, text, thought } : { type: "text", key, text });
    }
    if (i < turn.steps.length) rows.push({ type: "step", key: turn.steps[i].id, step: turn.steps[i] });
  }
  return rows;
}

/**
 * An empty turn.
 * @param {string} key
 * @param {UserMessage|null} user
 * @returns {Turn}
 */
export function newTurn(key, user) {
  return {
    key,
    user,
    steps: [],
    narration: [],
    notes: [],
    cache: [],
    answer: "",
    files: [],
    startedAt: null,
    endedAt: null,
    durationMs: null,
    model: null,
    fusion: null,
    cost: 0,
    lastId: null,
    error: null,
    aborted: false,
    done: false,
  };
}

// ---- one line of the file, reduced to what the chat keeps ----

/**
 * @param {any} raw A parsed line.
 * @param {string|null} cwd
 * @returns {Entry}
 */
function reduce(raw, cwd) {
  /** @type {Entry} */
  const entry = { id: raw.id, parentId: typeof raw.parentId === "string" ? raw.parentId : null, at: null, kind: "skip" };
  const message = raw.type === "message" && raw.message && typeof raw.message === "object" ? raw.message : null;
  // The entry's time is when it was written; a message's own time is when it began.
  const at = Date.parse(raw.timestamp);
  entry.at = Number.isFinite(at) ? at : message && Number.isFinite(message.timestamp) ? message.timestamp : null;

  if (message) reduceMessage(entry, message, cwd);
  else if (raw.type === "compaction") note(entry, "compaction", "", raw.summary);
  else if (raw.type === "branch_summary") note(entry, "branch", "", raw.summary);
  else if (raw.type === "custom_message") {
    note(entry, "custom", String(raw.customType || ""), blocksText(raw.content));
    entry.hidden = raw.display !== true;
    if (raw.customType === "delegate-completion") taskRef(entry, raw.details);
  } else if (raw.type === "custom" && raw.customType === "copilot-fusion" && raw.data && typeof raw.data.kind === "string") {
    note(entry, "fusion", "", "");
    entry.card = raw.data;
  } else if (raw.type === "usage" && raw.kind === "cache_warm") {
    entry.kind = "warm";
    entry.prompt = prompt(raw.usage, raw.provider, raw.model, entry.at);
  }
  // The rest (model and thinking changes, labels, usage, extension state, context
  // edits, session info) shows nowhere in the conversation, but stays a tree node.
  return entry;
}

/**
 * @param {Entry} entry
 * @param {Note["kind"]} kind
 * @param {string} title
 * @param {unknown} text
 */
function note(entry, kind, title, text) {
  entry.kind = "note";
  entry.note = kind;
  entry.title = clip(title, 200);
  entry.text = clip(typeof text === "string" ? text : "", TEXT_MAX);
}

/**
 * @param {Entry} entry
 * @param {any} message Pi's AgentMessage.
 * @param {string|null} cwd
 */
function reduceMessage(entry, message, cwd) {
  const content = Array.isArray(message.content) ? message.content : [];
  if (message.role === "user") {
    entry.kind = "user";
    const text = blocksText(message.content, Infinity, "");
    // Pi expands "/skill:name rest" into the skill's whole body followed by the rest.
    const skill = SKILL.exec(text);
    entry.user = { text: skill ? (skill[2] || "").trim() : text, skill: skill ? skill[1] : null, images: [] };
    content.forEach((/** @type {any} */ block, /** @type {number} */ index) => {
      if (!block || block.type !== "image") return;
      const data = typeof block.data === "string" ? block.data.length : 0;
      entry.user.images.push({ entryId: entry.id, index, mimeType: String(block.mimeType || ""), bytes: Math.floor((data * 3) / 4) });
    });
  } else if (message.role === "assistant") {
    entry.kind = "assistant";
    entry.stop = message.stopReason;
    entry.error = message.stopReason === "error" ? clip(String(message.errorMessage || "error"), TEXT_MAX) : null;
    entry.model = typeof message.model === "string" ? { provider: String(message.provider || ""), id: message.model } : null;
    const f = message.fusion;
    entry.fusion = f && typeof f.model === "string" && typeof f.phase === "string" && typeof f.level === "string" ? f : null;
    entry.cost = Number.isFinite(message.usage?.cost?.total) ? message.usage.cost.total : 0;
    entry.prompt = prompt(message.usage, message.provider, message.model, Number.isFinite(message.timestamp) ? message.timestamp : entry.at);
    entry.parts = [];
    content.forEach((/** @type {any} */ block, /** @type {number} */ index) => {
      if (!block) return;
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        entry.parts.push({ key: `${entry.id}:${index}`, text: block.text.trim() });
      } else if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking.trim()) {
        entry.parts.push({ key: `${entry.id}:${index}`, text: clip(block.thinking.trim(), DETAIL_MAX), thought: true });
      } else if (block.type === "toolCall" && typeof block.id === "string") {
        const name = String(block.name || "");
        /** @type {Omit<Step, "result">} */
        const call = { id: block.id, kind: stepKind(name), name, label: stepLabel(name, block.arguments, cwd) };
        const change = fileChange(name, block.arguments, cwd);
        if (change) call.change = change;
        const detail = stepDetail(name, block.arguments);
        if (detail) call.detail = detail;
        const diff = writeDiff(name, block.arguments);
        if (diff) call.diff = diff;
        if (name === "ask_user") {
          const ask = askQuestions(block.arguments);
          if (ask) call.ask = ask;
        }
        const path = block.arguments && block.arguments.path;
        if (name === "read" && typeof path === "string" && (path.startsWith("/") || cwd)) call.readPath = path.startsWith("/") ? path : `${cwd}/${path}`;
        entry.parts.push({ call });
      }
    });
  } else if (message.role === "toolResult") {
    entry.kind = "result";
    entry.callId = message.toolCallId;
    entry.ok = message.isError !== true;
    entry.durationMs = Number.isFinite(message.durationMs) ? message.durationMs : undefined;
    entry.text = clip(blocksText(content, DETAIL_MAX), DETAIL_MAX);
    // Pi's edit tool gives its change as a diff with line numbers and context.
    const diff = message.details && message.details.diff;
    if (typeof diff === "string" && diff) entry.diff = clip(diff, DETAIL_MAX);
    entry.image = content.some((/** @type {any} */ block) => block && block.type === "image");
    if (message.toolName === "delegate") taskRef(entry, message.details);
    if (message.toolName === "ask_user" && entry.ok) {
      const replies = askReplies(message.details);
      if (replies) entry.replies = replies;
      else if (message.details && (message.details.answers === null || message.details.answer === null)) entry.dismissed = true;
    }
  } else if (message.role === "bashExecution") {
    note(entry, "bash", String(message.command || ""), message.output);
  }
  // System messages carry the prompt and the tools: not conversation.
}

/**
 * @param {any} usage Pi's Usage.
 * @param {unknown} provider
 * @param {unknown} model
 * @param {number|null} at
 * @returns {Prompt}
 */
function prompt(usage, provider, model, at) {
  const n = (/** @type {unknown} */ value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const u = usage && typeof usage === "object" ? usage : {};
  const cost = u.cost && typeof u.cost === "object" ? u.cost : {};
  return {
    tokens: n(u.input) + n(u.cacheRead) + n(u.cacheWrite),
    read: n(u.cacheRead),
    written: n(u.cacheWrite),
    paidUsd: n(cost.input) + n(cost.cacheWrite),
    readUsd: n(cost.cacheRead),
    totalUsd: n(cost.total),
    provider: String(provider || ""),
    model: `${provider}/${model}`,
    at,
  };
}

/**
 * Puts the subagent that delegate details name on `entry`, when they name its session.
 * @param {Entry} entry
 * @param {any} details
 */
function taskRef(entry, details) {
  if (!details || typeof details.sessionPath !== "string" || !details.sessionPath) return;
  const text = (/** @type {unknown} */ value) => (typeof value === "string" ? clip(value, 200) : "");
  entry.task = {
    sessionPath: details.sessionPath,
    title: text(details.title),
    agent: text(details.agent),
    status: text(details.status),
    taskId: typeof details.taskId === "string" && details.taskId ? details.taskId : null,
  };
}

const str = (/** @type {unknown} */ value, max = TEXT_MAX) => (typeof value === "string" ? clip(value, max) : "");

/**
 * An ask_user call's questions; also the older form, one question at the top level.
 * @param {any} args
 * @returns {AskQuestion[]|null}
 */
function askQuestions(args) {
  /** @type {any[]|null} */
  const list = args && (Array.isArray(args.questions) ? args.questions : typeof args.question === "string" ? [args] : null);
  if (!list) return null;
  return list.filter((q) => q && typeof q.question === "string").map((q) => ({
    question: str(q.question),
    context: str(q.context),
    options: /** @type {any[]} */ (Array.isArray(q.options) ? q.options : [])
      .filter((o) => o && typeof o.label === "string")
      .map((o) => ({ label: str(o.label, 200), description: str(o.description, 200), recommended: o.recommended === true })),
  }));
}

/**
 * What the user answered, from an ask_user result's details; also the older form, one
 * answer as labels or text. Null when the user dismissed the questions.
 * @param {any} details
 * @returns {AskReply[]|null}
 */
function askReplies(details) {
  if (!details) return null;
  const labels = (/** @type {unknown} */ value) => (Array.isArray(value) ? value.filter((l) => typeof l === "string").map((l) => clip(l, 200)) : []);
  if (Array.isArray(details.answers)) return details.answers.map((/** @type {any} */ r) => ({ selected: labels(r && r.selected), text: str(r && r.text) }));
  if (Array.isArray(details.answer)) return [{ selected: labels(details.answer), text: "" }];
  if (typeof details.answer === "string") return [{ selected: [], text: str(details.answer) }];
  return null;
}

/**
 * The questions as the asking turn's answer, in markdown.
 * @param {AskQuestion[]} questions
 */
export function askMarkdown(questions) {
  return questions
    .map(({ question, context, options }) => {
      const choices = options.map((o) => `- **${o.label}**${o.recommended ? " (recommended)" : ""}${o.description ? ` — ${o.description}` : ""}`);
      return [`**${question}**`, context, choices.join("\n")].filter(Boolean).join("\n\n");
    })
    .join("\n\n");
}

/**
 * The user's answer as their message: each question's choices, then their words.
 * @param {AskQuestion[]} questions
 * @param {AskReply[]} replies
 */
export function replyText(questions, replies) {
  const one = (/** @type {AskReply} */ { selected, text }) => [selected.join(", "), text].filter(Boolean).join(" — ") || "None of the options";
  if (replies.length === 1) return one(replies[0]);
  return replies.map((reply, i) => `${questions[i] ? questions[i].question : `Question ${i + 1}`}\n${one(reply)}`).join("\n\n");
}

/**
 * The text of a content value (a string, or blocks), each image shown as `image`.
 * Stops joining once `enough` characters are in hand.
 * @param {any} content
 */
function blocksText(content, enough = Infinity, image = "[image]") {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  let length = 0;
  for (const block of content) {
    if (length > enough) break;
    const text = !block ? "" : block.type === "text" && typeof block.text === "string" ? block.text : block.type === "image" ? image : "";
    if (!text) continue;
    parts.push(text);
    length += text.length + 1;
  }
  return parts.join("\n");
}

// ---- entries of the active branch, folded into turns ----

/** @param {Transcript} transcript */
function rebuild(transcript) {
  transcript.rebuilds++;
  const path = [];
  const seen = new Set();
  // Walk up from the tip; a parent that was never read (history cut by a first
  // read of the file's tail) ends the walk like a root does.
  for (let entry = transcript.entries.get(transcript.leaf); entry && !seen.has(entry.id); entry = transcript.entries.get(entry.parentId)) {
    seen.add(entry.id);
    path.push(entry);
  }
  transcript.turns = [];
  transcript.steps = new Map();
  transcript.current = null;
  transcript.unresolved = [];
  transcript.pending = [];
  transcript.asked = null;
  transcript.prev = null;
  // A key promised to the next turn is for a new entry, which only the tip can be.
  const reserved = transcript.reserved;
  transcript.reserved = null;
  for (let i = path.length - 1; i > 0; i--) fold(transcript, path[i]);
  transcript.reserved = reserved;
  if (path.length) fold(transcript, path[0]);
}

/**
 * @param {Transcript} transcript
 * @param {Entry} entry The entry that opens the turn.
 * @param {UserMessage|null} user
 */
function open(transcript, entry, user) {
  settle(transcript);
  let key = transcript.keys.get(entry.id);
  if (!key && transcript.reserved) {
    key = transcript.reserved;
    transcript.keys.set(entry.id, key);
    transcript.reserved = null;
  }
  const turn = newTurn(key || entry.id, user);
  transcript.turns.push(turn);
  transcript.current = turn;
  transcript.pending = [];
  return turn;
}

/**
 * Steps that got no result before the conversation moved on never finished.
 * @param {Transcript} transcript
 */
function settle(transcript) {
  for (const step of transcript.unresolved) if (step.ok === undefined) step.ok = false;
  transcript.unresolved = [];
}

/**
 * @param {Turn} turn
 * @param {number|null} at
 */
function touch(turn, at) {
  if (at === null) return;
  if (turn.startedAt === null) turn.startedAt = at;
  turn.endedAt = turn.endedAt === null ? at : Math.max(turn.endedAt, at);
  turn.durationMs = turn.endedAt - turn.startedAt;
}

/**
 * @param {Transcript} transcript
 * @param {Entry} entry
 */
function fold(transcript, entry) {
  if (entry.kind === "skip") return;
  if (entry.kind === "result") return foldResult(transcript, entry);
  if (entry.kind === "warm") return foldWarm(transcript, entry);
  // The context changed on purpose: the next prompt is new, not billed again.
  if (entry.kind === "note" && (entry.note === "compaction" || entry.note === "branch")) transcript.prev = null;
  let turn = transcript.current;
  if (entry.kind === "user") {
    turn = open(transcript, entry, entry.user);
  } else if (entry.kind === "note") {
    // After a finished reply, an extension's message starts something new: it does
    // not turn the answer already given into narration.
    if (turn && turn.done) turn = transcript.current = null;
    if (entry.hidden) return;
    if (!turn) turn = open(transcript, entry, null);
    turn.notes.push({ key: entry.id, kind: entry.note, title: entry.title, text: entry.text, beforeStep: turn.steps.length, ...(entry.task && { task: entry.task }), ...(entry.card && { card: entry.card }) });
  } else {
    if (!turn) turn = open(transcript, entry, null);
    foldAssistant(transcript, turn, entry);
  }
  touch(turn, entry.at);
}

/**
 * @param {Transcript} transcript
 * @param {Turn} turn
 * @param {Entry} entry
 */
function foldAssistant(transcript, turn, entry) {
  settle(transcript);
  // What a failed reply had written so far is replaced by the retry.
  if (turn.error !== null) transcript.pending = [];
  const failed = entry.stop === "error" || entry.stop === "aborted";
  for (const part of entry.parts) {
    if ("thought" in part) {
      turn.narration.push({ key: part.key, text: part.text, beforeStep: turn.steps.length, thought: true });
      continue;
    }
    if (!("call" in part)) {
      transcript.pending.push(part);
      continue;
    }
    for (const text of transcript.pending) turn.narration.push({ key: text.key, text: text.text, beforeStep: turn.steps.length });
    transcript.pending = [];
    const step = { ...part.call, result: "" };
    // A call in a message that was cut short never ran.
    if (failed) step.ok = false;
    else transcript.unresolved.push(step);
    turn.steps.push(step);
    transcript.steps.set(step.id, { step, turn });
  }
  turn.answer = transcript.pending.map((text) => text.text).join("\n\n");
  if (entry.prompt) {
    const miss = cacheMiss(transcript, entry.prompt);
    if (miss) turn.cache.push({ key: `${entry.id}:miss`, ...miss, during: turn.lastId !== null });
  }
  if (entry.model) turn.model = entry.model;
  turn.fusion = entry.fusion || null;
  turn.cost += entry.cost || 0;
  turn.lastId = entry.id;
  turn.error = entry.error;
  turn.aborted = entry.stop === "aborted";
  turn.done = entry.stop !== "toolUse";
}

// Pi's own cut-offs (cache-stats.js): below 1024 tokens a miss is cache breakpoint noise; its
// notice shows from 20k tokens or $0.10.
const MISS_NOISE_TOKENS = 1024;
const MISS_SHOWN_TOKENS = 20000;
const MISS_SHOWN_USD = 0.1;

/**
 * The cache miss a request paid, as Pi counts it: prompt tokens the request before it had sent
 * that were not read from the cache. Makes the request the one the next compares with.
 * @param {Transcript} transcript
 * @param {Prompt} p
 * @returns {Omit<CacheEvent, "key">|null}
 */
function cacheMiss(transcript, p) {
  const prev = transcript.prev;
  if (p.tokens <= 0) return null; // a failed request: the one before stays the reference
  const cached = p.read + p.written > 0;
  const readRate = p.read > 0 ? p.readUsd / p.read : prev ? prev.readRate : 0;
  transcript.prev = { tokens: p.tokens, model: p.model, at: p.at, cached: cached || (prev ? prev.cached : false), readRate };
  // A provider that never reported caching has nothing to miss.
  if (!prev || (!cached && !prev.cached)) return null;
  const missed = Math.min(prev.tokens, p.tokens) - p.read;
  if (missed <= MISS_NOISE_TOKENS) return null;
  const paid = p.tokens - p.read;
  const usd = missed * Math.max(0, (paid > 0 ? p.paidUsd / paid : 0) - readRate);
  if (missed < MISS_SHOWN_TOKENS && usd < MISS_SHOWN_USD) return null;
  const idleMs = prev.at !== null && p.at !== null ? Math.max(0, p.at - prev.at) : 0;
  return { kind: "miss", tokens: missed, usd, provider: p.provider, idleMs, modelChanged: p.model !== prev.model };
}

/**
 * One of Pi's cache refreshes: counted on the last turn, back-to-back ones together.
 * @param {Transcript} transcript
 * @param {Entry} entry
 */
function foldWarm(transcript, entry) {
  const p = /** @type {Prompt} */ (entry.prompt);
  cacheMiss(transcript, p);
  const turn = transcript.current;
  if (!turn) return;
  const last = turn.cache[turn.cache.length - 1];
  if (last && last.kind === "warm") {
    last.count = (last.count || 1) + 1;
    last.usd += p.totalUsd;
    last.tokens = p.tokens;
  } else {
    turn.cache.push({ key: entry.id, kind: "warm", tokens: p.tokens, usd: p.totalUsd, provider: p.provider, count: 1 });
  }
}

/**
 * @param {Transcript} transcript
 * @param {Entry} entry
 */
function foldResult(transcript, entry) {
  const found = transcript.steps.get(entry.callId);
  if (!found) return;
  const { step, turn } = found;
  const counted = step.ok === true;
  step.ok = entry.ok;
  step.result = entry.text;
  if (entry.diff) step.diff = entry.diff;
  if (entry.image && step.readPath) step.image = step.readPath;
  if (entry.task) step.task = entry.task;
  if (entry.durationMs !== undefined) step.durationMs = entry.durationMs;
  if (step.ask && (entry.replies || entry.dismissed)) transcript.asked = { step, turn, entry };
  if (step.change && entry.ok && !counted) {
    let file = turn.files.find((known) => known.path === step.change.path);
    if (!file) turn.files.push((file = { path: step.change.path, added: 0, removed: 0, steps: [] }));
    file.steps.push(step.id);
    file.added += step.change.added;
    file.removed += step.change.removed;
  }
  touch(turn, entry.at);
  if (transcript.asked && transcript.unresolved.every((s) => s.ok !== undefined)) answered(transcript);
}

/**
 * The user answered (or dismissed) an ask_user call and its message has no step left
 * running: the questions end the asking turn as its answer, and the answer opens the
 * next turn as the user's message, so the chat reads as the conversation it was.
 * @param {Transcript} transcript
 */
function answered(transcript) {
  const { step, turn, entry } = transcript.asked;
  transcript.asked = null;
  if (turn !== transcript.current) return; // the conversation moved on meanwhile
  // The text of the message that asked introduces the questions.
  const intro = turn.narration.filter((part) => !part.thought && part.key.startsWith(`${turn.lastId}:`));
  turn.narration = turn.narration.filter((part) => !intro.includes(part));
  turn.answer = [...intro.map((part) => part.text), askMarkdown(step.ask), turn.answer].filter(Boolean).join("\n\n");
  const user = entry.replies ? { text: replyText(step.ask, entry.replies), skill: null, images: [] } : { text: "", skill: null, images: [], dismissed: true };
  touch(open(transcript, entry, user), entry.at);
}
