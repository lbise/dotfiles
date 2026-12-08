# Herdr chat for Pi

A chat view for Pi agents in the Herdr desktop app. Two halves that share one file protocol:

- **Pi extension** `dot/.pi/agent/extensions/herdr-chat/`: runs inside Pi on the agent's machine,
  publishes live state and takes commands.
- **Herdr mod** `dot/.config/herdr-app/mods/pi-chat/`: runs in the app on Windows, draws the chat.

The app treats every agent as remote (`1-wsl` and three ssh machines). The mod never reads local
files for agent data: everything goes through `exec(cmd, args, { on: machine })` on the agent's machine.
A round trip takes about 0.2 s.

The design contract is `.impeccable/surfaces/dot-config-herdr-app-mods-pi-chat.md`; the visual
reference is `.impeccable/mocks/herdr-chat-preview.html` (open it in a browser).

## File protocol (version 1)

State directory, on the agent's machine, one per herdr-core terminal or Rex block:

    ${XDG_STATE_HOME:-$HOME/.local/state}/herdr-chat/<HC_TERMINAL_ID>/
    ${XDG_STATE_HOME:-$HOME/.local/state}/herdr-chat/block-<uuid>/     # Rex: REX_BLOCK=block:<uuid>, ":" as "-"

The mod derives it from the terminal address (`1-wsl/t7` is machine `1-wsl`, id `t7`). A Rex client
(drovx, `~/gitrepo/drovx`) derives it from the block's ID.

The extension is active only when all hold: `HC_TERMINAL_ID` or `REX_BLOCK` is set, the process was
not started by another Pi, and the session has a UI (`ctx.hasUI`). Otherwise it writes nothing and
registers no tool. With both set (a server started from the other kind of terminal passes its variable
on), Rex wins when `TERM_PROGRAM` is `rex`, else Herdr. In such a terminal it always registers its
internal command (see session commands below).

"Started by another Pi" means `PI_CODING_AGENT=true` in the environment the process was started with,
read from `/proc/self/environ`. `process.env` cannot tell, because Pi sets the variable in its own
environment before it loads extensions. Without `/proc` (not Linux) the check passes. Delegate children
run inside the parent's process and do not load this extension. The parent publishes them in `tasks`, and the
chat reads their session files (see Subagents).

The files stay behind when Pi exits: `pid` tells a live Pi from a stale file.

### `state.json` (extension writes, mod reads)

Rewritten atomically (temp file + rename), at most every 150 ms while something changes. Nothing is
written while nothing changes, so `updated` is the time of the last change, not a heartbeat. What no
Pi event announces (a typed draft, entries from other extensions) is picked up within a second.

