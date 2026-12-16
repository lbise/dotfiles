// Tickets: the tickets assigned to me (closed statuses start filtered out), from one source of sources.json at a time
// (Redmine at work, GitHub issues at home; providers.js knows each kind). A source
// runs its commands on its machine; one whose machine this window does not know is
// left out. With several left, a switch picks one; the pick and the status chips
// flipped from their default are kept per computer (shared "tickets.source", "tickets.off"). Everything the
// provider's form lists can be changed: lists in dropdowns (filtered by typing when
// long), the rest in place. Redmine tickets also have attachments (opened in the
// browser, saved to ~/Downloads on the source's machine, added by path or by dropping
// files), relations and watchers, and a Work section (work.js): the machines they were worked on (and the
// andromeda clone, when a machine has several), their Pi sessions (a click reopens one by its file in a tab on its machine; one Pi never saved, with no message, is left out),
// their tests (journal runs, sanity, buildbot) and PRs (gitea.py on the source's machine, read once per ticket
// until Refresh). Words (spec's ## Words): ticket, machine, space, clone; never "folder". The machines: the
// laptop (the Herdr WSL machine Machines' settings pick, shared "machines.local"; from `hc machine ls`) first, then Machines' shared list. Start work there ("Resume
// work" once the ticket has history; spec's ## Lifecycle, work.js plan()) picks a machine, each row saying its state
// (work.js pick(): the clone is chosen for you, a new `~/andromeda-<n>` when none is unclaimed and safe), env, branch and how Pi
// starts (resume, fork or a fresh session), then makes the ticket's own space "#id subject" there running pull,
// `c e <env> --force`, the checkout and Pi (only Pi when rom is still on the ticket's branch; a new clone is cloned
// and logged in first), after the Machines panel's update script (shared "machines.update"; "Update first", on except on
// the laptop); it claims the clone (spec's ## Claims: busy until the ticket is Resolved, closed or settled; the
// Redmine list ends claims and, once, claims the In Progress tickets' clones), unsettles the ticket and sets it In Progress.
// That button (and W) is the ticket's main action (mainAction()): Go to space while its "#id" space has a Pi (a Resume
// would start a second Pi on the same session), Settle once Resolved with something to settle. Under it a status line
// (work.js glance()) says where it is live and its PR; the Work section is folded until opened.
// Moving a ticket to another machine is Start work there ("Other machine" beside Go to space): with "Free <machine>"
// on, its claims on the other machines end and its spaces there close, refused while work there is not pushed. Settle (Work section; offered by a toast when the panel sets a ticket Resolved) closes the
// ticket's "#id" spaces and ends its claims, unless work there is not committed and pushed ("Settle anyway"). The tickets show as a list or as a board with a
// column per status they are in ("tickets.view"); dragging a card to another column
// changes its status when the tracker's workflow allows it. Close resolved (Redmine only) sets
// every Resolved ticket of mine to Closed and settles it, the weekly clean-up, once the shipped confirm dialog
// listing them is confirmed. Unsent comments and descriptions survive switching
// tickets and closing the app ("tickets.drafts"). The ticket reads as a document: a fixed header (status, Start work),
// then its text, work and activity; its fields sit in a rail beside them from RAIL wide, else fold into one line. A side panel (layouts/leo.json's
// `tickets` block), opened from the Tickets button in the tab bar or
// leo-tabs.tickets, maximized with leo-tabs.max (mods/leo-tabs). Below WIDE it is
// the list, or the picked ticket with a way back; the board needs the room. Keyboard: see HELP.
// props.view "cards" (layouts/leo-tickets.json's sidebar) draws cards.js instead: the tickets being worked
// on (work.js), with the Redmine list read by this same code.
// shortcut: the status chips, attachments, relations and watchers are mouse only, and the
// ticket's text scrolls with the wheel only; give them keys if they get used often.

import { View, div, image, svg } from "gpui-kit";
import { Input, InputState, Popup, ScrollHandle, Textarea, TextareaState, TextView, h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, hc, layout, machines, nextCommand, notify, openOverlay, props, readTextFile, run as runCommand, setShared, settings, shared, spaces, theme, writeTextFile } from "herdr";
import { CardsView, OPEN, TICK_MS } from "./cards.js";
import { PROVIDERS, RELATIONS, ago, columns, dropped, inlineImages, parseSources, quoteOf, shortLinks, size, valueOf } from "./providers.js";
import { claimedElsewhere, glance, grouped, isBuildRun, inside, keyOf, laptopOf, listed, merge, model, pick, piModes, plan, prRepos, refusal, resume, settle, shortCmd, startScript, suggest, tests, ticketSpaces, unsaved, where } from "./work.js";

const mono = () => settings().font_family || "JetBrains Mono";
const lit = (off, key) => off.has(key) === key.startsWith("cl:"); // a closed status's chip starts off
const TIMEOUT_MS = 60000;
const SOURCE = "tickets.source";
const OFF = "tickets.off"; // status chips flipped from their default: "st:<open status>" turned off, "cl:<closed status>" turned on
const VIEW = "tickets.view"; // "list" or "board"
const DRAFTS = "tickets.drafts"; // ticket key -> { comment?, description? }
const IMAGES = "tickets.images"; // cached image (app-home path) -> [width, height]
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const TWICE = 250; // a press that closes a dropdown also lands on its trigger
const FILTER_FROM = 10; // a dropdown this long gets a filter field
const SHOWN = 200; // a dropdown draws at most this many; typing narrows the rest
const [RESOLVED, CLOSED] = ["Resolved", "Closed"]; // Redmine's statuses Close resolved goes from and to
const IN_PROGRESS = "In Progress"; // the status Start work sets
const DOWNLOADS = "~/Downloads"; // where Save puts an attachment, on the source's machine
const [WORK, REPORTS, HOSTS] = ["tickets.work", "machines.reports", "machines.hosts"]; // as cards.js
const LOCAL = "machines.local"; // the local machine's Herdr name, picked in Machines' settings
const updateScript = () => String(/** @type {any} */ (shared("machines.update"))?.machines || "").trim(); // Machines' settings
const LATEST = 5; // a Work list shows this many until "Show all"
// Trackers keep a single line break; markdown would join the lines. Two spaces keep it.
const SOFT_BREAK = /([^\n])\n(?=[^\n])/g;
const WIDE = 760; // design px from which the list and the ticket sit side by side
const RAIL = 680; // design px of the ticket from which its fields sit in a rail beside its text
const TWO_UP = 540; // design px of a narrow ticket from which its fields go two to a line
const RECENT = 4; // Activity shows from the 4th-last comment on; the rest folds into "N earlier updates"
const HELP = ["j/k ticket", "enter/o open", "esc back", "v list/board", "s source", "r refresh", "C close resolved", "m maximize", "q close",
  "on a ticket: t title", "S status", "e description", "c comment", "ctrl-enter save/send", "w watch", "W start work / go to space / settle", "y copy link", "b browser",
  "in a list: j/k ↑↓ enter", "? keys"];

export default class Tickets extends View {
  init(_props, cx) {
    this.cards = props()?.view === "cards" ? new CardsView(this) : null;
    this.width = 0; // design px
    this.narrow = true;
    this.handle = cx.focus_handle();
    this.listScroll = ScrollHandle.new();
    this.mainScroll = ScrollHandle.new(); // the picked ticket's text, work and activity
    this.cursor = ""; // the ticket the keyboard is on
    this.menuAt = 0; // the open dropdown's option the keyboard is on
    this.help = false;
    this.shownKeys = []; // the tickets listed, as last drawn
    // "focus": leo-tabs showed the panel, or pane.go moved here (mod.json "focusable").
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.handle.focus();
        else if (command === "close-resolved") this.closeResolved(cx); // the confirm dialog's answer
        else if (command === "settle" && !this.cards) this.settleOffered(cx); // the Resolved toast, clicked
        else if (command === "open" && !this.cards) this.openAsked(cx); // a card without a folder
        cx.notify();
      }
    });
    this.sources = [];
    this.error = "";
    this.scripts = {}; // provider script file -> its text
    this.results = {}; // source name -> { state: "loading" | "ok" | "error", value: tickets, error }
    this.details = {}; // ticket key -> { state, value: detail, error }
    this.options = {}; // "<source>:<scope>:<attr>" -> { state, value: [{ id, name }], error }
    this.picked = "";
    this.opened = {}; // ticket key -> a ticket opened from a link that the list does not hold
    this.trail = []; // the tickets a link was followed from, latest last: Back returns to them
    this.editing = null; // on the picked ticket: the attr being typed, or "description"
    this.menu = null; // the open dropdown's attr
    this.closedAt = 0;
    this.saving = ""; // the attr (or "comment") on its way
    this.failed = ""; // why the last change did not go through
    this.copied = "";
    this.drag = null; // the key of the card being dragged
    this.moving = ""; // the key of the card whose status is changing
    this.toClose = null; // the tickets the confirm dialog lists, until it answers
    this.toSettle = null; // the ticket the Resolved toast offers to settle, until clicked
    this.settling = ""; // the picked ticket's unsaved work Settle waits for ("Settle anyway")
    this.confirm = ""; // the remove button waiting for its second press: "att:<id>", "rel:<id>", "watch:<id>"
    this.downloads = {}; // attachment id -> { state, value: path, error }
    this.images = {}; // "<source>:<attachment id>" -> { state, value: { path, width, height }, error }: images in the text
    this.textWidth = 0; // design px of the description, which images shrink to
    this.detailWidth = 0; // design px of the ticket: from RAIL its fields sit beside its text
    this.hover = ""; // the element the pointer is on, for what shows only then (a chevron, a remove button)
    this.showEmpty = false; // the ticket's empty fields unfolded
    this.allActivity = false; // the ticket's older updates unfolded
    this.relating = false; // the relation form open
    this.showFields = false; // a narrow ticket's fields unfolded
    this.prs = {}; // ticket id -> { state, value: gitea.py's PRs, error }
    this.workAll = new Set(); // the Work lists shown whole: "sessions", "tests"
    this.workOpen = false; // the Work section unfolded (the status line under the header sums it up)
    this.buildsOpen = false; // its build.py runs unfolded (the regression suites show first)
    this.tails = new Set(); // the test runs whose output tail is shown
    this.start = null; // Start work's form while open: { host, root, clone, path, state, env, pi } (pick(); root null: a new clone)
    this.machines = null; // hc machine ls's machines, once it answered: the laptop is picked from them (laptopOf())
    this.branch = InputState.new({ placeholder: "Branch" });
    this.branch.on("change", (_e, cx) => cx.notify());
    this.attaching = false;
    this.attachPath = InputState.new({ placeholder: "Path on the machine, e.g. ~/logs/run.txt" });
    this.attachPath.on("submit", (_e, cx) => this.attachTyped(cx));
    this.attachNote = InputState.new({ placeholder: "Description (optional)" });
    this.attachNote.on("submit", (_e, cx) => this.attachTyped(cx));
    this.relType = "relates";
    this.relTo = InputState.new({ placeholder: "#1234" });
    this.relTo.on("submit", (_e, cx) => this.relate(cx));
    this.relDelay = InputState.new({ placeholder: "days" });
    this.relDelay.on("submit", (_e, cx) => this.relate(cx));
    this.drafts = { ...(/** @type {object} */ (shared(DRAFTS)) || {}) };
    this.comment = TextareaState.new({ placeholder: "Add a comment", rows: 3 });
    this.comment.set_auto_grow(3, 12);
    this.comment.on("change", (_e, cx) => cx.notify());
    this.description = TextareaState.new({ rows: 12 });
    this.description.set_auto_grow(6, 30);
    // Ctrl+Enter in a box: the box's own Enter binding takes the key before the panel's on_key_down hears it,
    // so its submit (Enter with its modifiers) does the work.
    const onCtrlEnter = (state, then) => state.on("submit", (e, cx) => {
      if (!e.secondary) return;
      unbreak(state);
      then(cx);
      cx.notify();
    });
    onCtrlEnter(this.comment, (cx) => { if (this.comment.value().trim()) this.apply({ comment: this.comment.value().trim() }, cx); });
    onCtrlEnter(this.description, (cx) => this.apply({ attr: "description", value: this.description.value() }, cx));
    this.line = InputState.new();
    this.line.on("submit", (_e, cx) => this.saveEdit(cx));
    this.lines = TextareaState.new({ rows: 3 });
    this.lines.set_auto_grow(2, 10);
    onCtrlEnter(this.lines, (cx) => this.saveEdit(cx));
    this.search = InputState.new({ placeholder: "Filter…" });
    this.search.on("change", (_e, cx) => { this.menuAt = 0; cx.notify(); });
    this.search.on("submit", (_e, cx) => {
      const item = this.menuItems()[this.menuAt];
      if (item) this.pickOption(item, cx);
    });
    if (checking()) return;
    if (this.cards) cx.timer.every(TICK_MS, (cx) => this.cards.tick(cx));
    // The laptop, a ticket machine (the Machines panel does not list it); tried again until hc answers.
    // shortcut: Windows only; on native Linux (home, no andromeda) this computer is not offered: add it (machine
    // null, `""` for space.new) if work ever runs Herdr there.
    if (appHome().includes("\\")) cx.spawn(async (cx) => {
      for (;;) {
        try {
          const r = await hc(["machine", "ls", "--json"]);
          if (r.code === 0) {
            this.machines = JSON.parse(r.stdout).machines;
            cx.notify();
            return;
          }
        } catch { /* tried again */ }
        await cx.sleep(TICK_MS);
      }
    });
    cx.spawn(async (cx) => {
      const dir = `${appHome()}/mods/tickets`;
      const text = await readTextFile(`${dir}/sources.json`);
      ({ sources: this.sources, error: this.error } = text === null ? { sources: [], error: "sources.json not found" } : parseSources(text));
      for (const kind of new Set(this.sources.map((s) => s.kind))) {
        const file = PROVIDERS[kind].script;
        if (file) this.scripts[file] = await readTextFile(`${dir}/${file}`);
      }
      if (this.sources.some((s) => s.kind === "redmine")) this.scripts["gitea.py"] = await readTextFile(`${dir}/gitea.py`);
      if (this.cards) this.cards.tick(cx);
      else {
        this.refresh(cx);
        if (Date.now() - (shared(OPEN)?.at || 0) < 5000) this.openAsked(cx);
      }
    });
  }

  async close() {
    if (this.cards) return; // its drafts are a stale copy: the panel's own would be overwritten
    this.stash();
    setShared(DRAFTS, this.drafts);
  }

  /** The sources this window can run: here, or on a machine it knows. */
  shown() {
    const known = new Set(machines().map((m) => m.name));
    return this.sources.filter((s) => s.machine === null || known.has(s.machine));
  }

  current() {
    const shown = this.shown();
    return shown.find((s) => s.name === shared(SOURCE)) || shown[0];
  }

  off() {
    return new Set(/** @type {string[]} */ (shared(OFF) || []));
  }

  refresh(cx) {
    this.details = {};
    this.options = {};
    this.prs = {};
    const source = this.current();
    if (source) this.load(source, cx);
    cx.notify();
  }

  /** Reads the source's list; the old one stays shown until the new one is in. */
  load(source, cx) {
    const provider = PROVIDERS[source.kind];
    this.results[source.name] = { ...this.results[source.name], state: "loading", value: this.results[source.name]?.value || [] };
    cx.spawn(async (cx) => {
      const result = await run(source, provider.list(this.scripts[provider.script]), (out) => provider.parseList(out, source.name));
      this.results[source.name] = { value: this.results[source.name].value, ...result };
      // shortcut: a list already on its way when Resume claims a Resolved ticket's clone ends that claim; claim again then.
      if (source.kind === "redmine" && result.state === "ok") {
        const next = listed(shared(WORK), result.value, shared(REPORTS));
        if (JSON.stringify(next) !== JSON.stringify(shared(WORK) ?? null)) this.saveWork(next);
      }
      // A ticket picked before the list was read (openAsked) loads once it is in it.
      const picked = this.ticket();
      if (picked && !this.details[picked.key]) this.loadDetail(picked, cx);
      cx.notify();
    });
  }

  loadDetail(ticket, cx) {
    this.details[ticket.key] = { ...this.details[ticket.key], state: "loading" };
    cx.spawn(async (cx) => {
      await this.fetchDetail(ticket);
      cx.notify();
    });
  }

  /** Reads the ticket; a failed reload keeps what was shown, with the error over it. */
  async fetchDetail(ticket) {
    const source = this.sourceOf(ticket);
    const provider = PROVIDERS[source.kind];
    const result = await run(source, provider.view(ticket, this.scripts[provider.script]), provider.parseView);
    if (this.opened[ticket.key] && result.value?.ticket) Object.assign(this.opened[ticket.key], result.value.ticket);
    this.details[ticket.key] = result.state === "error" && this.details[ticket.key]?.value ? { ...this.details[ticket.key], state: "ok", error: result.error } : result;
    return this.details[ticket.key];
  }

  sourceOf(ticket) {
    return this.sources.find((s) => s.name === ticket.source);
  }

  choose(name, cx) {
    setShared(SOURCE, name);
    const source = this.current();
    if (!this.results[source.name]) this.load(source, cx);
    cx.notify();
  }

  /** Keeps the picked ticket's unsent comment and description. */
  stash() {
    if (!this.picked) return;
    const draft = { ...this.drafts[this.picked], comment: this.comment.value() };
    if (this.editing === "description") draft.description = this.description.value();
    if (!draft.comment) delete draft.comment;
    if (Object.keys(draft).length) this.drafts[this.picked] = draft;
    else delete this.drafts[this.picked];
  }

  /** Shows the ticket asked for (shared OPEN: a card's `key`, or the Redmine `ref` of leo-tabs' ticket button and the
   *  sanity toasts), and takes the keyboard. */
  openAsked(cx) {
    const asked = /** @type {any} */ (shared(OPEN));
    let key = asked?.key;
    if (!key && asked?.ref) {
      const redmine = this.shown().find((s) => s.kind === "redmine");
      if (!redmine) return;
      if (redmine !== this.current()) this.choose(redmine.name, cx);
      key = `${redmine.name}:${asked.ref}`;
    }
    if (!key) return;
    const source = this.current(), result = source && this.results[source.name];
    const ticket = (result?.value || []).find((x) => x.key === key);
    // Not one of mine: opened as a link from one of them is.
    const any = !ticket && result?.state === "ok" && asked?.ref && result.value[0];
    const linked = any && PROVIDERS[source.kind].linked?.(`${any.url.replace(/\/issues\/\d+$/, "")}/issues/${asked.ref}`, any);
    if (linked) this.opened[linked.key] ||= linked;
    if (ticket || linked) this.pick(ticket || this.opened[linked.key], cx);
    else { this.stash(); this.picked = key; } // the list is still loading: load() fetches its detail
    this.handle.focus();
  }

  /** Shows `ticket`; picked from the list (not `following` a link) it starts a new trail. */
  pick(ticket, cx, following = false) {
    if (!following) this.trail = [];
    if (ticket.key !== this.picked) {
      this.stash();
      this.picked = ticket.key;
      this.comment.set_value(this.drafts[ticket.key]?.comment || "");
      this.editing = null;
      this.menu = null;
      this.failed = "";
      this.confirm = "";
      this.attaching = false;
      this.relating = false;
      this.showEmpty = false;
      this.allActivity = false;
      this.workAll = new Set();
      this.tails = new Set();
      this.start = null;
      this.settling = "";
    }
    const d = this.details[ticket.key];
    if (!d || (d.state === "error" && !d.value)) this.loadDetail(ticket, cx);
    cx.notify();
  }

  // Ctrl-click passes the chip's row: only this one stays on, or all again if it already was.
  flip(key, cx, row) {
    const off = this.off();
    const turn = (k, on) => (on === k.startsWith("cl:") ? off.add(k) : off.delete(k));
    const solo = row && row.every((k) => (k === key) === lit(off, k));
    if (row) for (const k of row) turn(k, solo || k === key);
    else turn(key, !lit(off, key));
    setShared(OFF, [...off]);
    cx.notify();
  }

  /** Quotes comment `c` at the end of the comment box (providers' quoteOf(): as Redmine's Quote, read back as a reply
   *  to its author), then shows the box with the cursor after it. */
  quote(c, cx) {
    const quoted = quoteOf(c), text = this.comment.value().trimEnd(), next = text ? `${text}\n\n${quoted}` : quoted;
    this.comment.set_value(next);
    this.comment.set_selected_range({ start: next.length, end: next.length });
    this.comment.focus();
    this.mainScroll.scroll_to_item(1);
    cx.notify();
  }

  /** Copies `url` (a ticket's, or a comment's: `key` "c-<at>"), the button showing Copied for a while. */
  copy(url, key, cx) {
    cx.write_to_clipboard(url);
    this.copied = key;
    cx.timer.after(1500, (cx) => { this.copied = ""; cx.notify(); });
    cx.notify();
  }

  // Attachments, relations, watchers --------------------------------------

  /** Asks for a second press before `then` runs; the question goes away after a while. */
  confirmed(key, cx, then) {
    if (this.confirm === key) {
      this.confirm = "";
      return then();
    }
    this.confirm = key;
    cx.timer.after(3000, (cx) => { if (this.confirm === key) { this.confirm = ""; cx.notify(); } });
    cx.notify();
  }

  attachTyped(cx) {
    const path = this.attachPath.value().trim();
    if (!path) {
      this.failed = "Type the file's path on the machine";
      return cx.notify();
    }
    this.apply({ attach: [path], description: this.attachNote.value().trim() }, cx);
  }

  drop(paths, cx) {
    const source = this.current();
    const seen = paths.map((p) => dropped(p, source.machine));
    if (seen.includes(null)) {
      this.failed = `${source.machine} cannot read files dropped here: type their path on it instead`;
      return cx.notify();
    }
    this.apply({ attach: seen, description: "" }, cx);
  }

  save(attachment, cx) {
    const source = this.current();
    const provider = PROVIDERS[source.kind];
    this.downloads[attachment.id] = { state: "loading" };
    cx.spawn(async (cx) => {
      const result = await run(source, provider.download(attachment, DOWNLOADS, this.scripts[provider.script]), (out) => out.trim());
      this.downloads[attachment.id] = result;
      if (result.state === "ok") notify({ title: "Attachment saved", body: `${result.value} on ${source.machine || "this computer"}`, level: "info" });
      cx.notify();
    });
    cx.notify();
  }

  relate(cx) {
    const to = valueOf({ label: "Issue", type: "id", nullable: false }, this.relTo.value());
    const delayText = this.relDelay.value().trim();
    const timed = this.relType === "precedes" || this.relType === "follows";
    if (to.error || (timed && delayText && !/^-?\d+$/.test(delayText))) {
      this.failed = to.error || "The delay is a whole number of days";
      return cx.notify();
    }
    this.apply({ relate: this.relType, to: to.value, ...(timed && delayText && { delay: Number(delayText) }) }, cx);
  }

  /**
   * An image attachment where the text puts it. Markdown cannot draw it and image() reads only
   * files under the app's folder, which a mod writes only as text: the provider sends it as an SVG
   * holding the image, kept in cache/tickets/ (an attachment never changes).
   */
  // shortcut: the cache is never pruned; if it grows too big, delete cache/tickets/ in the app's folder
  // and the shared "tickets.images" (else the images it lists show empty).
  picture(t, x, a, cx) {
    const key = `${x.source}:${a.id}`;
    const got = this.images[key];
    if (!got) {
      this.images[key] = { state: "loading" };
      cx.spawn(async (cx) => {
        this.images[key] = await this.fetchImage(this.sourceOf(x), a, key);
        cx.notify();
      });
    }
    if (got?.state !== "ok") {
      return div().text_size(12).text_color(got?.state === "error" ? t.ansi1 : t.dim).child(got?.state === "error" ? `${a.name}: ${got.error}` : `Loading ${a.name}…`);
    }
    const { path, width, height } = got.value;
    const scale = Math.min(1, (this.textWidth || width) / width);
    return div().id(`img-${key}`).flex_none().cursor_pointer().on_click((_e, cx) => cx.open_url(a.url))
      .child(image(path).w(width * scale).h(height * scale));
  }

  async fetchImage(source, a, key) {
    const provider = PROVIDERS[source.kind];
    const path = `cache/tickets/${key.replace(/[^\w-]/g, "_")}.svg`;
    const sizes = /** @type {Record<string, number[]>} */ (shared(IMAGES) || {});
    if (sizes[path]) return { state: "ok", value: { path, width: sizes[path][0], height: sizes[path][1] } };
    const result = await run(source, provider.image(a, this.scripts[provider.script]), (out) => {
      const [, width, height] = /^<svg [^>]*?width="(\d+)" height="(\d+)"/.exec(out) || [];
      if (!+width || !+height) throw new Error("not an image");
      return { svg: out, width: +width, height: +height };
    });
    if (result.state === "error") return result;
    const { svg: text, width, height } = result.value;
    const file = `${appHome()}/${path}`;
    try {
      await writeTextFile(file, text, null);
    } catch (error) {
      // Already there (another window wrote it): fine; a read past 1 MiB rejects, it is there too.
      if ((await readTextFile(file).catch(() => "")) === null) return { state: "error", error: String(error.message || error) };
    }
    setShared(IMAGES, { ...(/** @type {object} */ (shared(IMAGES)) || {}), [path]: [width, height] });
    return { state: "ok", value: { path, width, height } };
  }

  // Work (Redmine tickets) -------------------------------------------------

  /** The ticket machines by host: the laptop first, then Machines' list (shared "machines.hosts"). cards.js too. */
  hosts() {
    const l = laptopOf(this.machines, shared(LOCAL)), list = /** @type {any[]} */ (shared(HOSTS) || []).filter((h) => h.host !== l?.host);
    return new Map([...(l ? [l] : []), ...list].map((h) => [h.host, h]));
  }

  /** Shared `key` read once per render: shared() copies the value on every call, and the work state and machine
   *  reports are ~300 KB each; a render reading them per machine and per row ran past the app's render budget (~50 ms,
   *  then "This view could not be re-rendered: interrupted"). Writes read shared() itself. */
  read(key) {
    const cache = (this.reads ||= new Map());
    if (!cache.has(key)) cache.set(key, shared(key));
    return cache.get(key);
  }

  /** Ticket `id`'s work (work.js model()), worked out once per render: each model() walks every ticket's history. */
  workOf(id) {
    return (this.memo ||= model(this.read(WORK), this.read(REPORTS)))[id];
  }

  saveWork(state) {
    this.memo = null;
    this.reads = null;
    setShared(WORK, state);
  }

  /** Ticket `id`'s open "#id" space and its Pi (the latest to change when several; null: none), or null. */
  openSpace(id) {
    const space = ticketSpaces(spaces(), id)[0];
    const pis = space ? agents().filter((a) => a.space === space.id && a.app === "pi") : [];
    return space ? { space, pi: pis.sort((a, b) => b.seq - a.seq)[0] || null } : null;
  }

  /** The ticket's main action (the header's accent button and W): Settle once Resolved with something to settle;
   *  Go to space while its space has a Pi (Resume would start a second Pi on the same session); else Start work
   *  (Resume work once it has history), which opens its form. */
  mainAction(x) {
    const id = String(x.ref), open = this.openSpace(id);
    if (x.status === RESOLVED && this.settlePlan(id)) return { label: "Settle", tip: "Close its space and free its clone", go: (cx) => this.settleClicked(x, cx) };
    if (open?.pi) return { label: open.space.active ? "Go to Pi" : "Go to space", tip: `Pi is open in ${open.space.name}`, go: () => this.goTo(open), other: true };
    return { label: this.history(x) ? "Resume work" : "Start work", go: (cx) => this.toggleStart(x, cx), form: true };
  }

  /** Shows the ticket's space, its Pi focused (a maximized panel steps aside by itself: leo-tabs, another tab picked). */
  goTo({ space, pi }) {
    runCommand("space.select", { id: space.id });
    if (pi) runCommand("pane.focus", { pane: pi.pane });
  }

  /** Machine `host` for people, with the clone at `root` when it has several (work.js where()). */
  where(host, root) {
    return where(this.hosts(), this.read(REPORTS), host, root);
  }

  /** Runs bash `script` in a new tab on Herdr machine `machine`, in a space in folder `root` if one is, else a new one. */
  tab(machine, root, dir, name, script) {
    const space = spaces().find((s) => s.machine === machine && inside(s.folder, root));
    const argv = ["bash", "-lc", script];
    if (space) runCommand("tab.new", { space: space.id, name, argv, folder: dir });
    else runCommand("space.new", { machine, tab: name, argv, folder: dir });
  }

  /** Reopens a Pi session in a new tab on its machine. */
  reopen(e, machine) {
    const { dir, script } = resume(e);
    this.tab(machine, e.root, dir, `#${e.ticket}`, script);
  }

  /** The Herdr machines Start work offers, laptop first. */
  workHosts() {
    return [...this.hosts().values()].filter((h) => h.name).map((h) => h.host);
  }

  /** Machine `host`'s pick() for the picked ticket: the clone Start work uses there and its state. */
  pickOn(host) {
    const work = this.read(WORK), id = String(this.ticket()?.ref);
    return { host, ...pick(id, this.workOf(id), this.read(REPORTS), host, work?.claims) };
  }

  /** Opens Start work's form on the suggested machine (or closes it); `away`: not one the ticket claims a clone on. */
  toggleStart(x, cx, away = false) {
    if (this.start) this.start = null;
    else {
      const work = shared(WORK), id = String(x.ref), all = this.workHosts();
      const on = new Set(claimedElsewhere(work?.claims, id, "").map((k) => k.slice(0, k.indexOf(":"))));
      const hosts = away ? all.filter((h) => !on.has(h)) : all;
      this.startAt(suggest(id, this.workOf(id), shared(REPORTS), hosts.length ? hosts : all, work?.claims) || {}, cx);
    }
    cx.notify();
  }

  /** Start work with `p` (pick() on its host): the clone's env (a new clone: the machine's first one's, else its
   *  gen), the plan's branch and Pi's default start. */
  startAt(p, cx) {
    const first = /** @type {any} */ (this.read(REPORTS))?.[p.host]?.report?.andromeda?.[0];
    this.start = { ...p, env: (p.root ? this.startFolder(p)?.env : first?.env || this.hosts().get(p.host)?.gen?.toLowerCase()) || "",
      update: !!updateScript() && !this.hosts().get(p.host)?.laptop, free: true };
    const next = this.ticket() && this.startPlan(this.ticket());
    this.start.pi = next?.modes[0] || "fresh";
    if (next) this.branch.set_value(next.branch);
    this.confirm = "";
    cx.notify();
  }

  /** The andromeda clone (as last probed) Start work is on; a new clone: { name, path } only. */
  startFolder({ host, root, clone, path } = this.start || {}) {
    if (!root) return clone ? { name: clone, path } : undefined;
    return /** @type {any} */ (this.read(REPORTS))?.[host]?.report?.andromeda?.find((a) => a.path === root);
  }

  /** Start work's plan on the form's folder (work.js plan(): case, branch), the ticket's history and last session,
   *  and how Pi may start there (piModes(), the default first). */
  startPlan(x) {
    const id = String(x.ref), w = this.workOf(id);
    const p = plan(id, x.title, w, this.prs[id]?.value, this.startFolder()), last = w?.sessions[0];
    return { ...p, history: this.history(x), last, modes: piModes(p.case, last, this.start?.host, this.start?.root) };
  }

  /** True once the ticket was worked on (a folder or a session): Start work reads "Resume work". */
  history(x) {
    const w = this.workOf(String(x.ref));
    return !!(w?.folders.length || w?.sessions.length);
  }

  /** Runs Start work's script in the ticket's own new space on the machine (a new clone: from its home), claims the
   *  clone, unsettles the ticket and sets it In Progress. */
  // shortcut: the refusal reads the last probe (up to 3 min old), the confirmation says what --force resets;
  // have the script check `git status` itself if that ever bites.
  startWork(x, cx) {
    const { host, env, pi, clone, update, free } = this.start, a = this.startFolder(), id = String(x.ref), machine = this.hosts().get(host)?.name;
    if (!a || !machine) return;
    // Moved here: its spaces on the other machines close (their Pi ends; sessions stay on disk), their claims end.
    const away = free ? claimedElsewhere(shared(WORK)?.claims, id, host) : [];
    if (away.length) for (const s of ticketSpaces(spaces(), id)) if (s.machine !== machine) runCommand("space.close", { id: s.id, confirmed: true });
    const p = this.startPlan(x), branch = p.case === 1 ? p.branch : this.branch.value().trim();
    const script = startScript(a, { id, subject: x.title, env, branch, case: p.case, pi, session: p.last, clone: !!clone, update: update ? updateScript() : "" });
    // A new clone does not exist yet: its terminal starts in the machine's home, the script clones it there. Else in
    // rom, where Pi runs: the shell left once Pi exits is there too.
    const dir = clone ? a.path.replace(/\/[^/]+$/, "") : `${a.path}/rom`;
    // The ticket's space if it is still open there (a second Resume), else its own new one.
    const open = ticketSpaces(spaces(), id).find((s) => s.machine === machine);
    if (open) {
      runCommand("tab.new", { space: open.id, name: `#${id}`, argv: ["bash", "-lc", script], folder: dir });
      runCommand("space.select", { id: open.id });
    } else runCommand("space.new", { name: `#${id} ${x.title}`, machine, folder: dir, argv: ["bash", "-lc", script] });
    this.start = null;
    const state = settle(shared(WORK), id, null);
    for (const k of away) delete state.claims[k];
    state.claims[keyOf(host, a.path)] = id;
    this.saveWork(merge(state, shared(REPORTS)));
    cx.notify();
    if (x.status === IN_PROGRESS) return;
    cx.spawn(async (cx) => {
      const { change, error } = await this.statusChange(x, IN_PROGRESS);
      if (error) this.failed = error;
      else await this.send(x, change, cx);
      cx.notify();
    });
  }

  /** Start work's form: machine, env, branch and Pi, then why the machine is refused or what will happen. */
  // shortcut: "about 6 GB" is ~/andromeda on the laptop once extracted and built (du); probe the free space if a
  // machine ever runs out.
  startForm(t, x) {
    const s = this.start, a = this.startFolder(), id = String(x.ref), p = this.startPlan(x);
    const piOnly = !!a && p.case === 1;
    // The machines it moves from, and the work there that a move would leave behind (Settle's check).
    const away = s.host ? claimedElsewhere(this.read(WORK)?.claims, id, s.host) : [];
    const from = [...new Set(away.map((k) => k.slice(0, k.indexOf(":"))))];
    const w = this.workOf(id), place = (host, root) => this.where(host, root);
    const left = s.free && from.length ? unsaved({ ...w, folders: (w?.folders || []).filter((f) => from.includes(f.host)) }, this.read(REPORTS), id, place) : "";
    const names = from.map((h) => this.where(h)).join(", ");
    const why = !s.host ? "No machine: is the Machines panel's list empty?" : !a ? `${this.where(s.host)}: ${s.state}`
      : left ? `Push first, or keep it on ${names}: ${left}`
      : this.prs[id]?.state === "loading" ? "Looking for PRs…" : piOnly ? ""
      : (s.root && refusal(a)) || (!s.env ? "Pick an env" : !/^\S+$/.test(this.branch.value().trim()) ? "Type a branch (no spaces)" : "");
    const asking = this.confirm === "start";
    // One sentence: what it is for, not its steps (the refusals above say what stops it).
    const moves = s.free && from.length > 0;
    const what = piOnly ? `Opens Pi on ${this.where(s.host, s.root)}`
      : s.clone ? `Makes a new clone on ${this.where(s.host)} (about 6 GB) and sets it up for work` : `Sets up ${this.where(s.host, s.root)} for work`;
    const note = why || `${asking ? "Sure? " : ""}${what}${moves ? `, moving the ticket from ${names}` : ""}.`;
    // Only Pi opens: no question, unless a space elsewhere closes.
    const go = (cx) => (piOnly && !moves ? this.startWork(x, cx) : this.confirmed("start", cx, () => this.startWork(x, cx)));
    const pick = (attr, w) => div().w(w).flex_none().child(this.dropdown(t, this.entry(attr), true));
    const label = asking ? "Confirm" : s.clone ? "New clone" : moves ? "Move here" : piOnly ? "Open Pi" : p.history ? "Resume work" : "Start work";
    return v_flex().gap(8).p(10).rounded(8).border(1).border_color(t.border).text_size(12)
      .child(h_flex().gap(6).flex_wrap().items_center()
        .child(pick("start_machine", 240)).when(!piOnly, (el) => el.child(pick("start_env", 80))
          .child(div().flex_1().min_w(200).rounded(6).border(1).border_color(t.input).bg(t.surface).px(6)
            .child(Input.new(this.branch).w_full().text_size(12))))
        .when(p.modes.length > 1, (el) => el.child(pick("start_pi", 170)))
        // Not on the laptop: its dotfiles are the repo being edited.
        .when(!!s.host && !this.hosts().get(s.host)?.laptop && !!updateScript(), (el) => el.child(
          button(t, "start-update", s.update ? "✓ Update first" : "Update first", true, (cx) => { s.update = !s.update; cx.notify(); })))
        // Also on another machine: moving frees it there; off, the ticket stays on both.
        .when(from.length > 0, (el) => el.child(
          button(t, "start-free", `${s.free ? "✓ " : ""}Free ${names}`, true, (cx) => { s.free = !s.free; this.confirm = ""; cx.notify(); }))))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).whitespace_normal().text_color(why || asking ? t.ansi1 : t.muted).child(note))
        .child(button(t, "start-cancel", "Cancel", true, (cx) => this.toggleStart(x, cx)))
        .child(button(t, "start-go", label, !why && !this.saving, go, true)));
  }

  // Settle -----------------------------------------------------------------

  /** What Settle would do for ticket `id` now: its "#id" spaces and the unsaved work it waits for; null when it has
   *  neither a space, a live folder nor a claim (nothing to settle). */
  settlePlan(id) {
    const w = this.workOf(id), open = ticketSpaces(spaces(), id);
    if (!open.length && !w?.folders.some((f) => f.live) && !Object.values(this.read(WORK)?.claims || {}).includes(id)) return null;
    return { spaces: open, why: unsaved(w, this.read(REPORTS), id, (host, root) => this.where(host, root)) };
  }

  /** Settles ticket `id`: closes its "#id" spaces (Pi sessions stay on disk), ends its claims, records the
   *  time. Returns the unsaved work it waits for instead ("" when settled or nothing to settle), unless `anyway`. */
  // shortcut: like Start work's refusal, it reads the last probe (up to 3 min old).
  settleTicket(id, anyway = false) {
    const p = this.settlePlan(id);
    if (!p) return "";
    if (p.why && !anyway) return p.why;
    for (const s of p.spaces) runCommand("space.close", { id: s.id, confirmed: true });
    this.saveWork(merge(settle(shared(WORK), id, Math.floor(Date.now() / 1000)), shared(REPORTS)));
    return "";
  }

  /** Settle in the Work section: done, or the unsaved work shown with "Settle anyway". */
  settleClicked(x, cx, anyway = false) {
    this.settling = this.settleTicket(String(x.ref), anyway);
    cx.notify();
  }

  /** Set to Resolved from the panel: a toast offers Settle when there is something to settle. */
  offerSettle(x) {
    if (!this.settlePlan(String(x.ref))) return;
    this.toSettle = x;
    notify({ title: `${x.id} resolved: settle it?`, body: "Click to close its space", level: "info", action: { name: "tickets.settle" } });
  }

  /** The toast was clicked: shows the ticket and settles it (or says what waits). */
  settleOffered(cx) {
    const x = this.toSettle;
    this.toSettle = null; // another window's copy, which offered nothing, does nothing
    if (!x) return;
    this.pick(x, cx);
    this.settleClicked(x, cx);
  }

  /** The ticket's PRs, read once (gitea.py on the source's machine, ~2.5 s per repo). */
  prsOf(x, w, cx) {
    const id = String(x.ref);
    if (!this.prs[id]) {
      this.prs[id] = { state: "loading" };
      cx.spawn(async (cx) => {
        const argv = ["python3", "-c", this.scripts["gitea.py"], "prs", id, JSON.stringify(prRepos(w))];
        this.prs[id] = await run(this.sourceOf(x), argv, (out) => JSON.parse(out));
        // Start work's case and branch depend on them (all merged: a new branch).
        if (this.start && String(this.ticket()?.ref) === id) this.startAt(this.start, cx);
        cx.notify();
      });
    }
    return this.prs[id];
  }

  /** The ticket's work as labelled groups (Machines, Pull requests, Tests, Sessions), the attachments' row style: what
   *  it is on a line that wraps, then a muted line of when, where and how long. A list shows its latest LATEST until
   *  "Show all"; an empty group is left out, but Machines says "Not worked on yet". */
  work(t, x, heading, cx) {
    const id = String(x.ref), hosts = this.hosts();
    const w = this.workOf(id) || { folders: [], sessions: [], runs: [] };
    const prs = this.prsOf(x, w, cx);
    const runs = grouped(tests(w.runs, prs.value));
    const fig = (text, color = t.muted) => div().flex_none().font_family(mono()).text_size(12).text_color(color).child(text);
    const meta = (...parts) => h_flex().gap(6).flex_wrap().items_center().text_size(12).text_color(t.muted)
      .children(parts.filter(Boolean).flatMap((p, i) => (i ? [div().text_color(t.dim).child("·"), p] : [p])));
    const stamp = (secs) => fig(when(secs * 1000).slice(5));
    // "11-26 16:24", "11-26 16:24–18:02" (same day), "11-26 16:24 – 11-27 09:10".
    const span = (a, b) => {
      const [x, y] = [when(a * 1000).slice(5), when(b * 1000).slice(5)];
      return x === y ? x : x.slice(0, 5) === y.slice(0, 5) ? `${x}–${y.slice(6)}` : `${x} – ${y}`;
    };
    const wraps = (text, mono_ = false) => div().flex_1().min_w(0).whitespace_normal()
      .when(mono_, (el) => el.font_family(mono()).text_size(12.5)).child(text);
    // A row: its line (left) and an optional end (right), the meta line under it.
    const row = (key, line, end, under, onClick, tip) => v_flex().id(key).px(6).py(5).gap(2).rounded(6).min_w(0)
      .when(!!onClick, (el) => el.cursor_pointer().hover((s) => s.bg(t.surface)).on_click((_e, cx) => onClick(cx)).tooltip(tip))
      .child(h_flex().gap(10).items_start().min_w(0).child(line).when(!!end, (el) => el.child(end)))
      .when(!!under, (el) => el.child(under));
    const flip = (set, key, cx) => { if (!set.delete(key)) set.add(key); cx.notify(); };
    const latest = (key, list) => (this.workAll.has(key) ? list : list.slice(0, LATEST));
    const more = (key, n) => n > LATEST && h_flex().id(`work-all-${key}`).h(26).px(6).gap(6).items_center().text_size(12.5).text_color(t.muted)
      .cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => flip(this.workAll, key, cx))
      .child(svg(PI(this.workAll.has(key) ? "chevron-down" : "chevron-right")).size(13))
      .child(this.workAll.has(key) ? "Show fewer" : `Show all ${n}`);
    const group = (title, n, rows) => v_flex().gap(2)
      .child(h_flex().h(24).gap(6).items_center().text_size(12.5).text_color(t.muted).child(title).when(n > 0, (el) => el.child(fig(String(n)))))
      .child(v_flex().mx(-6).children(rows.filter(Boolean)));

    // Machines: where it was worked on, with the ticket's branches there.
    const machines = group("Machines", 0, w.folders.length ? w.folders.map((f) => row(`wf-${keyOf(f.host, f.root)}`,
      wraps(this.where(f.host, f.root)),
      f.live ? fig("now", t.foreground) : fig(span(f.first, f.last)),
      v_flex().gap(1).children(Object.entries(f.branches).map(([repo, branch]) =>
        h_flex().gap(8).min_w(0).font_family(mono()).text_size(12).text_color(t.muted)
          .child(div().flex_none().w(44).text_color(t.dim).child(repo)).child(div().flex_1().min_w(0).whitespace_normal().child(branch))))))
      : [div().px(6).text_size(12.5).text_color(t.dim).child("Not worked on yet")]);

    // Pull requests: the title, then repo, number and state.
    const prRows = prs.state === "loading" ? [row("pr-loading", h_flex().gap(8).text_color(t.muted).child(div().frames(SPINNER, 90)).child("Looking for PRs…"))]
      : prs.state === "error" ? [row("pr-error", wraps(prs.error).text_color(t.ansi1))]
      : (prs.value || []).map((pr) => row(`pr-${pr.repo}-${pr.number}`, wraps(pr.title), null,
        meta(div().child(pr.repo.split("/").pop()), fig(`#${pr.number}`), div().text_color(pr.state === "open" ? t.foreground : t.muted).child(pr.state)),
        (cx) => cx.open_url(pr.url), "Open in Gitea"));
    const pulls = prRows.length > 0 && group("Pull requests", prs.value?.length || 0, prRows);

    // Tests: the regression suites (sanity runs, buildbot's), then build.py runs folded under their own heading. A row:
    // what ran and its (latest) result as an icon, then when, where, how long and how often ("3 runs · 1 failed"); a
    // click shows the latest output or opens the report.
    const testRow = (r) => {
      const key = `${r.kind}-${r.host || r.repo}-${r.t}-${r.build ?? ""}`;
      const [what, result] = outcome(t, r);
      const [where, figure] = r.kind === "build" ? ["buildbot", `#${r.build}`] : [this.where(r.host, r.root), r.kind === "run" ? took(r.secs) : ""];
      const click = r.url ? (cx) => cx.open_url(r.url) : r.tail ? (cx) => flip(this.tails, key, cx) : null;
      return v_flex()
        .child(row(`wt-${key}`, wraps(what, r.kind !== "build"), resultMark(t, `wr-${key}`, result),
          meta(stamp(r.t), div().child(where), figure && fig(figure),
            r.count > 1 && div().child(`${r.count} runs${r.fails ? ` · ${r.fails} failed` : ""}`)), click, r.url ? "Open the report" : "Show the output"))
        .when(this.tails.has(key), (el) => el.child(v_flex().mx(6).mb(6).px(10).py(6).rounded(8).bg(mix(t.background, t.surface, 0.5))
          .font_family(mono()).text_size(12).text_color(t.muted).children(r.tail.split("\n").map((l) => div().child(l)))));
    };
    const suites = runs.filter((r) => !isBuildRun(r)), builds = runs.filter(isBuildRun);
    const tested = suites.length > 0 && group("Tests", suites.length, [...latest("tests", suites).map(testRow), more("tests", suites.length)]);
    const buildsHead = h_flex().id("work-builds").gap(6).items_center().cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.buildsOpen = !this.buildsOpen; cx.notify(); })
      .child(svg(PI(this.buildsOpen ? "chevron-down" : "chevron-right")).size(13)).child("build.py runs");
    const built = builds.length > 0 && group(buildsHead, builds.length,
      this.buildsOpen ? [...latest("builds", builds).map(testRow), more("builds", builds.length)] : []);

    // Sessions: when and where it started, then its folder; a click reopens it (released machines: nowhere to).
    const sessionRows = latest("sessions", w.sessions).map((e) => {
      const on = hosts.get(e.host)?.name;
      const sub = inside(e.cwd, e.root) && e.cwd !== e.root ? e.cwd.slice(e.root.length + 1) : "";
      return row(`ws-${e.host}-${e.t}`, h_flex().flex_1().min_w(0).gap(8).items_center().child(stamp(e.t).text_color(t.foreground)).child(wraps(this.where(e.host, e.root))),
        on && div().flex_none().text_size(12.5).text_color(t.muted).child("Reopen"),
        sub && meta(fig(sub)), on && (() => this.reopen(e, on)), "Reopen in a new tab on its machine");
    });
    const sessions = w.sessions.length > 0 && group("Pi sessions", w.sessions.length, [...sessionRows, more("sessions", w.sessions.length)]);

    // Settle: offered while there is a space or a live clone (once Resolved, the header's main action), else when it was.
    const settleable = !!this.settlePlan(id);
    const settled = settleable ? x.status !== RESOLVED && button(t, "settle", "Settle", !this.saving, (cx) => this.settleClicked(x, cx))
      : w.settled && div().flex_none().text_size(12.5).text_color(t.muted).child(`Settled ${when(w.settled * 1000).slice(5)}`);
    // Folded: the status line under the header says where it is and its PR.
    const fold = h_flex().id("work-fold").gap(6).items_center().cursor_pointer()
      .on_click((_e, cx) => { this.workOpen = !this.workOpen; cx.notify(); })
      .child(div().text_color(t.muted).child(svg(PI(this.workOpen ? "chevron-down" : "chevron-right")).size(13))).child("Work");
    return v_flex()
      .child(heading(fold, "", settled || null))
      .when(this.workOpen, (el) => el.child(v_flex().gap(14).child(machines).when(!!pulls, (el) => el.child(pulls)).when(!!tested, (el) => el.child(tested))
        .when(!!built, (el) => el.child(built)).when(!!sessions, (el) => el.child(sessions))));
  }

  /** The status line under the state row: where the ticket is live (machine, rom branch) and the PR that matters,
   *  between short rules as the chat's status bar (narrow: one to a line, as a rule would dangle
   *  at the end of a wrapped one); the folded Work section has the rest. */
  glanceLine(t, x, cx, wide) {
    const w = this.workOf(String(x.ref));
    if (!w) return null;
    const g = glance(w, this.prsOf(x, w, cx).value);
    const mono_ = (text, color = t.muted) => div().min_w(0).truncate().font_family(mono()).text_size(12).text_color(color).child(text);
    const link = (el, tip, url) => el.rounded(5).px(4).mx(-4).cursor_pointer().hover((s) => s.bg(t.surface)).tooltip(tip).on_click((_e, cx) => cx.open_url(url));
    const parts = [];
    if (g.live.length) {
      const f = g.live[0], branch = f.branches.rom || Object.values(f.branches)[0];
      parts.push(h_flex().min_w(0).gap(6).items_center()
        .child(div().flex_none().text_color(t.foreground).child(this.where(f.host, f.root)))
        .when(!!branch, (el) => el.child(mono_(branch)))
        .when(g.live.length > 1, (el) => el.child(mono_(`+${g.live.length - 1}`, t.dim).flex_none())));
    }
    if (g.pr) {
      parts.push(link(h_flex().id("glance-pr").flex_none().gap(6).items_center(), g.pr.title, g.pr.url)
        .child(div().child(`PR ${g.pr.repo.split("/").pop()}`)).child(mono_(`#${g.pr.number}`).flex_none())
        .child(div().text_color(g.pr.state === "open" ? t.foreground : t.muted).child(g.pr.state))
        .when(g.more > 0, (el) => el.child(mono_(`+${g.more}`, t.dim).flex_none())));
    }
    if (!parts.length) return null;
    if (!wide) return v_flex().mt(8).gap(4).text_size(12.5).text_color(t.muted).min_w(0).children(parts.map((p) => p.min_h(20)));
    const rule = () => div().w(1).h(12).flex_none().bg(t.border);
    return h_flex().mt(8).h(22).gap(10).items_center().text_size(12.5).text_color(t.muted).min_w(0)
      .children(parts.flatMap((p, i) => (i ? [rule(), p] : [p])));
  }

  // Dropdowns -------------------------------------------------------------

  /** A form entry, or one of the dropdowns that are not attributes: a relation's type, adding a watcher. */
  entry(attr) {
    const value = this.details[this.picked]?.value;
    if (attr === "relation_type") {
      return {
        attr, type: "select", options: RELATIONS, value: this.relType, text: RELATIONS.find((r) => r.id === this.relType).name,
        pick: (o, cx) => { this.relType = o.id; cx.notify(); },
      };
    }
    if (attr === "watcher") {
      return {
        attr, type: "select", optionsAttr: "assigned_to_id", value: null, text: "Add watcher…", placeholder: true, busyWith: "watch",
        exclude: new Set((value?.watchers || []).map((w) => w.id)),
        pick: (o, cx) => this.apply({ watch: o.id }, cx),
      };
    }
    if (attr.startsWith("start_") && this.start) {
      const reports = /** @type {any} */ (this.read(REPORTS)) || {}, s = this.start, a = this.startFolder();
      if (attr === "start_machine") {
        // Each row says the machine's state; the clone comes with it (pick()).
        return { attr, type: "select", value: s.host, text: s.host ? this.where(s.host, s.root) : "Machine…", placeholder: !s.host,
          options: this.workHosts().map((host) => ({ id: host, name: this.where(host), note: this.pickOn(host).state })),
          pick: (o, cx) => this.startAt(this.pickOn(o.id), cx) };
      }
      if (attr === "start_pi") {
        const names = { resume: "Resume last session", fork: "Fork last session", fresh: "New session" };
        return { attr, type: "select", value: s.pi, text: names[s.pi],
          options: this.startPlan(this.ticket()).modes.map((m) => ({ id: m, name: names[m] })),
          pick: (o, cx) => { s.pi = o.id; cx.notify(); } };
      }
      // A new clone: the envs of the machine's first clone.
      // shortcut: a machine with no clone at all offers Machines' GENS (to4, to5); read them from there if one is added.
      const c = s.root ? a : reports[s.host]?.report?.andromeda?.[0];
      return { attr, type: "select", value: s.env, text: s.env || "Env…", placeholder: !s.env,
        options: (c?.envs?.length ? c.envs : c?.env ? [c.env] : ["to4", "to5"]).map((e) => ({ id: e, name: e })),
        pick: (o, cx) => { s.env = o.id; this.confirm = ""; cx.notify(); } };
    }
    return value?.form.find((f) => f.attr === attr);
  }

  optionsKey(attr) {
    const ticket = this.ticket();
    return `${ticket.source}:${this.details[ticket.key].value.scope}:${attr}`;
  }

  /** The open dropdown's options, filtered by what was typed; a nullable one starts with none. */
  menuItems() {
    const entry = this.menu && this.entry(this.menu);
    if (!entry) return [];
    const all = entry.options || this.options[this.optionsKey(entry.optionsAttr || entry.attr)]?.value || [];
    const query = this.search.value().trim().toLowerCase();
    return [...(entry.nullable ? [{ id: "", name: "(none)" }] : []), ...all]
      .filter((o) => !entry.exclude?.has(o.id) && (!query || o.name.toLowerCase().includes(query)));
  }

  toggleMenu(entry, cx) {
    const reopens = this.menu === null && Date.now() - this.closedAt < TWICE;
    if (this.menu === entry.attr || reopens) return this.closeMenu(cx);
    this.menu = entry.attr;
    this.menuAt = 0;
    this.editing = null;
    this.search.set_value("");
    cx.timer.after(50, () => this.focusSearch());
    const attr = entry.optionsAttr || entry.attr;
    const key = this.optionsKey(attr);
    if (!entry.options && this.options[key]?.state !== "ok" && this.options[key]?.state !== "loading") {
      const ticket = this.ticket();
      const source = this.sourceOf(ticket);
      const provider = PROVIDERS[source.kind];
      this.options[key] = { state: "loading" };
      cx.spawn(async (cx) => {
        const argv = provider.options(ticket, this.details[ticket.key].value, attr, this.scripts[provider.script]);
        this.options[key] = await run(source, argv, (out) => JSON.parse(out));
        this.focusSearch();
        cx.notify();
      });
    }
    cx.notify();
  }

  /** Typing filters a long dropdown; a short one has no field, and the keys stay with the panel (j/k, Enter). */
  focusSearch() {
    const entry = this.menu && this.entry(this.menu);
    const all = entry && (entry.options || this.options[this.optionsKey(entry.optionsAttr || entry.attr)]?.value);
    if (all && all.length >= FILTER_FROM) this.search.focus();
  }

  closeMenu(cx) {
    if (this.menu === null) return;
    this.menu = null;
    this.closedAt = Date.now();
    this.handle.focus();
    cx.notify();
  }

  /** A key on the panel (`name`: the character typed, else the key's name); true when taken. */
  key(e, cx) {
    const name = e.key_char && e.key_char.trim() ? e.key_char : e.key;
    const typing = !this.handle.is_focused();
    if (this.menu) {
      const items = this.menuItems();
      const by = { down: 1, up: -1, ...(!typing && { j: 1, k: -1 }) }[name];
      if (by) this.menuAt = Math.max(0, Math.min(Math.min(items.length, SHOWN) - 1, this.menuAt + by));
      else if (name === "enter" && !typing) { if (items[this.menuAt]) this.pickOption(items[this.menuAt], cx); }
      else if (name === "escape") this.closeMenu(cx);
      else return false;
      return true;
    }
    const ticket = this.ticket();
    const value = ticket && this.details[ticket.key]?.value;
    if (name === "escape") {
      if (this.editing) this.cancel(cx);
      else if (typing) this.handle.focus();
      else if (this.picked) this.back(cx);
      else return false;
      return true;
    }
    if (typing || e.modifiers.control || e.modifiers.alt || e.modifiers.platform) return false;
    const keys = this.shownKeys, at = keys.indexOf(this.cursor);
    if (name === "j" || name === "k" || name === "down" || name === "up") {
      const next = keys[Math.max(0, Math.min(keys.length - 1, at + (name === "j" || name === "down" ? 1 : -1)))];
      if (!next) return true;
      this.cursor = next;
      this.listScroll.scroll_to_item(keys.indexOf(next));
      // Wide: the ticket shows beside the list as the keyboard moves; narrow: it would hide the list.
      if (!this.narrow || this.picked) this.pick(this.find(next), cx);
    } else if (name === "enter" || name === "o") { if (this.find(this.cursor)) this.pick(this.find(this.cursor), cx); }
    else if (name === "v" && !this.narrow) setShared(VIEW, shared(VIEW) === "board" ? "list" : "board");
    else if (name === "s") {
      const sources = this.shown(), i = sources.indexOf(this.current());
      if (sources.length > 1) this.choose(sources[(i + 1) % sources.length].name, cx);
    } else if (name === "r") this.refresh(cx);
    else if (name === "C") this.askCloseResolved();
    else if (name === "m") runCommand("leo-tabs.max");
    else if (name === "q") runCommand("leo-tabs.tickets");
    else if (name === "?") this.help = !this.help;
    else if (!value || this.saving) return false;
    else if (name === "t") { const title = value.form.find((f) => f.place === "title"); if (title) this.edit(title, cx); }
    else if (name === "S") { const status = value.form.find((f) => f.place === "status"); if (status) this.toggleMenu(status, cx); }
    else if (name === "e") this.edit({ attr: "description", value: value.description }, cx);
    else if (name === "c") this.comment.focus();
    else if (name === "w" && value.me && value.watchers) this.apply(value.watchers.some((w) => w.id === value.me) ? { unwatch: value.me } : { watch: value.me }, cx);
    else if (name === "W" && this.sourceOf(ticket)?.kind === "redmine") this.mainAction(ticket).go(cx);
    else if (name === "y") this.copy(ticket.url, ticket.key, cx);
    else if (name === "b") cx.open_url(ticket.url);
    else return false;
    return true;
  }

  /** A ticket of the current source's list, by key. */
  find(key) {
    return (this.results[this.current()?.name]?.value || []).find((x) => x.key === key);
  }

  pickOption(option, cx) {
    const entry = this.entry(this.menu);
    this.closeMenu(cx);
    if (entry?.pick) entry.pick(option, cx);
    else if (entry && option.id !== entry.value) this.apply({ attr: entry.attr, value: option.id }, cx);
  }

  // Typing in place -------------------------------------------------------

  edit(entry, cx) {
    this.editing = entry.attr;
    this.menu = null;
    this.failed = "";
    const several = entry.type === "long" || entry.type === "lines";
    const state = entry.attr === "description" ? this.description : several ? this.lines : this.line;
    state.set_value(entry.attr === "description" ? (this.drafts[this.picked]?.description ?? entry.value) : String(entry.value ?? ""));
    state.focus();
    cx.notify();
  }

  cancel(cx) {
    if (this.editing === "description" && this.drafts[this.picked]) delete this.drafts[this.picked].description;
    this.editing = null;
    this.failed = "";
    this.handle.focus(); // the field is gone
    cx.notify();
  }

  saveEdit(cx) {
    const entry = this.entry(this.editing);
    if (!entry) return;
    const several = entry.type === "long" || entry.type === "lines";
    const typed = valueOf(entry, (several ? this.lines : this.line).value());
    if (typed.error) {
      this.failed = typed.error;
      cx.notify();
    } else {
      this.apply({ attr: entry.attr, value: typed.value }, cx);
    }
  }

  /** Sends one change, then reads the ticket and the list again. */
  apply(change, cx) {
    const ticket = this.ticket();
    if (!ticket || this.saving) return;
    cx.spawn(async (cx) => this.send(ticket, change, cx));
  }

  /** Sends the change; true when it went through. */
  async send(ticket, change, cx) {
    const what = change.attr || Object.keys(change)[0];
    const source = this.sourceOf(ticket);
    const provider = PROVIDERS[source.kind];
    const status = this.details[ticket.key]?.value?.form.find((f) => f.place === "status");
    const resolving = source.kind === "redmine" && what === status?.attr && status.options?.find((o) => o.id === change.value)?.name === RESOLVED;
    this.saving = what;
    this.failed = "";
    cx.notify();
    let argv;
    try {
      argv = provider.update(ticket, change, this.scripts[provider.script]);
    } catch (error) {
      this.saving = "";
      this.failed = error.message;
      cx.notify();
      return false;
    }
    const result = await run(source, argv, () => true);
    this.saving = "";
    if (result.state === "error") {
      this.failed = result.error;
    } else {
      if (what === "comment") {
        if (this.picked === ticket.key) this.comment.set_value("");
        delete this.drafts[ticket.key]?.comment;
      }
      if (what === "description") delete this.drafts[ticket.key]?.description;
      if (what === "attach") {
        this.attaching = false;
        this.attachPath.set_value("");
        this.attachNote.set_value("");
      }
      if (what === "relate") {
        this.relTo.set_value("");
        this.relDelay.set_value("");
      }
      // The field is gone: the keyboard stays with the panel.
      if (this.picked === ticket.key && this.editing) { this.editing = null; this.handle.focus(); }
      // Another project lists other trackers, categories and versions.
      if (what === "project_id") this.options = {};
      // Set to Resolved here (status chip, board drag): offer Settle.
      if (resolving) this.offerSettle(ticket);
      this.loadDetail(ticket, cx);
      this.load(source, cx);
    }
    cx.notify();
    return result.state === "ok";
  }

  /** A card dropped on another column: that status, when the workflow allows it. */
  move(key, status, cx) {
    const ticket = (this.results[this.current()?.name]?.value || []).find((x) => x.key === key);
    if (!ticket || ticket.status === status || this.saving) return;
    this.moving = key;
    this.failed = "";
    cx.notify();
    cx.spawn(async (cx) => {
      const { change, error } = await this.statusChange(ticket, status);
      if (error) this.failed = error;
      else if (await this.send(ticket, change, cx)) {
        // Where it went, until the list read again says the same.
        ticket.rank = (this.results[ticket.source]?.value || []).find((x) => x.status === status)?.rank ?? ticket.rank;
        ticket.status = status;
      }
      this.moving = "";
      cx.notify();
    });
  }

  /** The change that sets the ticket's status by name, or why it cannot: the workflow's allowed statuses decide. */
  async statusChange(ticket, status) {
    const detail = this.details[ticket.key]?.value ? this.details[ticket.key] : await this.fetchDetail(ticket);
    const entry = detail.value?.form.find((f) => f.place === "status");
    const option = entry?.options?.find((o) => o.name === status);
    if (!detail.value) return { error: `${ticket.id}: ${detail.error}` };
    if (!option) return { error: `${ticket.id} cannot go from ${ticket.status} to ${status}: the workflow does not allow it` };
    return { change: { attr: entry.attr, value: option.id } };
  }

  /** My Resolved tickets, when the source is Redmine. */
  resolved() {
    const source = this.current();
    return source?.kind === "redmine" ? (this.results[source.name]?.value || []).filter((x) => x.status === RESOLVED && !x.closed) : [];
  }

  /** Lists them in the shipped confirm dialog; its Confirm sends tickets.close-resolved back. */
  askCloseResolved() {
    const tickets = this.resolved();
    if (!tickets.length || this.saving) return;
    this.toClose = tickets;
    openOverlay({
      mod: "confirm", kind: "dialog", width: 560, height: Math.min(560, 190 + 20 * tickets.length),
      props: {
        title: `Close ${tickets.length} resolved ticket${tickets.length > 1 ? "s" : ""}?`,
        detail: `${tickets.map((x) => `${x.id}  ${x.title}`).join("\n")}\n\nEach is settled too: its #id space closes and its machine is freed, unless work there is not committed and pushed.`,
        command: { name: "tickets.close-resolved" },
      },
    });
  }

  /** Sets the listed tickets to Closed, one at a time; the ones that did not go say why. */
  closeResolved(cx) {
    const tickets = this.toClose;
    this.toClose = null; // another window's copy, which listed nothing, does nothing
    if (!tickets || this.saving) return;
    const source = this.sourceOf(tickets[0]);
    const provider = PROVIDERS[source.kind];
    this.saving = "close-resolved";
    this.failed = "";
    cx.spawn(async (cx) => {
      const failed = [], kept = [];
      for (const ticket of tickets) {
        const { change, error } = await this.statusChange(ticket, CLOSED);
        const result = error ? { error } : await run(source, provider.update(ticket, change, this.scripts[provider.script]), () => true);
        if (result.error) failed.push(error || `${ticket.id}: ${result.error}`);
        delete this.details[ticket.key];
        // Settled whether or not Redmine took it; unsaved work keeps its space.
        const id = String(ticket.ref), open = ticketSpaces(spaces(), id).length, why = this.settleTicket(id);
        if (why) kept.push(`${ticket.id}: ${open ? "space kept" : "not settled"}, would lose: ${why}`);
      }
      const done = tickets.length - failed.length;
      this.saving = "";
      this.failed = [...failed, ...kept].join("\n");
      notify({ title: `Closed ${done} of ${tickets.length} resolved tickets`, ...(this.failed && { body: this.failed }), level: !this.failed ? "success" : done ? "warning" : "error" });
      const picked = this.ticket();
      if (picked && !this.details[picked.key]) this.loadDetail(picked, cx);
      this.load(source, cx);
      cx.notify();
    });
    cx.notify();
  }

  /**
   * Opens a link: an issue of the same tracker here, Back returning to this ticket (`hint`: what is known of it until
   * it is read); anything else in the browser.
   */
  follow(url, cx, hint = {}) {
    const from = this.ticket();
    const found = from && PROVIDERS[this.sourceOf(from)?.kind]?.linked?.(url, from);
    if (!found) return cx.open_url(url);
    if (found.key === from.key) return;
    const x = this.find(found.key) || this.opened[found.key] || (this.opened[found.key] = { ...found, ...hint });
    this.trail.push(from.key);
    this.pick(x, cx, true);
  }

  /** Back to the ticket a link was followed from, else to no ticket. */
  back(cx) {
    const key = this.trail.pop();
    const x = key && (this.find(key) || this.opened[key]);
    if (x) this.pick(x, cx, true);
    else this.unpick(cx);
  }

  unpick(cx) {
    this.trail = [];
    this.stash();
    this.picked = "";
    this.editing = null;
    this.menu = null;
    cx.notify();
  }

  ticket() {
    const source = this.current();
    if (!source) return undefined;
    return (this.results[source.name]?.value || []).find((x) => x.key === this.picked)
      || (this.opened[this.picked]?.source === source.name ? this.opened[this.picked] : undefined);
  }

  render(cx) {
    this.memo = null; // workOf(), read(): the shared work state may have changed since
    this.reads = null;
    if (this.cards) return this.cards.render();
    const t = theme();
    const off = this.off();
    const sources = this.shown();
    const source = this.current();
    const result = source && this.results[source.name];
    const all = result?.value || [];
    const chipOf = (x) => `${x.closed ? "cl" : "st"}:${x.status}`;
    const chips = [...new Set(all.map(chipOf))];
    const tickets = all.filter((x) => lit(off, chipOf(x)));
    const picked = this.ticket();
    const resolved = this.resolved().length;
    const loading = result?.state === "loading";
    const narrow = (this.narrow = this.width < WIDE);
    const focused = this.handle.is_focused();
    this.shownKeys = tickets.map((x) => x.key);
    if (!this.shownKeys.includes(this.cursor)) this.cursor = picked && this.shownKeys.includes(picked.key) ? picked.key : this.shownKeys[0] || "";

    const chip = (key, label, figure) => {
      const on = lit(off, key);
      return h_flex().id(key).h(26).px(9).gap(6).items_center().rounded(7).border(1).flex_none()
        .border_color(on ? t.input : t.border).text_color(on ? t.foreground : t.dim)
        .cursor_pointer().hover((s) => s.bg(t.raised))
        .on_click((e, cx) => this.flip(key, cx, e.modifiers.control && chips))
        .child(label)
        .child(div().font_family(mono()).text_size(12).text_color(on ? t.muted : t.dim).child(figure));
    };
    const switcher = h_flex().gap(4).children(sources.map((s) => {
      const on = s === source;
      return h_flex().id(`source-${s.name}`).h(26).px(10).items_center().rounded(6).border(1).cursor_pointer().flex_none()
        .border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.muted)
        .hover((st) => st.bg(t.raised))
        .on_click((_e, cx) => this.choose(s.name, cx))
        .child(s.name);
    }));
    const state = loading ? div().text_color(t.muted).frames(SPINNER, 90)
      : result?.state === "error" ? div().min_w(0).truncate().text_color(t.ansi1).child(result.error) : null;
    // A priority or project most tickets share says nothing on each row: only the others show.
    this.usual = { priority: mostCommon(all, "priority"), project: mostCommon(all, "project") };
    const card = () => v_flex().rounded(10).border(1).border_color(t.border);
    const note = (text, color = t.muted) => div().p(14).text_color(color).child(text);

    const row = (x) => v_flex().id(`t-${x.key}`).px(12).py(8).gap(3).flex_none().border_b(1).border_color(t.border)
      .cursor_pointer().when(x.key === this.picked, (el) => el.bg(t.selected)).hover((s) => s.bg(t.raised))
      .when(focused && x.key === this.cursor && x.key !== this.picked, (el) => el.bg(t.hover))
      .on_click((_e, cx) => { this.cursor = x.key; this.pick(x, cx); })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().font_family(mono()).text_size(12).text_color(t.muted).child(x.id))
        .child(div().flex_1().min_w(0).truncate().child(x.title)))
      .child(h_flex().gap(8).items_center().text_size(12).text_color(t.muted)
        .child(div().flex_none().child(x.status))
        .when(this.unusual(x, "priority"), (el) => el.child(div().flex_none().child(x.priority)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.unusual(x, "project") ? x.project : ""))
        .child(div().flex_none().font_family(mono()).text_color(t.dim).child(ago(x.updated))));

    const view = !narrow && shared(VIEW) === "board" ? "board" : "list";
    const views = h_flex().gap(4).children([["list", "List"], ["board", "Board"]].map(([key, text]) =>
      h_flex().id(`view-${key}`).h(26).px(10).items_center().rounded(6).border(1).cursor_pointer().flex_none()
        .border_color(view === key ? t.accent : t.border).text_color(view === key ? t.foreground : t.muted)
        .hover((st) => st.bg(t.raised))
        .on_click((_e, cx) => { setShared(VIEW, key); cx.notify(); })
        .child(text)));
    const empty = this.error ? note(this.error, t.ansi1)
      : note(loading ? "Loading…" : !source ? "No source for this computer in sources.json" : "No open tickets");
    const detail = picked && this.detail(t, picked, this.details[picked.key], cx, {
      back: narrow || this.trail.length ? (cx) => this.back(cx) : null,
      close: !narrow && view === "board" ? (cx) => this.unpick(cx) : null,
    });

    return v_flex().id("tickets").size_full().bg(t.background).text_color(t.foreground).text_size(13).p(narrow ? 12 : 18).gap(12)
      .rounded(10).border_1().border_color(focused || this.editing || this.menu ? t.input : t.border).overflow_hidden()
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (this.key(e, cx)) { cx.stop_propagation(); cx.notify(); } })
      .on_size_change((size, cx) => {
        const width = size.width / (settings().zoom || 1);
        if (Math.abs(width - this.width) < 1) return;
        this.width = width;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; cx.notify(); } })
      .child(h_flex().items_center().gap(8)
        // Narrow: the panel's tab already says Tickets.
        .when(!narrow || (sources.length <= 1 && !!source), (el) => el.child(div().min_w(0).truncate().font_semibold().pr(6).child(sources.length > 1 || !source ? "Tickets" : source.name)))
        .when(sources.length > 1, (el) => el.child(switcher))
        .when(!!state, (el) => el.child(state))
        .child(div().flex_1())
        .when(!narrow, (el) => el.child(views))
        .when(resolved > 0, (el) => el.child(button(t, "close-resolved",
          this.saving === "close-resolved" ? "Closing…" : `Close ${resolved} resolved`, !this.saving, () => this.askCloseResolved())))
        .child(button(t, "refresh", narrow ? svg("mods/review/icons/refresh.svg").size(14) : "Refresh", !loading, (cx) => this.refresh(cx)))
        .child(maxButton(t)))
      .when(this.help, (el) => el.child(div().text_size(11).text_color(t.muted).whitespace_normal().child(HELP.join(" · "))))
      .when(chips.length > 0 && !(narrow && picked), (el) => el.child(h_flex().items_center().gap(6).flex_wrap()
        .children(chips.map((key) => chip(key, key.slice(3), String(all.filter((x) => chipOf(x) === key).length))))))
      // Without a ticket open, a refused move or close has no detail to show in.
      .when(!!this.failed && !picked, (el) => el.child(div().text_color(t.ansi1).whitespace_normal().child(this.failed)))
      // Narrow: the list, or the picked ticket in its place.
      .when(narrow, (el) => el.child(picked
        ? card().id("detail").flex_1().min_h(0).overflow_hidden().child(detail)
        : card().id("list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll)
          .children(tickets.map(row))
          .when(!tickets.length, (el) => el.child(empty))))
      // items_stretch: a row centres its children at their content's height; a ticket taller than the panel then
      // spilled over the toolbar. Stretched, the list and the ticket take the row's height and scroll inside it.
      .when(!narrow && view === "list", (el) => el.child(h_flex().flex_1().min_h(0).gap(14).items_stretch()
        .child(card().id("list").w(480).flex_none().overflow_y_scrollbar().track_scroll(this.listScroll)
          .children(tickets.map(row))
          .when(!tickets.length, (el) => el.child(empty)))
        .child(card().id("detail").flex_1().min_w(0).overflow_hidden()
          .child(detail || note("Pick a ticket")))))
      .when(!narrow && view === "board", (el) => el
        .child(h_flex().flex_1().min_h(0).gap(14).items_stretch()
          .child(tickets.length ? this.board(t, tickets) : card().flex_1().child(empty))
          .when(!!detail, (el) => el.child(card().id("detail").w(560).flex_none().overflow_hidden().child(detail)))));
  }

  unusual(x, field) {
    return !!x[field] && x[field] !== this.usual?.[field];
  }

  /** A column per status the tickets are in; a card dropped on another column moves there. */
  board(t, tickets) {
    const dragged = this.drag && tickets.find((x) => x.key === this.drag);
    const cardOf = (x) => v_flex().id(`card-${x.key}`).p(10).gap(6).flex_none().rounded(8).border(1)
      .border_color(x.key === this.picked || (x.key === this.cursor && this.handle.is_focused()) ? t.input : t.border).bg(x.key === this.picked ? t.selected : t.surface)
      .cursor_grab().hover((s) => s.border_color(t.input))
      .when(x.key === this.drag || x.key === this.moving, (el) => el.opacity(0.5))
      .on_mouse_down("left", (_e, cx) => { this.drag = x.key; cx.notify(); })
      .on_click((_e, cx) => this.pick(x, cx))
      .child(h_flex().gap(8).items_center().text_size(12)
        .child(div().flex_none().font_family(mono()).text_color(t.muted).child(x.id))
        .child(div().flex_1())
        .child(div().flex_none().font_family(mono()).text_color(t.dim).child(x.key === this.moving ? "moving…" : ago(x.updated))))
      .child(div().child(x.title))
      .child(h_flex().gap(8).items_center().text_size(12).text_color(t.muted)
        .when(this.unusual(x, "priority"), (el) => el.child(div().flex_none().child(x.priority)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.unusual(x, "project") ? x.project : "")));
    const column = ({ status, tickets }) => {
      const target = dragged && dragged.status !== status;
      return v_flex().id(`col-${status}`).w(280).h_full().flex_none().rounded(10).border(1)
        .border_color(target ? t.input : t.border).bg(t.background)
        .when(target, (el) => el.hover((s) => s.bg(t.raised).border_color(t.accent)))
        .on_mouse_up("left", (_e, cx) => {
          const key = this.drag;
          this.drag = null;
          if (key) this.move(key, status, cx);
          cx.notify();
        })
        .child(h_flex().h(38).px(12).gap(8).flex_none().items_center().border_b(1).border_color(t.border)
          .child(div().font_weight(500).child(status))
          .child(div().font_family(mono()).text_size(12).text_color(t.muted).child(String(tickets.length))))
        .child(v_flex().id(`cards-${status}`).flex_1().min_h(0).p(8).gap(8).overflow_y_scrollbar().children(tickets.map(cardOf)));
    };
    return h_flex().id("board").flex_1().min_w(0).h_full().gap(10).overflow_x_scrollbar().children(columns(tickets).map(column));
  }

  /**
   * A dropdown: the trigger shows the value, the list opens under it. `look`: a bordered box (default), "prop" (a
   * field row of the ticket's fields, `labelW` its label's width), "status" (the header's pill), "crumb" (quiet text),
   * "plus" (an icon button that adds).
   */
  dropdown(t, entry, wide, look = "box", labelW = 0) {
    const open = this.menu === entry.attr;
    const busy = this.saving === (entry.busyWith || entry.attr);
    const base = h_flex().id(`dd-${entry.attr}`).items_center()
      .when(!this.saving, (el) => el.cursor_pointer().on_click((_e, cx) => this.toggleMenu(entry, cx)));
    const chevron = div().flex_none().text_color(t.muted).child(svg(PI("chevron-down")).size(13));
    const trigger = look === "prop" ? this.propRow(t, entry, base, labelW, open)
      : look === "status" ? base.h(28).pl(10).pr(8).gap(6).flex_none().rounded(7).font_weight(500).bg(open ? t.raised : t.surface).hover((s) => s.bg(t.raised))
        .child(busy ? "Saving…" : entry.text).child(chevron)
      : look === "crumb" ? base.px(5).py(1).flex_none().rounded(5).text_color(open ? t.foreground : t.muted).when(open, (el) => el.bg(t.surface))
        .hover((s) => s.bg(t.surface).text_color(t.foreground)).child(busy ? "Saving…" : entry.text)
      : look === "plus" ? base.size(24).flex_none().justify_center().rounded(6).text_color(open ? t.foreground : t.muted).when(open, (el) => el.bg(t.surface))
        .hover((s) => s.bg(t.surface).text_color(t.foreground)).when(!open, (el) => el.tooltip(entry.text))
        .child(busy ? div().frames(SPINNER, 90) : svg(PI("plus")).size(13))
      : base.h(26).px(8).gap(6).rounded(6).border(1)
        .when(wide, (el) => el.w_full().max_w(420)).when(!wide, (el) => el.flex_none())
        .border_color(open ? t.input : t.border).bg(open ? t.raised : t.background)
        .when(!this.saving, (el) => el.hover((s) => s.bg(t.raised)))
        .child(div().flex_1().min_w(0).truncate().text_color(entry.text && !entry.placeholder ? t.foreground : t.dim).child(busy ? "Saving…" : entry.text || "(none)"))
        .child(div().flex_none().text_color(t.muted).child(open ? "▴" : "▾"));
    const anchor = look === "plus" ? "top_right" : "top_left";
    if (!open) return Popup.new(`pop-${entry.attr}`, trigger).anchor(anchor);
    const loaded = entry.options ? { state: "ok" } : this.options[this.optionsKey(entry.optionsAttr || entry.attr)] || { state: "loading" };
    const items = this.menuItems();
    const total = (entry.options || loaded.value || []).length;
    const item = (o, i) => {
      const on = o.id === entry.value || (o.id === "" && entry.value === "");
      return h_flex().id(`opt-${entry.attr}-${o.id}`).h(28).px(8).gap(8).flex_none().items_center().rounded(6)
        .text_color(on ? t.foreground : t.muted).when(i === this.menuAt, (el) => el.bg(t.hover)).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.pickOption(o, cx))
        .child(div().w(14).flex_none().child(on ? svg(PI("check")).size(13) : ""))
        .child(div().flex_1().min_w(0).truncate().child(o.name))
        .when(!!o.note, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(o.note)));
    };
    const list = v_flex().id(`list-${entry.attr}`).w(look === "box" && wide && !this.narrow ? 420 : 260).mt(6).p(4).gap(1).rounded(10).bg(t.popover)
      .border_1().border_color(t.border).shadow_lg().text_size(13).font_weight(400)
      .on_mouse_down_out((_e, cx) => this.closeMenu(cx))
      .when(total >= FILTER_FROM, (el) => el.child(div().mb(4).rounded(6).border(1).border_color(t.input).bg(t.surface).px(6)
        .child(Input.new(this.search).w_full().text_size(12))))
      .child(v_flex().id(`items-${entry.attr}`).max_h(300).overflow_y_scroll()
        .when(loaded.state === "loading", (el) => el.child(div().p(8).text_color(t.muted).child("Loading…")))
        .when(loaded.state === "error", (el) => el.child(div().p(8).text_color(t.ansi1).child(loaded.error)))
        .when(loaded.state === "ok", (el) => el.children(items.slice(0, SHOWN).map(item))
          .when(!items.length, (el) => el.child(div().p(8).text_color(t.dim).child("Nothing matches")))
          .when(items.length > SHOWN, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(`${items.length - SHOWN} more: type to narrow`)))));
    return Popup.new(`pop-${entry.attr}`, trigger).anchor(anchor).content(list);
  }

  /** Tracks which element the pointer is on (this.hover), for what shows only then. */
  hovered(el, key) {
    return el.on_hover((on, cx) => {
      const next = on ? key : this.hover === key ? "" : this.hover;
      if (next !== this.hover) { this.hover = next; cx.notify(); }
    });
  }

  /** One of the ticket's fields as a row: its label, its value as text; pointed at, it fills and a select shows its chevron. */
  propRow(t, f, el, labelW, open = false, readOnly = false) {
    const key = `prop-${f.attr}`;
    const busy = this.saving === f.attr;
    const text = f.text === "" || f.text == null ? "" : String(f.text).replace(/\n/g, ", ");
    const figure = f.type === "date" || f.type === "number" || f.type === "id";
    const value = busy ? div().flex_1().text_color(t.muted).child("Saving…")
      : f.percent ? h_flex().flex_1().min_w(0).overflow_hidden().gap(8).items_center().child(cells(t, Number(f.value) || 0)).child(div().font_family(mono()).text_size(12).text_color(t.muted).child(`${Number(f.value) || 0}%`))
      : div().flex_1().min_w(0).truncate().text_color(text ? t.foreground : t.dim).when(figure && !!text, (el) => el.font_family(mono()).text_size(12))
        .child(text ? (/^https?:\/\/\S+$/.test(text) ? text.replace(/^https?:\/\/[^/]+\//, "") : text) : "None");
    return this.hovered(el.w_full().h(28).px(6).gap(8).items_center().rounded(6).text_size(13).min_w(0)
      .when(!readOnly, (el) => el.when(open, (e) => e.bg(t.surface)).hover((s) => s.bg(t.surface))), key)
      .child(div().w(labelW).flex_none().truncate().text_size(12.5).text_color(t.muted).child(f.label))
      .child(value)
      .when(!readOnly && f.type === "select", (el) => el.child(div().flex_none().text_color(t.muted).when(!open && this.hover !== key, (e) => e.invisible())
        .child(svg(PI("chevron-down")).size(13))));
  }

  /** A field of the ticket: a dropdown, or text that becomes an editor once clicked; info rows cannot change. */
  prop(t, f, labelW, readOnly = false) {
    if (this.editing === f.attr) return this.typed(t, f, "prop");
    if (f.type === "select" && !readOnly) return this.dropdown(t, f, false, "prop", labelW);
    const row = this.propRow(t, f, h_flex().id(`edit-${f.attr}`), labelW, false, readOnly);
    return readOnly ? row : row.when(!this.saving, (el) => el.cursor_pointer().on_click((_e, cx) => this.edit(f, cx)));
  }

  /** A typed value being edited: the title in place, a field as its label over the editor, Cancel and Save under it. */
  typed(t, entry, look) {
    const several = entry.type === "long" || entry.type === "lines";
    if (this.editing !== entry.attr) {
      return div().id(`edit-${entry.attr}`).ml(-5).px(5).py(1).rounded(6)
        .when(!this.saving, (el) => el.cursor_pointer().hover((s) => s.bg(t.surface)).on_click((_e, cx) => this.edit(entry, cx)))
        .child(String(entry.text));
    }
    const field = div().flex_1().min_w(0).rounded(6).border(1).border_color(t.input).bg(t.surface).px(6).py(several ? 4 : 0).font_weight(400)
      .child(several ? Textarea.new(this.lines).w_full().text_size(13) : Input.new(this.line).w_full().text_size(look === "title" ? 16 : 13));
    const buttons = [
      button(t, `cancel-${entry.attr}`, "Cancel", true, (cx) => this.cancel(cx)),
      button(t, `save-${entry.attr}`, this.saving === entry.attr ? "Saving…" : "Save", !this.saving, (cx) => this.saveEdit(cx), true),
    ];
    if (look === "title") return h_flex().flex_1().min_w(0).gap(6).items_start().text_size(13).child(field).children(buttons);
    const hint = entry.type === "date" ? "YYYY-MM-DD" : entry.type === "lines" ? "one per line" : "";
    return v_flex().w_full().gap(6).px(6).py(4).text_size(13)
      .child(h_flex().gap(8).text_size(12.5).text_color(t.muted).child(entry.label).when(!!hint, (el) => el.child(div().text_color(t.dim).child(hint))))
      .child(field)
      .child(h_flex().gap(6).justify_end().children(buttons));
  }

  /** The picked ticket: a header that stays (what you act on), then its text, work and activity; its fields beside them when the ticket is wide. */
  detail(t, x, d, cx, { back = null, close = null } = {}) {
    const value = d?.value;
    const rail = this.detailWidth >= RAIL;
    const pad = rail ? 22 : 16;
    const entryOf = (attr) => value?.form.find((f) => f.attr === attr || f.place === attr);
    const titleEntry = entryOf("title"), statusEntry = entryOf("status");
    const redmine = this.sourceOf(x)?.kind === "redmine";
    const base = x.url.replace(/\/issues\/\d+$/, "");
    const markdown = (id, text) => v_flex().gap(8).text_size(14)
      .children(inlineImages(shortLinks(text.replace(/\r\n/g, "\n"), base), value?.attachments).map((part, i) => part.image
        ? this.picture(t, x, part.image, cx)
        : TextView.markdown(`${id}-${i}`, part.text.replace(SOFT_BREAK, "$1  \n")).selectable(true).on_link_click((url, cx) => this.follow(url, cx))));
    const fig = (text, color = t.dim) => div().flex_none().font_family(mono()).text_size(12).text_color(color).child(text);
    const heading = (title, figure, extra) => h_flex().h(26).mb(8).gap(8).items_center()
      .child(div().flex_none().font_weight(600).child(title))
      .when(!!figure, (el) => el.child(typeof figure === "string" ? fig(figure) : figure))
      .child(div().flex_1())
      .when(!!extra, (el) => el.child(extra));
    const small = (title, figure, extra) => h_flex().h(24).pl(6).gap(6).items_center().text_size(12.5).text_color(t.muted)
      .child(title).when(!!figure, (el) => el.child(fig(String(figure)))).child(div().flex_1()).when(!!extra, (el) => el.child(extra));
    const sectionHead = rail ? small : heading;
    const field = (state, w) => div().when(!!w, (el) => el.w(w).flex_none()).when(!w, (el) => el.flex_1().min_w(0))
      .rounded(6).border(1).border_color(t.input).bg(t.surface).px(6).child(Input.new(state).w_full().text_size(12));
    const toggle = (name, cx, then) => { this[name] = !this[name]; if (then) then(); cx.notify(); };

    // Header ---------------------------------------------------------------
    const watching = !!value?.me && !!value?.watchers && value.watchers.some((w) => w.id === value.me);
    const crumbs = ["project_id", "tracker_id"].map(entryOf).filter(Boolean);
    const idLine = h_flex().h(28).gap(8).items_center().min_w(0)
      .when(!!back, (el) => el.child(iconButton(t, "back", PI("arrow-left"), this.trail.length ? `Back to ${(this.find(this.trail[this.trail.length - 1]) || this.opened[this.trail[this.trail.length - 1]])?.id || "the last ticket"} (esc)` : "Back to the list (esc)", back).ml(-6)))
      .child(fig(x.id, t.muted))
      .child(h_flex().flex_1().min_w(0).overflow_hidden().gap(3).items_center().text_size(12.5).text_color(t.muted)
        .child(div().text_color(t.dim).pr(3).child("·"))
        .when(!crumbs.length, (el) => el.child(div().min_w(0).truncate().child(x.project)))
        .children(crumbs.flatMap((f, i) => [i ? div().text_color(t.dim).child("/") : null, this.dropdown(t, f, false, "crumb")]).filter(Boolean)))
      .when(!!value?.me && !!value?.watchers, (el) => el.child(iconButton(t, "watch-me", ICON("eye"), watching ? "Watching: stop (w)" : "Watch (w)",
        !this.saving && ((cx) => this.apply(watching ? { unwatch: value.me } : { watch: value.me }, cx)), watching)))
      .child(iconButton(t, "copy", this.copied === x.key ? PI("check") : ICON("link"), this.copied === x.key ? "Copied" : "Copy link (y)", (cx) => this.copy(x.url, x.key, cx)))
      .child(iconButton(t, "open", ICON("external"), "Open in browser (b)", (cx) => cx.open_url(x.url)))
      .when(!!close, (el) => el.child(iconButton(t, "close-detail", PI("close"), "Close (esc)", close)));
    const assignee = entryOf("assigned_to_id")?.text;
    const main = redmine && this.mainAction(x);
    const state = h_flex().gap(10).items_center().min_w(0)
      .child(statusEntry ? this.dropdown(t, statusEntry, false, "status") : h_flex().h(28).px(10).flex_none().items_center().rounded(7).bg(t.surface).font_weight(500).child(x.status))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(12.5).text_color(t.muted)
        .when(rail && !!assignee, (el) => el.child(div().min_w(0).truncate().child(assignee)).child(div().flex_none().text_color(t.dim).child("·")))
        .when(!!x.updated, (el) => el.child(div().flex_none().child("updated")).child(fig(ago(x.updated), t.muted)).child(div().flex_none().child("ago"))))
      // Not the accent while its own form (and its accent button) is open.
      // Go to space: the ticket is open somewhere; Other machine opens Start work to move it (or work on both).
      .when(!!main?.other, (el) => el.child(button(t, "start-other", "Other machine", !this.saving, (cx) => this.toggleStart(x, cx, true), false, true)
        .tooltip("Start work on another machine, moving the ticket there")))
      .when(!!main, (el) => el.child(button(t, "start", main.label, !this.saving, main.go, !((main.form || main.other) && this.start), true).when(!!main.tip, (b) => b.tooltip(main.tip))));
    const line = redmine && this.glanceLine(t, x, cx, rail);
    const settleable = !!this.settling && redmine && !!this.settlePlan(String(x.ref));
    const head = v_flex().flex_none().px(pad).pt(12).pb(14).gap(4).border_b(1).border_color(t.border)
      .child(idLine)
      .child(div().mt(2).mb(6).text_size(rail ? 18 : 17).font_weight(600).whitespace_normal()
        .child(titleEntry ? this.typed(t, titleEntry, "title") : div().child(x.title)))
      .child(state)
      .when(!!line, (el) => el.child(line))
      .when(settleable, (el) => el.child(h_flex().mt(8).gap(6).items_center().text_size(12)
        .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.ansi1).child(`Settling would lose: ${this.settling}`))
        .child(button(t, "settle-cancel", "Cancel", true, (cx) => { this.settling = ""; cx.notify(); }))
        .child(button(t, "settle-anyway", "Settle anyway", !this.saving, (cx) => this.settleClicked(x, cx, true), true))))
      .when(!!this.start, (el) => el.child(div().mt(10).child(this.startForm(t, x))))
      .when(!!this.failed, (el) => el.child(div().mt(8).text_color(t.ansi1).whitespace_normal().child(this.failed)))
      .when(!!d?.error, (el) => el.child(div().mt(8).text_color(t.ansi1).whitespace_normal().child(d.error)));
    const root = v_flex().id(`ticket-${x.key}`).size_full().min_h(0)
      .on_size_change((box, cx) => {
        const width = box.width / (settings().zoom || 1);
        if (Math.abs(width - this.detailWidth) < 1) return;
        this.detailWidth = width;
        cx.notify();
      })
      .when(!!value?.attachments, (el) => el.on_drop((e, cx) => this.drop(e.paths, cx)))
      .child(head);
    if (!value) return root.when(d?.state !== "error", (el) => el.child(div().p(pad).text_color(t.muted).child("Loading…")));

    // Fields: the set ones, then the empty ones folded ---------------------
    const labelW = rail ? 78 : 72;
    const fields = value.form.filter((f) => !f.place && f.attr !== "project_id" && f.attr !== "tracker_id");
    const empty = fields.filter((f) => f.text === "" && this.editing !== f.attr);
    const info = value.info.map(([label, text]) => ({ attr: `info-${label}`, label, text: /^\d{4}-\d{2}-\d{2}T/.test(text) ? stamp(text, false) : text }));
    const props = [...fields.filter((f) => !empty.includes(f)).map((f) => [f, this.prop(t, f, labelW)]), ...info.map((f) => [f, this.prop(t, f, labelW, true)])];
    const folded = empty.length > 0 && h_flex().id("empty-fields").h(28).px(6).gap(6).items_center().text_size(12.5).text_color(t.muted)
      .cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => toggle("showEmpty", cx))
      .child(svg(PI(this.showEmpty ? "chevron-down" : "chevron-right")).size(13))
      .child(`${empty.length} empty field${empty.length > 1 ? "s" : ""}`);
    const emptyProps = this.showEmpty ? empty.map((f) => [f, this.prop(t, f, labelW)]) : [];
    // Narrow: two to a line when they fit (TWO_UP), a field being edited across the whole line.
    const half = (f) => this.detailWidth >= TWO_UP && this.editing !== f.attr;
    const grid = (list) => h_flex().flex_wrap().children(list.map(([f, el]) => div().min_w(0).when(!half(f), (d) => d.w_full()).when(half(f), (d) => d.w_1_2()).child(el)));
    // Narrow: folded into one line of their values, so the text comes first; unfolded until folded again.
    const summary = h_flex().id("fields").h(28).px(6).gap(6).items_center().text_size(12.5).text_color(t.muted).min_w(0)
      .cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => toggle("showFields", cx))
      .child(svg(PI(this.showFields ? "chevron-down" : "chevron-right")).size(13))
      .child(div().flex_none().child("Fields"))
      .when(!this.showFields, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim)
        .child(fields.filter((f) => f.text !== "" && f.type === "select" && !f.options).map((f) => f.text).join(" · "))));
    const fieldsBlock = rail
      ? v_flex().gap(1).children(props.map(([, el]) => el)).when(!!folded, (el) => el.child(folded)).children(emptyProps.map(([, el]) => el))
      : v_flex().when(fields.length > 0, (el) => el.child(summary)).when(this.showFields || !fields.length, (el) => el.child(grid(props))
        .when(!!folded, (el) => el.child(folded)).when(emptyProps.length > 0, (el) => el.child(grid(emptyProps))));

    // Related tickets -----------------------------------------------------
    const remover = (key, tip, run, shown) => {
      const asking = this.confirm === key;
      return h_flex().id(`rm-${key}`).h(22).min_w(22).px(asking ? 6 : 0).flex_none().items_center().justify_center().rounded(5)
        .text_size(12).text_color(asking ? t.ansi1 : t.muted)
        .when(!shown && !asking, (el) => el.invisible())
        .when(!this.saving, (el) => el.cursor_pointer().hover((s) => s.bg(t.raised).text_color(asking ? t.ansi1 : t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.confirmed(key, cx, () => run(cx)); }))
        .when(!asking, (el) => el.tooltip(tip))
        .child(asking ? "Remove?" : svg(PI("close")).size(12));
    };
    const timed = this.relType === "precedes" || this.relType === "follows";
    const relForm = v_flex().gap(6).pt(6).when(rail, (el) => el.px(6))
      .child(rail ? this.dropdown(t, this.entry("relation_type"), true)
        : h_flex().gap(6).child(div().w(180).flex_none().child(this.dropdown(t, this.entry("relation_type"), true))).child(field(this.relTo)).when(timed, (el) => el.child(field(this.relDelay, 70))))
      .when(rail, (el) => el.child(h_flex().gap(6).child(field(this.relTo)).when(timed, (el) => el.child(field(this.relDelay, 70)))))
      .child(h_flex().gap(6).justify_end()
        .child(button(t, "rel-cancel", "Cancel", true, (cx) => toggle("relating", cx)))
        .child(button(t, "rel-add", this.saving === "relate" ? "Saving…" : "Add relation", !this.saving, (cx) => this.relate(cx), true)));
    // A relation (with its id, removable) or a subtask; a click opens it here.
    const relRow = (r) => {
      const key = r.id ? `rel-${r.id}` : `sub-${r.to}`;
      return this.hovered(v_flex().id(key).px(6).py(5).gap(1).rounded(6).cursor_pointer().hover((s) => s.bg(t.surface))
        .on_click((_e, cx) => this.follow(r.url, cx, { title: r.title, status: r.status }))
        .child(h_flex().gap(7).items_center().min_w(0)
          .child(fig(`#${r.to}`, t.foreground)).child(div().flex_1().min_w(0).truncate().child(r.title))
          .when(!!r.id, (el) => el.child(remover(`rel:${r.id}`, "Remove the relation", (cx) => this.apply({ unrelate: r.id }, cx), this.hover === key))))
        .child(div().text_size(12).text_color(t.muted).child(r.status ? `${r.label} · ${r.status}` : r.label)), key);
    };
    const related = [...(value.relations || []), ...(value.subtasks || []).map((c) => ({ ...c, label: "Subtask", status: "" }))];
    const plus = (id, tip, on, onClick) => iconButton(t, id, PI("plus"), tip, onClick, on, true);
    const relations = value.relations && v_flex()
      .child(sectionHead("Related", related.length || "", plus("rel-new", "Add a relation", this.relating, (cx) => toggle("relating", cx, () => this.relTo.focus()))))
      .when(!related.length && !this.relating, (el) => el.child(div().px(rail ? 6 : 0).text_size(12.5).text_color(t.dim).child("None")))
      .when(related.length > 0, (el) => el.child(v_flex().when(!rail, (el) => el.mx(-6)).children(related.map(relRow))))
      .when(this.relating, (el) => el.child(relForm));

    // Watchers ------------------------------------------------------------
    const person = (w) => {
      const key = `watcher-${w.id}`;
      return this.hovered(h_flex().id(key).h(26).px(6).gap(8).items_center().rounded(6).min_w(0)
        .when(rail, (el) => el.w_full())
        .child(avatar(t, w.name, 20))
        .child(div().min_w(0).truncate().child(w.name))
        .when(w.id === value.me, (el) => el.child(div().flex_none().h(18).px(5).rounded(5).bg(t.surface).text_size(11).text_color(t.muted).child("you")))
        .when(rail, (el) => el.child(div().flex_1()))
        .child(remover(`watch:${w.id}`, "Remove the watcher", (cx) => this.apply({ unwatch: w.id }, cx), this.hover === key)), key);
    };
    const watchers = value.watchers && v_flex()
      .child(sectionHead("Watchers", value.watchers.length || "", this.dropdown(t, this.entry("watcher"), false, "plus")))
      .when(!value.watchers.length, (el) => el.child(div().px(rail ? 6 : 0).text_size(12.5).text_color(t.dim).child("None")))
      // Narrow: side by side, wrapping.
      .child(rail ? v_flex().children(value.watchers.map(person)) : h_flex().ml(-6).flex_wrap().gap_x(4).children(value.watchers.map(person)));

    // Attachments ---------------------------------------------------------
    const attachRow = (a) => {
      const key = `att-${a.id}`, lit = this.hover === key;
      const saved = this.downloads[a.id];
      const saveButton = iconButton(t, `save-${a.id}`, ICON("download"), `Save to ${DOWNLOADS}`,
        saved?.state !== "loading" && ((cx) => { cx.stop_propagation(); this.save(a, cx); }), false, true);
      return this.hovered(v_flex().id(key).px(6).py(5).gap(1).rounded(6).cursor_pointer().hover((s) => s.bg(t.surface)).tooltip("Open in the browser")
        .on_click((_e, cx) => cx.open_url(a.url))
        .child(h_flex().gap(7).items_center().min_w(0)
          .child(div().flex_none().text_color(t.muted).child(svg(ICON("paperclip")).size(13)))
          .child(div().flex_1().min_w(0).truncate().child(a.name))
          .child(saved?.state === "loading" ? div().text_color(t.muted).frames(SPINNER, 90) : lit ? saveButton : div())
          .child(remover(`att:${a.id}`, "Remove the attachment", (cx) => this.apply({ unattach: a.id }, cx), lit)))
        .child(h_flex().gap(6).text_size(12).text_color(t.muted).min_w(0)
          .child(fig(size(a.size), t.muted)).child(div().min_w(0).truncate().child(a.author)).child(fig(stamp(a.at, false))))
        .when(!!a.description, (el) => el.child(div().text_size(12).text_color(t.muted).child(a.description)))
        .when(saved?.state === "ok", (el) => el.child(fig(`saved to ${saved.value}`)))
        .when(saved?.state === "error", (el) => el.child(div().text_size(12).text_color(t.ansi1).child(saved.error))), key);
    };
    const attachForm = v_flex().gap(6).pt(6).when(rail, (el) => el.px(6))
      .child(h_flex().gap(6).when(rail, (el) => el.flex_wrap()).child(field(this.attachPath)).child(rail ? field(this.attachNote) : field(this.attachNote, 200)))
      .child(h_flex().gap(6).justify_end()
        .child(button(t, "att-cancel", "Cancel", true, (cx) => toggle("attaching", cx)))
        .child(button(t, "att-upload", this.saving === "attach" ? "Uploading…" : "Upload", !this.saving, (cx) => this.attachTyped(cx), true)));
    const attachments = value.attachments && v_flex()
      .child(sectionHead("Attachments", value.attachments.length || "", plus("att-add", "Add a file by its path", this.attaching,
        (cx) => toggle("attaching", cx, () => this.attachPath.focus()))))
      .child(v_flex().when(!rail, (el) => el.mx(-6)).children(value.attachments.map(attachRow)))
      .when(!value.attachments.length && !this.attaching, (el) => el.child(h_flex().h(34).when(rail, (el) => el.mx(6)).gap(6).items_center().justify_center()
        .rounded(8).border(1).border_dashed().border_color(t.input).text_size(12.5).text_color(t.dim)
        .child(svg(ICON("paperclip")).size(13)).child("Drop files on the ticket")))
      .when(this.attaching, (el) => el.child(attachForm));

    // Description ---------------------------------------------------------
    const editing = this.editing === "description";
    const drafted = this.drafts[x.key]?.description !== undefined;
    const descEntry = { attr: "description", value: value.description };
    const description = v_flex().id("description")
      .on_size_change((box, cx) => {
        const width = box.width / (settings().zoom || 1);
        if (Math.abs(width - this.textWidth) < 1) return;
        this.textWidth = width;
        cx.notify();
      })
      .child(heading("Description", drafted && !editing ? div().text_size(12.5).text_color(t.muted).child("unsaved edit") : "", editing
        ? h_flex().gap(6)
          .child(button(t, "desc-cancel", "Cancel", true, (cx) => this.cancel(cx)))
          .child(button(t, "desc-save", this.saving === "description" ? "Saving…" : "Save", !this.saving,
            (cx) => this.apply({ attr: "description", value: this.description.value() }, cx), true))
        : iconButton(t, "desc-edit", ICON("pencil"), drafted ? "Continue editing (e)" : "Edit (e)", !this.saving && ((cx) => this.edit(descEntry, cx)), false, true)))
      .child(editing ? div().rounded(8).border(1).border_color(t.input).bg(t.surface).px(8).py(6).child(Textarea.new(this.description).w_full().text_size(13))
        : value.description ? markdown(`desc-${x.key}`, value.description) : div().text_color(t.dim).child("No description"));

    // Activity: comments and changes in time order, the older ones folded -
    const items = [...value.comments.map((c) => ({ ...c, comment: true })), ...(value.events || [])]
      .sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
    const said = items.flatMap((it, i) => (it.comment ? [i] : []));
    const from = this.allActivity || said.length <= RECENT ? 0 : said[said.length - RECENT];
    // A comment; pointed at, buttons at its right copy its link and quote it into the comment box.
    const comment = (c) => this.hovered(h_flex().id(`c-${c.at}`).py(10).gap(10).items_start(), `c-${c.at}`)
      .child(avatar(t, c.author, 22).mt(1))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().h(22).gap(8).items_center().child(div().font_weight(500).child(c.author)).child(fig(stamp(c.at)))
          .child(div().flex_1())
          .when(!!c.url, (el) => el.child(iconButton(t, `copy-${c.at}`, this.copied === `c-${c.at}` ? PI("check") : ICON("link"),
            this.copied === `c-${c.at}` ? "Copied" : "Copy link", (cx) => this.copy(c.url, `c-${c.at}`, cx), false, true)
            .when(this.hover !== `c-${c.at}` && this.copied !== `c-${c.at}`, (el) => el.invisible())))
          .child(iconButton(t, `quote-${c.at}`, ICON("reply"), "Quote in a reply", (cx) => this.quote(c, cx), false, true)
            .when(this.hover !== `c-${c.at}`, (el) => el.invisible())))
        .when(!!c.replyTo, (el) => el.child(h_flex().mt(4).mb(6).child(h_flex().h(22).px(7).gap(5).items_center().rounded(5).bg(t.surface).text_size(12).text_color(t.muted)
          .child(svg(ICON("reply")).size(12)).child(c.replyTo))))
        .child(markdown(`c-${x.key}-${c.at}`, c.body)));
    const event = (e) => h_flex().min_h(30).gap(10).items_center().text_size(12.5).text_color(t.muted)
      .child(h_flex().w(22).flex_none().justify_center().child(div().size(6).rounded(3).bg(t.dim)))
      .child(h_flex().flex_1().min_w(0).gap(5).items_start()
        .child(div().flex_none().font_weight(500).text_color(t.foreground).child(e.author))
        .child(div().flex_1().min_w(0).whitespace_normal().child(e.text)))
      .child(fig(stamp(e.at, false)));
    const ready = !!this.comment.value().trim() && !this.saving;
    const send = (cx) => this.apply({ comment: this.comment.value().trim() }, cx);
    const sendButton = h_flex().id("comment").size(28).flex_none().rounded(14).items_center().justify_center()
      .bg(ready ? t.accent : t.raised).text_color(ready ? t.accent_foreground : t.dim)
      .when(ready, (el) => el.cursor_pointer().hover((s) => s.opacity(0.86)).on_click((_e, cx) => send(cx)))
      .tooltip("Send (ctrl-enter)")
      .child(this.saving === "comment" ? div().frames(SPINNER, 90) : svg(PI("arrow-up")).size(15));
    const activity = v_flex()
      .child(heading("Activity", value.comments.length ? `${value.comments.length} comment${value.comments.length > 1 ? "s" : ""}` : "No comments"))
      .when(from > 0, (el) => el.child(h_flex().id("earlier").h(30).mb(4).gap(8).items_center().text_size(12.5).text_color(t.muted)
        .cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => toggle("allActivity", cx))
        .child(svg(PI("chevron-right")).size(13)).child(`${from} earlier update${from > 1 ? "s" : ""}`)
        .child(div().flex_1().h(1).bg(t.border))))
      .children(items.slice(from).map((it) => (it.comment ? comment(it) : event(it))));
    // Its own child of the scrolling column, which quote() scrolls to.
    const reply = v_flex().id("comment-box").pt(12).pb(10).pl(14).pr(12).rounded(14).bg(t.surface).border_1().border_color(mix(t.border, t.accent, 0.45))
        .child(Textarea.new(this.comment).w_full().text_size(14))
        .child(h_flex().mt(8).items_center().text_size(12).text_color(t.dim).child("Markdown · ctrl-enter sends").child(div().flex_1()).child(sendButton));

    const work = redmine && this.work(t, x, heading, cx);
    const links = [relations, watchers, attachments].filter(Boolean);
    if (!rail) {
      return root.child(v_flex().id("ticket-main").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.mainScroll)
        .child(v_flex().px(pad).pt(14).gap(24).child(fieldsBlock).child(description).when(!!work, (el) => el.child(work)).children(links).child(activity))
        .child(div().px(pad).pt(14).pb(18).child(reply)));
    }
    const rule = () => div().h(1).flex_none().bg(t.border);
    return root.child(h_flex().flex_1().min_h(0).items_start()
      .child(v_flex().id("ticket-main").flex_1().min_w(0).h_full().overflow_y_scrollbar().track_scroll(this.mainScroll)
        .child(v_flex().px(24).pt(20).gap(28).child(description).when(!!work, (el) => el.child(work)).child(activity))
        .child(div().px(24).pt(14).pb(28).child(reply)))
      .child(v_flex().id("ticket-rail").w(244).flex_none().h_full().border_l(1).border_color(t.border).overflow_y_scrollbar()
        .child(v_flex().p(14).pb(20).gap(14).child(fieldsBlock).children(links.flatMap((s) => [rule(), s])))));
  }
}