```jsonc
{
  "v": 1,
  "pid": 1965,                    // the Pi process; the mod compares it with the terminal's foreground pid
  "updated": 1794489190038,       // ms
  "sessionFile": "/home/u/.pi/agent/sessions/--x--/…jsonl",  // null for an ephemeral session
  "sessionId": "01a1…",
  "title": "AFH minimum channel check",   // session name when Pi has one, else null
  "cwd": "/home/u/andromeda/rom",
  "status": "idle",               // "idle" | "working" | "asking" | "compacting"
  "entries": 57,                  // counter, +1 whenever the session file gained an entry
  "leaf": "e9f…",                 // id of the current entry (the end of the active branch), null in an empty session; changes on a tree move that adds no entry
  "model": { "provider": "azure-foundry", "id": "claude-fable-5-2", "name": "claude-fable-5-2" },  // null when none is selected
  "thinking": "high",
  "models": [ { "provider": "…", "id": "…", "name": "…" } ],   // what the picker offers and `cycle` steps through: the scope (the chat's last `scope`, else Pi's `enabledModels`), or every model with credentials when there is no scope
  "thinkingLevels": ["off", "minimal", "low", "medium", "high", "xhigh"],  // the levels the current model supports
  "context": { "tokens": 113089, "window": 1000000 },          // each null when unknown (tokens: right after a compaction)
  "cache": { "reason": "idle", "tokens": 113089, "usd": 0.57, "since": 1794489000000 },  // the next prompt pays for the whole context again, else null; see Prompt cache
  "cost": 1.42,                   // session cost in USD as Pi's built-in footer counts it (messages, compactions, branch summaries), null when unknown
  "git": { "root": "rom", "branch": "dmtx-audit-fixes" },       // null outside a repository
  "usage": [ { "key": "usage-primary", "text": "󰅐 ███░░░░░ 38%", "label": "5h", "percent": 38, "resets": "2h 10m" } ],  // the footer's texts without ANSI, in footer order
  "turn": {                       // the turn running now, or the last finished one; null before the first since Pi started or reloaded
    "startedAt": 1794489000000, "endedAt": null,
    "steps": [ { "id": "toolu_…", "kind": "look", "name": "read", "label": "src/a.c", "startedAt": 1, "endedAt": 2, "ok": true } ]
  },
  "tasks": [ { "id": "toolu_…", "background": true, "startedAt": 1, "taskId": "01a1…", "title": "Audit", "agent": "explore",
    "status": "running", "sessionPath": "/home/u/.pi/agent/sessions/--x--/…jsonl", "currentTool": "grep",
    "model": "anthropic/claude-…", "turns": 2, "tokens": 9000, "cost": 0.01 } ],  // running subagents, see Subagents
  "stream": { "text": "The check belongs in…", "thinking": false },  // assistant message being written, else null; thinking: the model is reasoning right now
  "ask": { "id": "a1", "questions": [ { "question": "Which accent?", "context": "…", "options": [ { "label": "Lime", "description": "…", "recommended": true } ], "multi": false } ] },  // else null
  "draft": "",                    // text in Pi's input box
  "pi": { "version": "1.7.0", "latest": "1.8.0", "update": null },  // Pi's own release, see Pi's release
  "error": null                   // last extension error as a short string, for the mod to show; null again once a later inbox command succeeds
}
```