/** One of the tickets mod's icons, or pi-chat's (`PI`). */
const ICON = (name) => `mods/tickets/icons/${name}.svg`;
const PI = (name) => `mods/pi-chat/icons/${name}.svg`;

/** A 28px icon button (24 when `small`), muted until pointed at; `on` fills it. A falsy `onClick` leaves it inert. */
function iconButton(t, id, path, tip, onClick, on = false, small = false) {
  return h_flex().id(id).size(small ? 24 : 28).flex_none().items_center().justify_center().rounded(small ? 6 : 7)
    .text_color(on ? t.foreground : onClick ? t.muted : t.dim).when(on, (el) => el.bg(t.surface))
    .when(!!onClick, (el) => el.cursor_pointer().hover((s) => s.bg(t.surface).text_color(t.foreground)).on_click((_e, cx) => onClick(cx)))
    .tooltip(tip)
    .child(svg(path).size(small ? 13 : 15));
}

/** A person's initials on a small tile. */
function avatar(t, name, px) {
  const words = String(name || "?").replace(/[^\p{L}\s-]/gu, "").trim().split(/[\s-]+/).filter(Boolean);
  const initials = ((words[0]?.[0] || "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  return h_flex().size(px).flex_none().items_center().justify_center().rounded(6).bg(t.surface)
    .text_size(px >= 22 ? 10 : 9.5).font_weight(600).text_color(t.muted).child(initials);
}

/** The box's Enter broke the line (and indented it) before its submit: takes that break back, as pi-chat's reply box does. */
function unbreak(state) {
  const text = state.value(), at = state.selected_range().start;
  const br = text.lastIndexOf("\n", at - 1);
  if (br >= 0 && !text.slice(br, at).trim()) state.set_value(text.slice(0, br) + text.slice(at));
}

/** A share in ten cells, as the chat's status bar draws usage. */
function cells(t, percent) {
  const used = Math.round(percent / 10);
  return h_flex().gap(2).flex_none().children(Array.from({ length: 10 }, (_, i) => div().w(6).h(13).rounded(1.5).border(1)
    .border_color(i < used ? mix(t.foreground, t.background, 0.14) : mix(t.border, t.input, 0.5))
    .when(i < used, (el) => el.bg(mix(t.foreground, t.background, 0.14)))));
}

/** `a` mixed with `b`: 0 is all `a`, 1 is all `b`. Both "#rrggbb". */
function mix(a, b, share) {
  const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
  const parts = [1, 3, 5].map((at) => Math.round(channel(a, at) * (1 - share) + channel(b, at) * share));
  return `#${parts.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/** "17 Nov 11:58", the year added when it is not this one; `time` false: the day only. */
function stamp(iso, time = true) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  const day = `${d.getDate()} ${month}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
  return time ? `${day} ${p(d.getHours())}:${p(d.getMinutes())}` : day;
}

/** The maximize button every side panel has (leo-tabs does the work). */
function maxButton(t) {
  const max = findNode(layout(), "chat-view")?.hidden === true;
  return h_flex().id("panel-max").size(26).flex_none().items_center().justify_center().rounded(6).border(1).border_color(t.border)
    .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground))
    .on_click(() => runCommand("leo-tabs.max"))
    .child(svg(`mods/review/icons/${max ? "unzoom" : "zoom"}.svg`).size(14));
}

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** A small button; `primary` is the accent one (the action a form exists for), `tall` the header's 30px one. */
function button(t, id, text, enabled, onClick, primary = false, tall = false) {
  return h_flex().id(id).h(tall ? 30 : 26).px(tall ? 12 : 10).flex_none().items_center().rounded(tall ? 8 : 6).border(1)
    .when(tall, (el) => el.font_weight(500))
    .border_color(primary && enabled ? t.accent : t.border)
    .bg(primary && enabled ? t.accent : t.background)
    .text_color(!enabled ? t.dim : primary ? t.accent_foreground : t.muted)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => (primary ? s.opacity(0.86) : s.bg(t.raised).text_color(t.foreground)))
      .on_click((_e, cx) => onClick(cx)))
    .child(text);
}

/** A test's what, its result and the result's colour (work.js tests()): a buildbot run, a sanity run, a run going
 *  on, or a journal run (exit code 0 passes). */
function outcome(t, r) {
  const pass = { icon: "check", color: t.accent }, fail = { icon: "close", color: t.ansi1 };
  const stop = { icon: "stop", color: t.muted }, running = { icon: "spinner", color: t.muted, spin: true };
  if (r.kind === "build") return [r.builder, { ...(r.ok ? pass : r.ok === false ? fail : stop), word: r.result }];
  if (r.kind === "sanity") {
    const failed = r.failed?.length || 0;
    return [`sanity ${r.name}${failed ? `: ${r.failed.join(", ")}` : ""}`,
      failed ? { ...fail, count: failed, word: `${failed} failed` } : { ...(r.state === "running" ? running : r.state === "done" ? pass : stop), word: r.state }];
  }
  if (r.kind === "running") return [shortCmd(r.cmd), { ...running, word: "running" }];
  return [shortCmd(r.cmd), r.code === 0 ? { ...pass, word: "pass" } : r.code == null ? { ...stop, word: "no result" } : { ...fail, word: `fail (exit ${r.code})` }];
}

/** outcome()'s result as an icon (spinning while it runs) with the failed count beside it; the word is its tooltip. */
function resultMark(t, id, m) {
  const icon = svg(PI(m.icon)).size(14);
  return h_flex().id(id).flex_none().h(20).gap(4).items_center().text_color(m.color).tooltip(m.word).accessibility_label(m.word)
    .child(m.spin ? icon.spin(900) : icon)
    .when(!!m.count, (el) => el.child(div().font_family(mono()).text_size(12).child(String(m.count))));
}