`cache` is set when the provider's prompt cache no longer holds the conversation and sending it
again costs at least $1 (`usd`, for `tokens` at the model's cache-write price, or its input price
when it declares no cache). `reason` is `idle`: the model's cache lifetime (`promptCache.short`, 5
minutes for Claude) passed since its last request (`since`, ms: its last reply, or a cache-warming
refresh of Pi's), or `model`: the session has not used this model yet (`since` null). Models that
declare no cache lifetime only ever show `model`. The chat shows a card ("Cache expired", or "No cache on this model",
and what the next prompt costs) with Dismiss and Compact over the reply box while it is set and Pi
is idle; a dismissed card stays away until `cache` changes.

A turn is one agent run, from a prompt until Pi is idle again (`agent_start` to `agent_settled`): it
spans every model call and tool call the prompt caused. A tree move ends the shown turn (`turn`
becomes `null`). `status` is `asking` while `ask` is set, else `compacting` while a compaction
(manual or automatic) or the branch summary of an inbox `tree` command runs.

A step is one tool call of the transcript; `id` is its tool call id there (some providers make it
several hundred characters long). Calls a tool makes itself (codemode scripts) are not steps.
Step `kind`: `look` (read, grep, find, ls, tools named like fetch or search), `run` (bash, powershell,
codemode), `edit` (edit, write), `other` (anything else, delegates and `ask_user` included). While a
step runs `endedAt` is `null` and `ok` is absent; `ok` is `false` when the tool failed or the run was
stopped before it ended. `label` is one short line: the path (relative to `cwd` when inside it),
pattern or command, at most 200 characters, empty when the call has none.

`usage` texts are what the `usage` extension shows in the footer, glyphs included: a Nerd Font icon
(private-use code points) and a bar of block characters. Draw them in the terminal font, or take the
figures out of them. Keys in order: `usage-primary`, `usage-primary-reset`, `usage-secondary`,
`usage-secondary-reset`, `usage-extra`; a key is missing when the provider has no such value.

Entries also carry, when the provider reports them, figures taken from the usage data (not parsed
from the text): `label` names what the entry measures, `percent` (0 to 100, one decimal) is the
share of the window used, `resets` the time left as short text (`"2h 10m"`, `"45m"`, `"3d"`,
`"now"`). `usage-primary` and `usage-secondary` carry all three, their `-reset` keys `label` and
`resets`, `usage-extra` only `label`. `usage-primary` and `usage-secondary` also carry, when there are any,
`detail` (used/limit, `"10.8k/40k"`), `note` (what the footer prints after it: Copilot's month-end
projection `"→27.8k"`, an overage `"+12 overage"`), and `tone`/`noteTone` (`"warning"` from 70 %,
`"error"` from 90 % or on overage; absent when calm). The usage extension refetches every minute while
idle and resends `resets` as it counts down, every 30 s. `session` also takes `"action": "reload"`, as
`/reload`. Labels: `"5h"` (or the window's length in hours or days),
`"Week"`, `"Month"`, `"Cap"` (Copilot usage against `usage.copilotCreditCap`), `"Extra"` (Claude
extra usage), `"Credits"` (Codex credits), `"Prompt"` (Copilot's estimate for the running prompt),
`"Total"` (Azure Foundry, all time). A primary entry that is a plain summary (`"active"`, Azure's
month total without budget) has at most a `label`.

`ask` comes from the `ask_user` tool this extension gives the model: 1 to 4 questions asked together.
The same questions are open as select prompts in Pi's TUI, one after the other; the first answer wins
and closes the other. `context` (markdown), `description` and `recommended` are absent when the model
gave none. Each question is answered with the options chosen (at most one unless `multi`) and the
user's own words: with options they are a comment on the choice, alone they are the answer.

The tool result's `details.answers` holds the answer (`null` when dismissed), one `{ selected, text }`
per question. The chat shows an answered ask as a conversation: the questions end the asking turn as
its answer (after the text of the message that asked), and the answer opens the next turn as the
user's message; a dismissed ask (Escape in Pi, Skip in the chat, an abort) opens it with the line
"You dismissed the questions." instead. Sessions from before carry `details.answer` (labels or a text) and one question at the
call's top level; the chat reads both.

### `commands.json` (extension writes once per session start and on reload)

```jsonc
{ "v": 1, "commands": [ { "name": "skill:tdd", "description": "…", "kind": "skill" } ] }  // kind: "skill" | "prompt" | "command"
```

The list is `pi.getCommands()`: skills, prompt templates and the slash commands of extensions
(`command`). `name` has no leading slash; `description` is `""` when there is none. Pi's built-in
commands (`/new`, `/compact`, `/model`, ...) are not listed: Pi does not expose them to extensions and
a `prompt` cannot run them; `/new`, `/compact`, `/resume` and `/tree` are the inbox's `session`
commands, `/login` its `login` command. To run a listed one, send `{ "type": "prompt", "text": "/skill:tdd …" }`.

### `info.json` (extension writes once per session start and on reload)

```jsonc
{ "v": 1,
  "context": [ { "path": "/home/u/.pi/agent/AGENTS.md" } ],
  "skills": [ { "name": "tdd", "description": "…", "path": "/home/u/.agents/skills/tdd/SKILL.md" } ],
  "prompts": [ { "name": "review", "description": "", "path": "/home/u/.pi/agent/prompts/review.md" } ],
  "extensions": [ { "path": "/home/u/.pi/agent/extensions/usage/index.ts" } ] }
```

What Pi loaded, as its startup listing shows it, in Pi's order (extensions sorted by path). Paths
only: the chat reads a file when the person opens it (`head -c` on Pi's machine, at most 256 KiB),
and only paths listed here. Pi gives an event handler no list of these, so the extension takes them
where it can: context files are the paths of the system prompt's `<project_instructions>`, skills and
prompts come from `pi.getCommands()` (no skills when `enableSkillCommands` is off), and extensions are
the files that registered a command or a tool (one that only handles events is missing).

### `inbox/` (mod writes, extension reads)

One JSON file per command, named `<epoch ms>-<random>.json`, written as a temp file and renamed.
The temp name must not end in `.json`: only `*.json` files that do not start with a dot are read.
The extension handles files in name order, deletes each one before running it, and deletes files
older than 60 s unread. Age is the file's modification time on the agent's machine, so the clock that
made the name does not matter. A command that cannot run sets `state.error`.

```jsonc
{ "type": "prompt", "text": "…", "images": ["/abs/path.png"] }   // send as the user; while working it steers. Slash commands, skills and templates in text run as if typed. Images: png, jpg, jpeg, gif, webp files on the agent's machine
{ "type": "abort" }
{ "type": "quit" }                                               // as Pi's double Ctrl+C: aborts any run and exits Pi
{ "type": "model", "provider": "…", "id": "…" }
{ "type": "thinking", "level": "low" }
{ "type": "cycle", "what": "model", "direction": "backward" }   // as Ctrl+P (forward, the default) / Shift+Ctrl+P over `models`; "what": "thinking" as Shift+Tab over `thinkingLevels`
{ "type": "scope", "models": [ { "provider": "…", "id": "…" } ] } // the models Ctrl+P cycles through, saved as `enabledModels` in Pi's global settings; none or all is no scope
{ "type": "answer", "id": "a1", "value": [ { "selected": ["Lime"], "text": "darker" } ] }  // one reply per question, or null to dismiss; ignored when id is not the pending ask
{ "type": "draft", "text": "…" }                                  // set Pi's input box
{ "type": "login", "provider": "copilot" }                       // like /login [provider]; see Login below
{ "type": "update" }                                             // pi update; see Pi's release
{ "type": "restart" }                                            // quit Pi and start it again on this session; see Pi's release
{ "type": "session", "action": "new" }                          // like /new
{ "type": "session", "action": "reload" }                       // like /reload
{ "type": "session", "action": "compact", "instructions": "…" }  // like /compact [instructions]; instructions optional
{ "type": "session", "action": "resume", "path": "/abs/….jsonl" } // like /resume, picking that session
{ "type": "session", "action": "tree", "entryId": "…", "summarize": false }  // like /tree, jumping to that entry
{ "type": "session", "action": "fork", "entryId": "…" }          // like /fork, but the new session keeps that entry (Pi's fork position "at")
{ "type": "list", "what": "sessions" }                           // write sessions.json
{ "type": "list", "what": "tree" }                               // write tree.json
{ "type": "list", "what": "models" }                             // write models.json
```

Session commands do what Pi's built-in command of the same name does, with Pi's own messages in
its TUI. Pi only allows session control (new, resume, tree) from a command handler, so the
extension registers its own command, `/herdr-chat-internal-session` (not in `commands.json`; typed
by hand it does nothing), and runs it the way `/usage-refresh` runs from a `prompt`: an extension
command runs before Pi records anything, so it never reaches the conversation, the session file or
the model. `compact` needs no command and calls Pi's compaction directly. A session command that
arrives while Pi is working or compacting is refused with `state.error`; so are a `resume` path
that is not an existing `.jsonl` file and a `tree` entry that does not exist. Failures Pi reports
(`Nothing to compact (session too small)`, a switch an extension cancelled) also end up in
`state.error`. `tree` to the current entry does nothing; `tree` to a user message, as in `/tree`,
moves to its parent and puts its text in Pi's input box (`draft`). After `new`, `resume` (and
Pi's own `/fork`, `/clone`, `/reload`) Pi restarts the extension: `state.json` and
`commands.json` are rewritten for the new session at once, `turn` is `null`, and `usage` follows
when the usage extension reports again. Commands still in the same inbox scan after a `new` or
`resume` are dropped. After `new`, the new session takes the model and thinking level last selected in this
Pi process (by the chat or Pi's own keys) instead of Pi's defaults.

### Pi's release

`pi.version` is the Pi that runs (null when unknown). `pi.latest` is the newest release on pi.dev
(the address Pi's own "Update Available" asks) when it is newer than `version`, else null. It is asked
at the first session start of the process and again every 6 hours; never with `PI_OFFLINE` or
`PI_SKIP_VERSION_CHECK`, as Pi's own check. `pi.update` is `null`, `{ "status": "running" }`, or
`{ "status": "done", "version": "1.8.0" }`: installed, but this process still runs `version`. All of it
is kept for the whole Pi process (`/new`, `/reload` keep it).

`update` runs `pi update --self` with the running Pi's own Node and CLI (so its install, managed or
npm, and `PI_SELF_UPDATE_COMMAND` apply), in the home folder, for at most 10 minutes, then asks the
`pi` on PATH its version. It returns at once; refused while one runs. A failure (Pi's last line of
output, or "pi update ran, but pi --version still reports 1.7.0": `pi update` exits 0 also then) sets
`state.error` and `update` back to null.

`restart` (refused while Pi works) quits Pi and, once its process has exited, types
`pi --session '<sessionFile>'` (`pi` before the first message) into its terminal with `hc send` (in a
Rex block, `rex send --block <id> --submit`): Herdr and Rex run agents in the person's shell, which
stays when Pi exits. Refused when that CLI is not on Pi's PATH or the session path holds a quote,
backslash or line break. A Pi started without a shell around it (`rex run -- pi`) quits and does not
come back.

### Login

`login` runs Pi's `/login` with its prompts asked as `ask` questions, so they show in the chat's ask
card and in Pi's TUI at once (the first answer wins). `provider` (optional) keeps the providers whose
id or name holds it, only the one whose id it is when there is one. With several left, the first
question picks one: each provider's account login (`Name · account`) and API key login (`Name · API
key`). Pi's prompts follow (a select's options; a text, secret or code prompt as a question without
options, answered in the user's own words); what Pi shows meanwhile (the sign-in link, a device code)
is in their `context`, and while Pi waits on the browser or a device code a `Log in to <name>`
question offers `Cancel login`. Dismissing a question cancels the login; a failure sets `state.error`.
A successful login refreshes that provider's models and ends with a `Logged in to <name>` question
(`OK`). The command returns at once, so the inbox stays free for the answers; it is refused while a
question is open or another login runs.

A secret (an API key) is typed into the ask card in clear and travels in an inbox file, as an answer does.
Pi gives extensions no login API: the extension uses the runtime behind `ctx.modelRegistry`, a
private field of Pi's, and reports an error when a Pi version no longer has it. An account login's
browser redirect goes to a port on Pi's machine; on a remote machine paste the redirect URL into
the question instead, as in Pi's TUI.

### `sessions.json` (extension writes on a `list` request)

```jsonc
{ "v": 1, "at": 1794489190038, "items": [
  { "path": "/home/u/.pi/agent/sessions/--x--/….jsonl", "title": "AFH minimum channel check",  // title: session name, else first user message, one line, at most 200 characters
    "cwd": "/home/u/andromeda/rom", "modified": 1794489000000, "messages": 42, "current": false } ] }
```

The sessions Pi's `/resume` offers for the current folder (`SessionManager.list`), newest first
(last message time), at most 50. `messages` counts every message entry; `current` marks the open
session, which is listed only once Pi has written its file (with the first user message).

### `tree.json` (extension writes on a `list` request)

```jsonc
{ "v": 1, "at": 1794489190038, "leaf": "e9f…", "items": [
  { "id": "a1b…", "parentId": null, "role": "user", "text": "one line, at most 200 characters",
    "timestamp": 1794489000000, "active": true, "label": null } ] }
```

The entries Pi's `/tree` lets you jump to in its default view, in its order: depth first, the
active branch first among siblings. Hidden as in `/tree`: settings entries (model, thinking level,
labels, title, custom data) and assistant messages that only call tools (unless failed or the
current entry). `parentId` is the nearest listed ancestor, `active` marks the current branch (root
to `leaf`), `label` is the user's label for the entry, `timestamp` is in ms. `role` is the
message's role (`user`, `assistant`, `toolResult`, `bashExecution`, `system`, …) or, for other
entries, their type (`compaction`, `branch_summary`, `custom_message`). `text`: the message text;
for a tool result the tool and its step label (`read src/a.c`); `(aborted)` or the error for a
failed assistant message; `113k tokens` for a compaction; the summary for a branch summary; empty
when there is none.

### `models.json` (extension writes on a `list` request)

```jsonc
{ "v": 1, "at": 1794489190038, "items": [ { "provider": "openai", "id": "gpt-6", "name": "GPT 6", "scoped": true, "current": false, "rebill": 0.57 } ] }
```

Every model with credentials. `scoped` marks the scope (all false when there is none), `current` the model in use.
`rebill` is `cache.usd` as it would be on that model (null when that model's cache is warm or the cost
is below $0.10): what the next prompt costs after switching to it.

Pi resolves its scope once, at startup, and gives extensions no way to change it. A `scope` command
therefore changes what the chat offers and cycles through at once (for every session of this Pi
process) and saves `enabledModels`, but Pi's own Ctrl+P in its terminal keeps the startup scope
until Pi restarts.

### Subagents

`tasks` lists the subagents of the `delegate` extension that run now: foreground ones (their tool call still
runs) and background ones (they outlive the call and the turn). The delegate extension sends the list
on Pi's event bus as `delegate:tasks`, and this extension copies it. `id` is the `delegate` tool call that
started the subagent, `status` is `queued` or `running`, and `currentTool` is the subagent's running tool
(null while it thinks). A subagent leaves the list when it ends. The transcript then records how it
ended:

- a foreground subagent: the `delegate` tool result. Its `details` carry `taskId`, `sessionPath`, `agent`,
  `title` and `status`.
- a background subagent: the tool result (`status: "running"`, with the same fields), then a
  `custom_message` with `customType: "delegate-completion"`, whose `details` carry the final `status`
  (`completed`, `failed`, `aborted` or `interrupted`).

Each subagent is a Pi session file of its own, in the folder of the parent's session file. The mod
reads one with the parent's poll command, given the file's path (see The mod). It only reads a path
that is an absolute `.jsonl` file in the same folder as `sessionFile`, with no `..`, because the path
comes from files on the agent's machine.

### Transcript

The conversation itself is Pi's session file (`state.sessionFile`, JSONL; see Pi's
`docs/session-format.md`). The mod reads it by byte offset and re-reads when `entries` changes.
Pi creates the file with the first user message; until then `sessionFile` names a file that does not
exist yet while `entries` already counts the model and thinking entries Pi holds in memory. Entries
are appended synchronously, so the file has an entry by the time `entries` counts it.
The file holds every branch: the conversation is the path from `state.leaf` back to the root
through `parentId`. A tree move without summary or label adds no entry; only `leaf` changes.

What the prompt cache cost shows as cards in the conversation, read from the file as Pi's own
transcript notices are. A reply that sent again prompt tokens the request before it had sent is a
cache miss (Pi's `cache-stats.js` rule, shown from 20k tokens or $0.10). Its card comes before the
turn's work: "Cache miss after 22h 6m idle", "mid-turn, 27m between requests" (a long tool run),
or "after a model switch", with the tokens and what they cost over a cache hit. Pi's warming
refreshes (`usage` entries of kind `cache_warm`) come after the turn they kept warm, back-to-back
ones in one card with their count and total cost.

Copilot Fusion (the `copilot-fusion` Pi extension, models `github-copilot/fusion-standard`,
`fusion-high`, `fusion-max`) shows as VS Code shows it. Its `copilot-fusion` custom entries are cards
before the work of the turn they open: the model Standard picked and GitHub's reason (or a move to a
stronger model after a drift check), the workflow High/Max planned with each step's model and effort,
and a review step's verdict, score, feedback and cost. Each reply carries `fusion` { level, model,
phase, effort, pattern }; the line under the answer names the step ("Fusion High · Revision pass")
before the model Pi recorded. A review runs between Pi's turns without a tool call, so the extension
announces it on `copilot-fusion:phase` and this one publishes it as a step of the turn (`name` "Fusion",
`label` "Critique pass by gpt-6-luna") while it runs. A virtual model has no price: `cache` is priced
on the model that answered last.

## The mod

One `exec` per poll returns `state.json`, a record separator, and the session file from the last
offset. Poll about every 250 ms while `status` is not `idle` and the chat is visible, every 2 s
when idle, never when hidden.

- Colours come from `theme()`. Cells use the theme's terminal colours: `ansi4` look, `ansi5` run,
  `ansi3` edit, `ansi1` failed, `ansi2` added lines.
- Prose in the UI font, figures in Geist Mono, code in the terminal font (`settings().font_family`).
- Chat settings (accent, ground, tool activity, reading width) live in `shared()` state; accent and
  ground are written to `settings.json` as `colors` overrides.
- Files pasted into the reply box (a picture, or files copied in a file manager), dropped on it, or
  picked with its + button show as chips over the text (`attach.js`: PowerShell on Windows; on Linux
  bash with `wl-paste` or `xclip` for the clipboard and `zenity` for the + dialog). They are copied into
  `data/pi-chat-uploads/` for the thumbnails, and on send uploaded to Pi's machine
  (`${TMPDIR:-/tmp}/herdr-chat-uploads-<uid>/`, mode 700). Pictures (png, jpg, gif, webp) go in the
  `prompt`'s `images`; other files are listed by path at the end of its text.
- Pi's version stands beside "Pi" in the header (chat and terminal); pressing it in the chat opens
  what Pi loaded. When `pi.latest` is set an amber button beside it offers "Update to 1.8.0", then
  shows "Updating to 1.8.0…", then "Restart for 1.8.0" (when Pi is idle); the panel of what Pi loaded
  says it too, beside Pi's logo.
- What Pi loaded (`info.json`: context files, skills, prompts, extensions) shows in
  place of an empty conversation, and from the session menu's "Version, skills, context…" at any
  time, Pi working or not (back button or Esc to return). A context file, skill or prompt opens to
  its content: front matter as YAML, the rest as markdown. `info.json` is read again every 5 s
  while it shows, so a `/reload` shows.
- The reply box and Pi's input box share one draft: the chat takes Pi's draft when it comes on
  screen and hands its own back when it leaves. A draft something else gives Pi while the chat shows
  (the review mod's Submit, an inbox `draft`) comes into the reply box at the next read: in place of
  its text when untouched, after it when typed in (`model/draft.js`).
- Running subagents show in a strip over the reply box. The mod reads at the live pace while any
  subagent runs, also when Pi itself is idle. A finished background subagent shows as one line where
  its completion message stands, and a delegate step opens its subagent.
- Diffs (an edit step's, a changed file's) are drawn by `diff/`: rows tinted and numbered, in syntax
  colours from Prism (`diff/prism.js`, built by `scripts/herdr-app-build-prism`; add a language
  there), changed words marked (`diff/words.js`). Each side of a diff is tokenized whole, so comments
  and strings that span lines colour right. `highlight.js`, `words.js` and `prism.js` are copies of
  the review mod's (`mods/review/diff/`, see docs/herdr-review.md): edit them there and run
  `scripts/herdr-app-sync-diff`. A diff box scrolls itself and draws only the rows in view: GPUI scroll areas give the wheel
  to the chat as well and cannot say when they are at their end. The wheel goes on to the chat
  once the box is at its end.
- Pressing a subagent shows its conversation in place of Pi's, read only. The header has a back button,
  Esc goes back, and nothing can be sent. Pi keeps running; unlike Pi's `/tasks`, nothing switches
  session. The poll is the same command, given the subagent's file as a fourth argument. It still
  prints Pi's `state.json`, from which the view knows whether the subagent is still running.

## Development

`scripts/herdr-app-dev` drives a second Herdr window with its own home
(`%USERPROFILE%\.config\herdr-app-dev`), so the daily window, its layout and its theme stay untouched:

    scripts/herdr-app-dev sync          # copy the mod, layouts and themes from the repo
    scripts/herdr-app-dev open          # start the dev window, 1280x820 at the screen's top left
    scripts/herdr-app-dev check 'C:\Users\<you>\.config\herdr-app-dev\mods\pi-chat'
    scripts/herdr-app-dev do layout.switch '{"name":"leo"}'
    scripts/herdr-app-dev shot name     # prints the PNG's WSL path
    scripts/herdr-app-dev click 700 840 # press at a pixel of the shot
    scripts/herdr-app-dev wheel 800 300 -120   # a wheel notch down there (hwheel: sideways)

Pointer input is posted to the dev window alone: the real cursor and the daily window stay put.
A session to look at: `do space.new` with `"argv":["pi","--session","<copy of a session file>"]`
on machine `1-wsl` shows that conversation without asking the model anything.

Spaces, tabs and terminals belong to herdr-core, so a tab made from the dev window also appears in
the daily window.