/** A local date and time, "2026-11-16 13:05". */
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A duration in seconds: "45s", "3m 05s", "1h 02m"; "" when not known. */
function took(s) {
  if (s == null) return "";
  const p = (n) => String(n).padStart(2, "0");
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${p(s % 60)}s` : `${Math.floor(s / 3600)}h ${p(Math.floor(s / 60) % 60)}m`;
}

async function run(source, argv, parse) {
  if (argv.includes(undefined) || argv.includes(null)) return { state: "error", error: "provider script not found" };
  try {
    const r = await exec(argv[0], argv.slice(1), { on: source.machine, timeout: TIMEOUT_MS });
    if (r.code === 127) return { state: "error", error: `no ${argv[0]}` };
    if (r.code !== 0) return { state: "error", error: (r.stderr || `exit ${r.code}`).trim().split("\n").pop() };
    return { state: "ok", value: parse(r.stdout) };
  } catch (error) {
    return { state: "error", error: String(error.message || error).split("\n")[0] };
  }
}

/** The value of `field` most of `list` has; "" when none has one. */
function mostCommon(list, field) {
  const counts = new Map();
  for (const x of list) if (x[field]) counts.set(x[field], (counts.get(x[field]) || 0) + 1);
  let best = "", most = 0;
  for (const [value, n] of counts) if (n > most) [best, most] = [value, n];
  return best;
}
