// Machines: the work machines Leo tracks in Herdr, HIL setups and plain ones, and their upkeep.
// Work only (home folder of user 13lbise); leo-tabs and prefix hide it elsewhere.
// The list is localStorage "machines": [{ host, target, gen, nick }]. `nick`, optional, is Leo's
// name for it, shown small beside the hostname. The list's order is the panel's: drag a row, or J/K. The hardware comes from the
// hostname (model.js hardware()); `gen`, the ASIC generation (TO4/TO5), is Leo's choice and
// defaults to TO4. Each machine is matched to its Herdr machine by hostname (hc machine ls).
// probe.py runs on each (python3 -c) on Refresh, else when its last probe is a few minutes old: per
// andromeda folder (~/andromeda, ~/andromeda-2, ...) env, branches, runs and the latest sanity run; work
// only that machine has, runs in progress and the andromeda journal. Probes go through shared
// "machines.reports" ({ host: { at, report } | { at, error, report: the last one } }), so another mod's probe counts here and
// the other way round. Shared "machines.hosts" is the list for other mods: [{ host, name (Herdr's), nick, gen }].
// Add: a host Herdr has is just listed; otherwise a terminal runs `dotfiles-fleet add` (ssh key,
// fleet host list, Herdr) on WSL (Windows) or here (Linux), and the panel waits for Herdr to have it.
// The Add form also asks whether to install dotfiles (complete installer, sudo) and andromeda (which
// env); the same terminal then installs what the machine lacks (dotfiles-fleet add --dotfiles
// --andromeda GEN). Set up does that later for a listed machine (dotfiles-fleet setup).
// A machine whose dotfiles are behind (or could not be fetched) or whose offline Pi is older than the newest archive
// (probe.py "outdated") says so in amber, here and on its tag in the sidebar (leo-sidebar), and the tab bar's
// Machines button gets an amber dot (leo-tabs). After Update the row says "Updating…" and the machine is probed every
// 10s (watchUpdates) until its report is clean, so the amber goes soon after the update ends.
// A machine whose dotfiles predate the andromeda journal (probe.py "recording" false) says "Not recording": its
// build.py and sanity runs go unrecorded for tickets until it is updated (its Pi sessions are read from Pi's files).
// Release: Herdr forgets the machine (hc machine rm) and the fleet list drops it; nothing on the
// machine changes. Actions open a terminal tab on the machine so their output and prompts show:
// update (or every machine's at once, from the header), andromeda update (pull, extract, update) and env switch (extract --force to the
// chosen gen). The andromeda ones (and open) act on the chosen folder (details or f, when there are several).
// They wipe _obj, so they ask twice, and they are refused while a checkout of that folder has tracked
// changes (extract --force resets them) or a run of mine is going in it.
// Update runs the "Machines" bash script of the Update scripts settings (header's sliders button), shared
// "machines.update" { machines, local } so Tickets' Start work runs it too; the "Local machine" script runs from there
// on the local machine (WSL on Windows), e.g. Pi's offline package that the machines' pi_update.sh installs.
// A side panel (layouts/leo.json's `machines` block), opened from the Machines button in the tab bar
// or leo-tabs.machines, maximized with leo-tabs.max (mods/leo-tabs). Keyboard: see HELP.

import { View, div, svg } from "gpui-kit";
import { Input, InputState, ScrollHandle, Textarea, TextareaState, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, hc, home, layout, settings, nextCommand, readTextFile, run, setShared, shared, spaces, theme } from "herdr";
import { GENS, bare, blockers, checkouts, groups, hardware, onlyHere, refusal, sanityLine, short, target, unpushed } from "./model.js";

const WORK = /[\\/]13lbise$/i.test(home());
const WINDOWS = appHome().includes("\\");
const mono = () => settings().font_family || "JetBrains Mono";
const CLEAR = "#00000000";
const ICONS = "mods/machines/icons";
const POLL_MS = 3 * 60 * 1000; // a report this old is probed again
const CHECK_MS = 60 * 1000; // how often reports are checked for that
const REPORTS = "machines.reports";
const HOSTS = "machines.hosts";
const UPDATE = "machines.update";
const UPDATE_DEFAULT = {
  machines: `"$HOME/.scripts/dotfiles" update\n"$HOME/.scripts/pi_update.sh"`,
  local: `pi update --all && "$HOME/.scripts/pi_package.sh"`,
};
const ADD_POLL_MS = 5000;
const ADD_WAIT_MS = 10 * 60 * 1000;
const UPDATE_POLL_MS = 10 * 1000; // a machine being updated is probed this often...
const UPDATE_WAIT_MS = 20 * 60 * 1000; // ...until its report is clean, or this long
const TIMEOUT_MS = 60000;
const HELP = ["j/k move", "J/K reorder", "enter open", "i details", "d update", "D update everywhere", "f andromeda folder", "a andromeda", "s switch env", "t TO4/TO5",
  "e nickname", "u set up", "n add", "w sanity report", "r refresh", "m maximize", "q close"];

const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;
/** dotfiles-fleet add/setup options: install dotfiles, andromeda extracted to `env` ("TO4"; null: none). */
const setupFlags = (dotfiles, env) => [dotfiles && "--dotfiles", env && `--andromeda ${env.toLowerCase()}`].filter(Boolean).join(" ");

export default class Machines extends View {
  init(_props, cx) {
    this.probing = new Set(); // hosts this copy is probing
    this.folder = {}; // host -> the name of the andromeda folder its actions act on (default: the first)
    this.herdr = new Map(); // host -> { name, state } from hc machine ls
    this.fleet = undefined; // where dotfiles-fleet runs: WSL's machine name (Windows), null (here, Linux)
    this.adding = {}; // host -> when its dotfiles-fleet add started
    this.updating = {}; // host -> when its update started (watchUpdates)
    this.errors = {}; // host -> what the last add or release said
    this.details = new Set(); // hosts whose details are open
    this.confirm = ""; // the action waiting for its second press
    this.at = 0; // the row the keyboard is on
    this.help = false;
    this.form = false; // the Add form is open
    this.formDot = true; // install dotfiles
    this.formEnv = undefined; // andromeda env to install (null: none); undefined: from the hostname
    this.formError = "";
    this.typing = false;
    this.naming = ""; // the host whose nickname is being typed
    this.pressed = null; // the host whose row is being dragged
    this.over = null; // the host whose row it would drop on
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.field = InputState.new({ placeholder: "Hostname, e.g. pevb105" });
    this.field.on("submit", (_e, cx) => this.submit(cx));
    this.field.on("change", (_e, cx) => { this.formError = ""; cx.notify(); });
    this.field.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.field.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.scripting = false; // the Update scripts settings are open
    this.scripts = { machines: TextareaState.new({ rows: 3 }), local: TextareaState.new({ rows: 2 }) };
    for (const field of Object.values(this.scripts)) {
      field.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
      field.on("change", (_e, cx) => cx.notify()); // "Run locally" follows what is typed
      field.on("blur", (_e, cx) => { this.typing = false; this.saveScripts(); cx.notify(); });
    }
    this.nameField = InputState.new({ placeholder: "Nickname; empty for none" });
    this.nameField.on("submit", (_e, cx) => { this.endRename(true); cx.notify(); });
    this.nameField.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    // Clicking elsewhere keeps what was typed, and leaves focus where it went.
    this.nameField.on("blur", (_e, cx) => { this.typing = false; this.endRename(true, false); cx.notify(); });
    // "focus": leo-tabs showed the panel, or pane.go moved here (mod.json "focusable").
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") (this.form ? this.field : this.handle).focus();
        cx.notify();
      }
    });
    try { this.list = JSON.parse(localStorage.getItem("machines") || "null"); } catch { this.list = null; }
    if (!WORK || checking()) return;
    if (!shared(UPDATE)) setShared(UPDATE, UPDATE_DEFAULT);
    cx.spawn(async (cx) => {
      this.script = await readTextFile(`${appHome()}/mods/machines/probe.py`);
      this.refresh(cx);
    });
    cx.timer.every(CHECK_MS, (cx) => this.refresh(cx));
    cx.timer.every(ADD_POLL_MS, (cx) => {
      if (Object.keys(this.adding).length) this.refresh(cx, { adds: true });
      this.watchUpdates(cx);
    });
  }

  /** Probes each machine being updated every UPDATE_POLL_MS until its report is up to date, so its amber goes
   *  soon after the update ends. The update's own terminal can't tell: Herdr leaves a shell there. */
  watchUpdates(cx) {
    for (const [host, at] of Object.entries(this.updating)) {
      const p = this.probed(host);
      if ((p && p.at > at && !p.error && !p.report?.outdated?.length) || Date.now() - at > UPDATE_WAIT_MS) {
        delete this.updating[host];
        cx.notify();
      } else if (Date.now() - (p?.at || 0) >= UPDATE_POLL_MS) this.probe(host, cx, true);
    }
  }

  save() {
    localStorage.setItem("machines", JSON.stringify(this.list));
    this.publish();
  }

  /** Sets shared "machines.hosts" when it changed (setting it re-renders every mod). */
  publish() {
    const hosts = (this.list || []).map((e) => ({ host: e.host, name: this.herdr.get(e.host)?.name ?? null, nick: e.nick ?? null, gen: e.gen ?? null }));
    if (JSON.stringify(hosts) !== JSON.stringify(shared(HOSTS))) setShared(HOSTS, hosts);
  }

  /** The Herdr machines by hostname, then probes the stale reports; `force`: every report;
   *  `adds`: only look for machines being added. */
  async refresh(cx, { force = false, adds = false } = {}) {
    if (!this.script || this.listing) return;
    this.listing = true;
    try {
      const r = await hc(["machine", "ls", "--json"]);
      if (r.code === 0) {
        const all = JSON.parse(r.stdout).machines.filter((m) => !m.temporary && m.host);
        this.herdr = new Map(all.map((m) => [m.host.toLowerCase(), { name: m.name, state: m.state }]));
        this.fleet = WINDOWS ? all.find((m) => /^wsl(\.exe)?\b/i.test(m.target || ""))?.name : null;
        if (this.list === null) this.migrate();
        else this.publish();
      }
    } catch { /* keeps the last list; probes report unreachable machines */ }
    this.listing = false;
    if (this.list === null) return cx.notify();
    for (const [host, at] of Object.entries(this.adding)) {
      if (this.herdr.has(host)) { delete this.adding[host]; this.probe(host, cx, true); }
      else if (Date.now() - at > ADD_WAIT_MS) delete this.adding[host];
    }
    if (!adds) {
      // Read again each round: a reload keeps this view, and probe.py may have changed.
      this.script = (await readTextFile(`${appHome()}/mods/machines/probe.py`).catch(() => "")) || this.script;
      for (const { host } of this.list) this.probe(host, cx, force);
    }
    cx.notify();
  }

  /** The panel used to list every machine with a harness config ("known", by Herdr name). */
  migrate() {
    let known = [];
    try { known = JSON.parse(localStorage.getItem("known") || "[]"); } catch { /* none */ }
    const hosts = [...this.herdr].filter(([, m]) => known.includes(m.name)).map(([host]) => host);
    // gen null: taken from the env andromeda has extracted on the first probe.
    this.list = hosts.map((host) => ({ host, target: host, gen: null }));
    this.save();
    localStorage.removeItem("known");
  }

  /** Probes `host` when its shared report is stale (`force`: anyway) and shares what it found. */
  probe(host, cx, force = false) {
    const m = this.herdr.get(host);
    if (!m || this.probing.has(host) || (!force && Date.now() - (this.probed(host)?.at || 0) < POLL_MS)) return;
    this.probing.add(host);
    cx.spawn(async (cx) => {
      let found;
      try {
        const r = await exec("python3", ["-c", this.script], { on: m.name, timeout: TIMEOUT_MS });
        if (r.code !== 0) throw new Error((r.stderr || `exit ${r.code}`).trim().split("\n").pop());
        const report = JSON.parse(r.stdout);
        found = { at: Date.now(), report };
        const entry = this.entry(host), env = report.andromeda[0]?.env?.toUpperCase();
        if (entry && !entry.gen && (env || hardware(host, report.asics))) {
          entry.gen = GENS.includes(env) ? env : GENS[0];
          this.save();
        }
      } catch (error) {
        // The last report stays, so an unreachable machine still shows what it held, and its journal is kept.
        found = { at: Date.now(), error: String(error.message || error).split("\n")[0], report: this.probed(host)?.report };
      }
      this.probing.delete(host);
      setShared(REPORTS, { .../** @type {object} */ (shared(REPORTS) || {}), [host]: found });
      cx.notify();
    });
  }

  /** `host`'s latest probe, by any mod: { at, report } or { at, error }. */
  probed(host) {
    return /** @type {Record<string, any>} */ (shared(REPORTS) || {})[host];
  }

  /** The andromeda folder `host`'s actions act on: the one picked, else the first; undefined: none. */
  chosen(host) {
    const folders = this.probed(host)?.report?.andromeda || [];
    return folders.find((a) => a.name === this.folder[host]) || folders[0];
  }

  /** Picks the next andromeda folder of `host`; a pending action's question is dropped. */
  nextFolder(host, name) {
    const folders = this.probed(host)?.report?.andromeda || [];
    this.folder[host] = name || folders[(folders.indexOf(this.chosen(host)) + 1) % folders.length]?.name;
    this.confirm = "";
  }

  entry(host) {
    return this.list?.find((e) => e.host === host);
  }

  /** The machines listed, in order. */
  hosts() {
    return (this.list || []).map((e) => e.host);
  }

  /** Puts `host` at position `to` of the list. */
  move(host, to) {
    const from = this.hosts().indexOf(host);
    if (from < 0 || to < 0 || to >= this.list.length || from === to) return;
    const [entry] = this.list.splice(from, 1);
    this.list.splice(to, 0, entry);
    this.save();
    this.at = to;
    this.scroll.scroll_to_item(to);
  }

  /** Asks for a second press before `then` runs; the question goes away after a while. */
  confirmed(key, cx, then) {
    if (this.confirm === key) {
      this.confirm = "";
      return then();
    }
    this.confirm = key;
    cx.timer.after(4000, (cx) => { if (this.confirm === key) { this.confirm = ""; cx.notify(); } });
    cx.notify();
  }

  /** The update scripts (shared "machines.update"). */
  updates() {
    const u = /** @type {any} */ (shared(UPDATE));
    // `laptop`: the local script's first name.
    return u ? { machines: u.machines ?? "", local: u.local ?? u.laptop ?? "" } : UPDATE_DEFAULT;
  }

  openScripts() {
    const u = this.updates();
    this.scripting = true;
    this.scripts.machines.set_value(u.machines);
    this.scripts.local.set_value(u.local);
    this.scripts.machines.focus();
  }

  /** Shares the scripts as typed, when they changed. */
  saveScripts() {
    if (!this.scripting) return;
    const next = { machines: this.scripts.machines.value().trim(), local: this.scripts.local.value().trim() };
    if (JSON.stringify(next) !== JSON.stringify(this.updates())) setShared(UPDATE, next);
  }

  closeScripts() {
    this.saveScripts();
    this.scripting = false;
    this.handle.focus();
  }

  /** Runs `script` in bash in a new tab on `machine` (null: here), in a space there that is in
   *  `folder` if one is, else its first. Herdr leaves a login shell there once it ends. */
  terminal(machine, title, script, folder) {
    const on = spaces().filter((s) => s.machine === machine);
    const space = (folder && on.find((s) => s.folder.startsWith(folder))) || on[0];
    const argv = ["bash", "-lc", script];
    if (space) run("tab.new", { space: space.id, name: title, argv, ...(folder ? { folder } : {}) });
    else run("space.new", { machine: machine ?? "", tab: title, argv, ...(folder ? { folder } : {}) });
  }

  open(host) {
    const m = this.herdr.get(host);
    if (!m) return;
    const folder = this.chosen(host)?.path;
    const on = spaces().filter((s) => s.machine === m.name);
    const space = (folder && on.find((s) => s.folder.startsWith(folder))) || on[0];
    if (space) run("space.select", { id: space.id });
    else run("space.new", { machine: m.name, ...(folder ? { folder } : {}) });
  }

  /** Lists `typed` and, when Herdr lacks it, starts dotfiles-fleet add for it. */
  submit(cx) {
    const t = target(this.field.value());
    if (!t) { this.formError = "Type a hostname, e.g. pevb105 or ch03wxpts01."; return cx.notify(); }
    const host = bare(t);
    if (this.entry(host)) { this.formError = `${short(host)} is already listed.`; return cx.notify(); }
    const env = this.formEnvFor(host), flags = setupFlags(this.formDot, env);
    this.list = [...(this.list || []), { host, target: t, gen: env || (hardware(host) ? GENS[0] : null) }];
    this.save();
    this.closeForm();
    this.at = this.hosts().indexOf(host);
    if (!this.herdr.has(host)) this.addToHerdr(host, cx, flags);
    else {
      this.probe(host, cx);
      if (flags) this.setup(host, flags, cx);
    }
    cx.notify();
  }

  /** The andromeda env the Add form installs on `host`: picked, else TO4 for a hardware setup; null: none. */
  formEnvFor(host) {
    return this.formEnv !== undefined ? this.formEnv : hardware(host) ? GENS[0] : null;
  }

  /** Runs dotfiles-fleet `args` in a terminal tab where the fleet lives: WSL (Windows), here (Linux). */
  fleetRun(host, title, args, cx) {
    delete this.errors[host];
    if (this.fleet === undefined) {
      this.errors[host] = "No WSL machine in Herdr to run dotfiles-fleet from.";
      cx.notify();
      return false;
    }
    this.terminal(this.fleet, `${title} ${short(host)}`, `"$HOME/.scripts/dotfiles-fleet" ${args}`);
    cx.notify();
    return true;
  }

  /** `flags`: what to install once it is in Herdr (setupFlags). */
  addToHerdr(host, cx, flags = "") {
    if (this.fleetRun(host, "add", `add ${quote(this.entry(host).target)} ${flags}`, cx)) this.adding[host] = Date.now();
  }

  /** Installs what `flags` ask and the machine lacks; what it has stays as it is. */
  setup(host, flags, cx) {
    this.fleetRun(host, "setup", `setup ${quote(this.entry(host).target)} ${flags}`, cx);
  }

  /** Stops tracking `host`: Herdr forgets it and the fleet list drops it; the machine keeps everything. */
  release(host, cx) {
    const m = this.herdr.get(host);
    this.releasing = host;
    cx.spawn(async (cx) => {
      if (m) {
        const r = await hc(["machine", "rm", m.name]).catch((e) => ({ code: 1, stderr: String(e.message || e) }));
        if (r.code !== 0) {
          this.errors[host] = `Herdr kept it: ${(r.stderr || `exit ${r.code}`).trim().split("\n").pop()}`;
          this.releasing = "";
          return cx.notify();
        }
      }
      // The fleet list may say user@host.domain; matched as bare() does. Best effort.
      if (this.fleet !== undefined) {
        const script = `f="$HOME/.scripts/dotfiles-fleet"; "$f" list | while read -r t _; do s=\${t#*@}; s=\${s%%[.:]*}; ` +
          `[ "\${s,,}" = ${quote(host)} ] && "$f" remove "$t"; done; true`;
        exec("bash", ["-lc", script], { on: this.fleet, timeout: TIMEOUT_MS }).catch(() => {});
      }
      this.list = this.list.filter((e) => e.host !== host);
      this.save();
      // Its shared report stays: what it saw outlives the machine.
      for (const map of [this.folder, this.errors, this.adding]) delete map[host];
      this.probing.delete(host);
      this.details.delete(host);
      this.herdr.delete(host);
      this.releasing = "";
      cx.notify();
    });
  }

  setGen(host, gen) {
    const entry = this.entry(host);
    if (!entry || entry.gen === gen) return;
    entry.gen = gen;
    this.save();
  }

  startRename(host) {
    this.naming = host;
    this.details.add(host);
    this.nameField.set_value(this.entry(host)?.nick || "");
    this.nameField.focus();
  }

  /** Stops typing a nickname; `keep` saves it (empty: none). */
  endRename(keep, refocus = true) {
    const entry = this.entry(this.naming);
    this.naming = "";
    if (!entry) return;
    if (keep) {
      const nick = this.nameField.value().trim();
      if (nick) entry.nick = nick;
      else delete entry.nick;
      this.save();
    }
    if (refocus) this.handle.focus();
  }

  openForm() {
    this.form = true;
    this.formDot = true;
    this.formEnv = undefined;
    this.formError = "";
    this.field.focus();
  }

  closeForm() {
    this.form = false;
    this.field.set_value("");
    this.formError = "";
    this.handle.focus();
  }

  /** What can be done on `host`: `why` the andromeda ones can't, and the actions (buttons and keys). */
  plan(host) {
    const probed = this.probed(host), report = probed?.report, m = this.herdr.get(host);
    if (!report || !m || probed?.error) return null;
    const a = this.chosen(host), d = report.dotfiles;
    const why = a ? refusal(a) : "";
    const script = this.updates().machines;
    const stale = report.outdated || [];
    const items = [
      { key: "open", icon: "terminal", tip: "Open its space", enabled: true, run: () => this.open(host) },
      { key: "update", icon: "home", enabled: !!script, attention: stale.length > 0,
        tip: !script ? "No update script (Update scripts)" : stale.length ? `Update (${stale.join(" · ")})` : "Update",
        run: () => { this.terminal(m.name, "update", script); this.updating[host] = Date.now(); } },
    ];
    const gen = this.entry(host)?.gen?.toLowerCase();
    const flags = setupFlags(!d, !a && gen);
    if (flags) items.push({ key: "setup", icon: "setup", enabled: this.fleet !== undefined, run: (cx) => this.setup(host, flags, cx),
      tip: `Set up: install ${[!d && "dotfiles (complete installer)", !a && gen && `andromeda ${gen}`].filter(Boolean).join(" and ")}` });
    if (!a) return { why: "", items };
    const name = report.andromeda.length > 1 ? a.name : "andromeda";
    const andromeda = (key, icon, tip, title, script, extra) => ({ key, icon, tip, enabled: !why, confirm: true, ...extra,
      run: () => this.terminal(m.name, title, `cd ${quote(a.path)} && source sourceme && ${script}`, a.path) });
    const env = a.env && /^[\w.-]+$/.test(a.env) ? a.env : null;
    if (env) items.push(andromeda("andromeda", "pull", `Update ${name}: pull, extract ${env}, update`, `${name} update`,
      `git pull --rebase && python3 swcmp.py extract ${env} && python3 swcmp.py update`));
    if (gen && gen !== a.env) {
      const has = a.envs.includes(gen);
      items.push(andromeda("switch", "switch", has ? `Switch ${name} to ${gen} (extract --force)` : `This ${name} has no ${gen} env`,
        `extract ${gen}`, `python3 swcmp.py extract ${gen} --force`, { enabled: !why && has, attention: true }));
    }
    return { why, items };
  }

  /** The update of every machine that can take one now (reachable, a script set). */
  everyUpdate() {
    return this.hosts().map((host) => this.plan(host)?.items.find((i) => i.key === "update" && i.enabled)).filter(Boolean);
  }

  press(host, item, cx) {
    if (!item?.enabled) return;
    if (item.confirm) this.confirmed(`${item.key}-${host}`, cx, item.run);
    else item.run(cx);
  }

  /** A key on the focused panel (`name`: the character typed, else the key's name); true when taken. */
  key(name, cx) {
    if (this.typing) {
      if (name !== "escape") return false;
      if (this.naming) this.endRename(false);
      else if (this.scripting) this.closeScripts();
      else this.closeForm();
      return true;
    }
    const hosts = this.hosts(), host = hosts[this.at], plan = host && this.plan(host);
    const item = (key) => plan?.items.find((i) => i.key === key);
    if (name === "j" || name === "k" || name === "down" || name === "up") {
      this.at = Math.max(0, Math.min(hosts.length - 1, this.at + (name === "j" || name === "down" ? 1 : -1)));
      this.scroll.scroll_to_item(this.at);
    } else if ((name === "J" || name === "K") && host) this.move(host, this.at + (name === "J" ? 1 : -1));
    else if (name === "r") this.refresh(cx, { force: true });
    else if (name === "n") this.openForm();
    else if (name === "D") this.everyUpdate().forEach((i) => i.run());
    else if (name === "m") run("leo-tabs.max");
    else if (name === "q") run("leo-tabs.machines");
    else if (name === "?") this.help = !this.help;
    else if (!host) return false;
    else if (name === "enter" || name === "o") this.open(host);
    else if (name === "i" || name === "space" || name === "l" || name === "h") {
      if (this.details.has(host) && name !== "l") this.details.delete(host);
      else if (name !== "h") this.details.add(host);
    } else if (name === "t") {
      const gen = this.entry(host).gen;
      this.setGen(host, GENS[(GENS.indexOf(gen) + 1) % GENS.length]);
    } else if (name === "f") this.nextFolder(host);
    else if (name === "w" && this.chosen(host)?.sanity?.url) cx.open_url(this.chosen(host).sanity.url);
    else if (name === "d") this.press(host, item("update"), cx);
    else if (name === "a") this.press(host, item("andromeda"), cx);
    else if (name === "s") this.press(host, item("switch"), cx);
    else if (name === "u") this.press(host, item("setup"), cx);
    else if (name === "e") this.startRename(host);
    else return false;
    return true;
  }

  render(cx) {
    const t = theme();
    if (!WORK) return div().size_full().p(18).text_color(t.muted).child("Machines is for the work machines.");
    const hosts = this.hosts();
    const focused = this.handle.is_focused();
    this.at = Math.max(0, Math.min(this.at, hosts.length - 1));
    const loading = this.listing || this.probing.size > 0;
    const everyUpdate = this.everyUpdate();

    const header = h_flex().items_center().gap(6)
      .child(div().font_semibold().child("Machines"))
      .when(loading, (el) => el.child(spinner(t)))
      .child(div().flex_1())
      .child(iconButton(t, "add", "plus", "Add a machine (n)", (cx) => { this.form ? this.closeForm() : this.openForm(); cx.notify(); },
        { on: this.form }))
      .child(iconButton(t, "update-all", "home", everyUpdate.length
        ? `Update ${everyUpdate.length} machine${everyUpdate.length > 1 ? "s" : ""} (D)` : "No machine can update now",
        () => everyUpdate.forEach((i) => i.run()), { enabled: everyUpdate.length > 0, attention: everyUpdate.some((i) => i.attention) }))
      .child(iconButton(t, "scripts", "sliders", "Update scripts", (cx) => { this.scripting ? this.closeScripts() : this.openScripts(); cx.notify(); },
        { on: this.scripting }))
      .child(iconButton(t, "refresh", "refresh", "Check every machine again (r)", (cx) => this.refresh(cx, { force: true })))
      .child(maxButton(t));

    const empty = !hosts.length && !this.form;
    return v_flex().id("machines-root").size_full().bg(t.background).text_color(t.foreground).text_size(13)
      .p(12).gap(12).rounded(10).border_1().border_color(focused ? t.input : t.border).overflow_hidden()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.alt || e.modifiers.platform) return;
        if (this.key(e.key_char && e.key_char.trim() ? e.key_char : e.key, cx)) { cx.stop_propagation(); cx.notify(); }
      })
      .child(header)
      .when(this.help, (el) => el.child(div().text_size(12).text_color(t.muted).whitespace_normal().child(HELP.join(" · "))))
      .when(this.scripting, (el) => el.child(this.scriptsForm(t)))
      .when(this.form, (el) => el.child(this.addForm(t)))
      .when(hosts.length > 0, (el) => el.child(v_flex().id("machines-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        // A release anywhere else, or leaving the list, ends a drag without a move.
        .on_mouse_up("left", (_e, cx) => { this.pressed = this.over = null; cx.notify(); })
        .on_hover((hovered, cx) => { if (!hovered && this.pressed) { this.pressed = this.over = null; cx.notify(); } })
        .child(v_flex().rounded(10).border(1).border_color(t.border).overflow_hidden()
          .children(hosts.map((host, i) => this.row(t, host, i, focused && i === this.at))))))
      .when(empty, (el) => el.child(v_flex().flex_1().items_center().justify_center().gap(6).px(12)
        .child(div().text_size(15).font_weight(500).child(this.list ? "No machines yet" : "Loading…"))
        .when(!!this.list, (el) => el
          .child(div().max_w(300).text_center().whitespace_normal().text_color(t.muted)
            .child("Add a setup or a plain machine by hostname, then keep its dotfiles and andromeda up to date from here."))
          .child(div().pt(8).child(primaryButton(t, "empty-add", "Add machine", () => this.openForm()))))));
  }

  /** The update scripts (bash, run in a terminal tab), saved when a field loses focus or Done. */
  scriptsForm(t) {
    const field = (label, note, state) => v_flex().gap(4).text_size(12)
      .child(div().text_color(t.foreground).child(label))
      .child(div().text_color(t.dim).whitespace_normal().child(note))
      .child(div().rounded(7).border(1).border_color(t.input).bg(t.surface).px(8).py(4).font_family(mono())
        .child(Textarea.new(state).w_full().text_size(12)));
    const local = this.scripts.local.value().trim();
    return v_flex().gap(10).p(12).rounded(10).border(1).border_color(t.input)
      .child(div().font_semibold().child("Update scripts"))
      .child(field("Machines", "Runs when you update a machine, and before work on a ticket starts there.", this.scripts.machines))
      .child(field("Local machine", "Runs when you press Run locally.", this.scripts.local))
      .child(h_flex().gap(6).justify_end()
        .child(textButton(t, "scripts-local", "Run locally", () => this.terminal(this.fleet, "local update", local),
          { icon: "terminal", enabled: !!local && this.fleet !== undefined }))
        .child(primaryButton(t, "scripts-done", "Done", (cx) => { this.closeScripts(); cx.notify(); })));
  }

  addForm(t) {
    const typed = target(this.field.value());
    const host = typed && bare(typed);
    const hw = host ? hardware(host) : "";
    const inHerdr = host && this.herdr.has(host);
    const listed = new Set(this.hosts());
    const untracked = [...this.herdr.keys()].filter((h) => !listed.has(h) && h !== host).sort();
    const env = this.formEnvFor(host || ""), installs = this.formDot || !!env;
    const term = WINDOWS ? "WSL terminal" : "terminal";
    const note = this.formError
      ? div().text_size(12).text_color(t.ansi1).whitespace_normal().child(this.formError)
      : host && (!inHerdr || installs) && div().text_size(12).text_color(t.muted).whitespace_normal()
        .child(!inHerdr ? `A ${term} adds it to Herdr${installs ? " and installs what it lacks" : ""}; it may ask the password once.`
          : `A ${term} installs what it lacks.`);
    const choice = (label, seg) => h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(12).text_color(t.muted).child(label)).child(seg);
    return v_flex().gap(10).p(12).rounded(10).border(1).border_color(t.input)
      .child(div().font_semibold().child("Add machine"))
      .child(h_flex().h(30).px(8).items_center().rounded(7).border(1).border_color(t.input).bg(t.surface)
        .child(Input.new(this.field).w_full().text_size(13)))
      .child(h_flex().gap(8).items_center().min_h(26)
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).truncate()
          .child(!host ? "PEVB, UBOARD3 and Sonic come from the hostname" : hw ? `${hw} setup` : "No hardware setup")))
      .child(choice("Dotfiles, complete install (sudo)", segmented(t, "form-dot", ["Install", "Skip"], this.formDot ? "Install" : "Skip",
        (c, cx) => { this.formDot = c === "Install"; cx.notify(); })))
      .child(choice("Andromeda", segmented(t, "form-env", ["Skip", ...GENS], env || "Skip",
        (c, cx) => { this.formEnv = c === "Skip" ? null : c; cx.notify(); })))
      .when(untracked.length > 0, (el) => el.child(v_flex().gap(6)
        .child(div().text_size(12).text_color(t.dim).child("In Herdr, not listed"))
        .child(h_flex().flex_wrap().gap(6).children(untracked.map((h) => chip(t, `pick-${h}`, short(h), (cx) => {
          this.field.set_value(h);
          this.field.focus();
          cx.notify();
        }))))))
      .when(!!note, (el) => el.child(note))
      .child(h_flex().gap(6).justify_end()
        .child(textButton(t, "form-cancel", "Cancel", (cx) => { this.closeForm(); cx.notify(); }))
        .child(primaryButton(t, "form-add", inHerdr || !host ? "Add" : "Add to Herdr", (cx) => this.submit(cx), !!host)));
  }

  row(t, host, i, picked) {
    const entry = this.entry(host), m = this.herdr.get(host), probed = this.probed(host), report = probed?.report;
    const offline = !!probed?.error;
    const ok = !!report && !offline;
    const hw = hardware(host, report?.asics);
    const gen = entry.gen || (hw ? GENS[0] : null);
    const folders = report?.andromeda || [], a = this.chosen(host);
    const open = this.details.has(host);
    const plan = ok ? this.plan(host) : null;
    const asking = plan?.items.find((item) => this.confirm === `${item.key}-${host}`);
    const running = report?.runs || [];

    // The second line: what it is, then the one thing worth knowing now.
    const what = [hw || "No hardware", (hw || a) && gen].filter(Boolean).join(" · ");
    const where = folders.length > 1 ? `${a.name} ` : "";
    const muted = (s) => div().flex_none().text_color(t.muted).child(s);
    let news = null;
    if (asking) news = div().text_color(t.ansi1).truncate().child(asking.key === "switch" ? `Switch ${where}to ${gen.toLowerCase()} wipes _obj · press again` : "Wipes _obj · press again");
    else if (this.adding[host]) news = h_flex().gap(5).items_center().child(spinner(t)).child(muted("Adding to Herdr…"));
    else if (!m) news = div().text_color(t.ansi1).child("Not in Herdr");
    else if (offline) news = div().text_color(t.ansi1).truncate().child("Unreachable");
    else if (running.length) {
      const mine = running.some((r) => r.mine);
      news = h_flex().gap(5).items_center().min_w(0).child(spinner(t))
        .child(div().truncate().text_color(t.muted).child(mine ? (folders.some((f) => f.sanity?.state === "running") ? "Sanity running" : "Running") : `${running[0].user} is testing`));
    } else if (this.updating[host] && report?.outdated?.length) news = h_flex().gap(5).items_center().child(spinner(t)).child(muted("Updating…"));
    else if (ok && report.outdated?.length) news = div().text_color(t.ansi3).truncate().child(report.outdated.join(" · "));
    else if (a && gen && a.env && gen.toLowerCase() !== a.env) news = div().text_color(t.foreground).child(`${where}on ${a.env}`);
    // Its dotfiles predate the journal: its build.py and sanity runs are not recorded for their tickets.
    else if (report?.recording === false) news = div().id(`deaf-${host}`).text_color(t.foreground).truncate()
      .tooltip("Its build.py and sanity runs are not recorded for tickets until it is updated").child("Not recording");

    const head = h_flex().id(`row-${host}`).px(12).py(9).gap(10).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", () => { this.pressed = host; this.over = host; })
      .on_click((_e, cx) => { this.at = i; open ? this.details.delete(host) : this.details.add(host); cx.notify(); })
      .child(div().size(7).rounded(4).flex_none().bg(ok ? t.foreground : t.dim))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_none().font_semibold().child(short(host)))
          .when(!!entry.nick, (el) => el.child(div().min_w(0).text_size(12).text_color(t.muted).truncate().child(entry.nick))))
        .child(h_flex().gap(6).items_center().min_w(0).text_size(12)
          .child(div().flex_none().text_color(t.muted).child(what))
          .when(!!news, (el) => el.child(div().flex_none().text_color(t.dim).child("·")).child(news))))
      .child(h_flex().gap(2).flex_none().items_center()
        .when(!!plan, (el) => el.children(plan.items.map((item) => iconButton(t, `${item.key}-${host}`, item.icon,
          asking === item ? "Wipes _obj: press again" : item.enabled ? item.tip : plan.why || item.tip, (cx) => this.press(host, item, cx),
          { enabled: item.enabled, attention: item.attention, warn: asking === item }))))
        .when(!m && !this.adding[host], (el) => el.child(iconButton(t, `readd-${host}`, "plus", "Add to Herdr again", (cx) => this.addToHerdr(host, cx))))
        .child(iconButton(t, `more-${host}`, open ? "chevron-down" : "chevron-right", open ? "Hide details (i)" : "Details (i)", (cx) => {
          this.at = i;
          open ? this.details.delete(host) : this.details.add(host);
          cx.notify();
        }, { on: open })));

    // Dragged here: a line where it would land, above when it comes from below.
    const from = this.pressed ? this.hosts().indexOf(this.pressed) : -1;
    const target = from >= 0 && this.over === host && from !== i;
    return v_flex().id(`item-${host}`).when(i > 0, (el) => el.border_t(1).border_color(t.border)).when(picked, (el) => el.bg(t.selected))
      .when(this.pressed === host && this.over !== host, (el) => el.opacity(0.5))
      .relative()
      .when(target, (el) => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent)
        .when(from > i, (el) => el.top(0)).when(from < i, (el) => el.bottom(0))))
      .on_mouse_move((_e, cx) => { if (this.pressed && this.over !== host) { this.over = host; cx.notify(); } })
      .on_mouse_up("left", (_e, cx) => {
        const pressed = this.pressed;
        this.pressed = this.over = null;
        if (pressed && pressed !== host) this.move(pressed, i);
        cx.notify();
      })
      .child(head)
      .when(open, (el) => el.child(this.detail(t, host, entry, hw, gen)));
  }

  detail(t, host, entry, hw, gen) {
    const probed = this.probed(host), report = probed?.report, m = this.herdr.get(host);
    const line = (label, ...content) => h_flex().gap(10).items_start()
      .child(div().w(76).flex_none().text_size(12).text_color(t.dim).child(label))
      .child(v_flex().flex_1().min_w(0).gap(2).children(content));
    const text = (s, color = t.muted) => div().text_size(12).text_color(color).whitespace_normal().child(s);
    const code = (s, color = t.muted) => div().font_family(mono()).text_size(12).text_color(color).truncate().child(s);
    const out = [];
    const folders = report?.andromeda || [], many = folders.length > 1;

    // The nickname is in the row's title; its field shows only while renaming (the button at the bottom).
    if (this.naming === host) out.push(line("Nickname", h_flex().h(26).px(8).items_center().rounded(7).border(1).border_color(t.input).bg(t.surface)
      .child(Input.new(this.nameField).w_full().text_size(12))));

    // A plain machine without andromeda picks one here to Set up.
    if (hw || report) out.push(h_flex().gap(10).items_center()
      .child(div().w(76).flex_none().text_size(12).text_color(t.dim).child(hw ? "ASIC" : "Env"))
      .child(segmented(t, `gen-${host}`, GENS, gen, (g, cx) => { this.setGen(host, g); cx.notify(); })));

    // The folder the row's andromeda actions act on.
    if (many) out.push(h_flex().gap(10).items_center()
      .child(div().w(76).flex_none().text_size(12).text_color(t.dim).child("Folder"))
      .child(segmented(t, `folder-${host}`, folders.map((a) => a.name), this.chosen(host).name, (n, cx) => { this.nextFolder(host, n); cx.notify(); })));

    if (probed?.error) out.push(line("Error", text(probed.error, t.ansi1)));
    if (report) {
      if (!folders.length) out.push(line("Andromeda", text("Not installed")));
      for (const a of folders) {
        const all = groups(a.repos), work = all.filter((g) => !g.base), base = all.filter((g) => g.base);
        const pushed = unpushed(a.repos), why = refusal(a);
        out.push(line(many ? a.name : "Andromeda",
          code(a.env ? `env ${a.env}` : "nothing extracted", t.foreground),
          ...work.map((g) => h_flex().gap(8).items_center().min_w(0)
            .child(code(g.branch, t.foreground)).child(div().flex_none().text_size(12).text_color(t.dim).child(g.names.join(" ")))),
          ...(base.length ? [code(base.map((g) => g.branch).filter((b, i, all) => all.indexOf(b) === i).join(" · "))] : []),
          ...(pushed.length ? [text(`Not pushed: ${pushed.join(" · ")}`, t.foreground)] : []),
          ...(why ? [text(why)] : [])));
      }
      const changes = blockers(checkouts(report)), kept = onlyHere(report);
      if (changes || kept) out.push(line("Only here",
        ...(changes ? [text(`Uncommitted: ${changes}`, t.foreground)] : []), ...(kept ? [text(kept)] : [])));
      const others = report.runs.filter((r) => !(r.mine && r.tool === "sanity")), tested = folders.filter((a) => a.sanity);
      if (others.length || tested.length) out.push(line("Tests",
        ...others.map((r) => text(`${r.mine ? "" : `${r.user}: `}${r.tool}.py ${r.args}`, r.mine ? t.foreground : t.muted)),
        ...tested.flatMap(({ name, sanity }) => [h_flex().gap(8).items_start().min_w(0)
          .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).text_color(sanity.state === "running" ? t.foreground : t.muted)
            .child((many ? `${name} · ` : "") + sanityLine(sanity)))
          .when(!!sanity.url, (el) => el.child(textButton(t, `report-${host}-${name}`, "Report ↗", (cx) => cx.open_url(sanity.url)))),
          ...(sanity.failed.length ? [text(`Failed: ${sanity.failed.join(", ")}`, t.ansi1)] : [])])));
      // Up to date says nothing; the row says what is out of date.
      const d = report.dotfiles, p = report.pi;
      if (d?.behind !== 0 || d.fetched === false) out.push(line("Dotfiles", text(!d ? "Not installed" : d.behind ? `${d.behind} behind`
        : d.fetched === false ? "Could not fetch: no SSH agent on the machine? Up to date with its last fetch" : `On ${d.branch}, no upstream`,
        d?.behind || d?.fetched === false ? t.ansi3 : t.muted)));
      if (p && (p.behind || !p.latest)) out.push(line("Pi", text(p.behind ? `${p.version}, ${p.latest !== p.version ? `archive has ${p.latest}` : "newer archive (packages)"}` : `${p.version}, archive share not readable`,
        p.behind ? t.ansi3 : t.muted)));
    }
    out.push(line("Machine", text([host, !m ? "not in Herdr" : m.name !== host && m.name,
      report?.asics ? `${report.asics} ASIC${report.asics > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")).font_family(mono())));
    if (this.errors[host]) out.push(line("", text(this.errors[host], t.ansi1)));

    // Release: what only this machine keeps stays there; say so before the second press.
    const asking = this.confirm === `release-${host}`;
    const changes = report ? blockers(checkouts(report)) : "";
    const left = report ? [changes && `uncommitted ${changes}`, onlyHere(report)].filter(Boolean).join(" · ") : "";
    out.push(h_flex().gap(10).items_center().pt(4)
      .child(div().flex_1().min_w(0).text_size(12).whitespace_normal().text_color(t.ansi1)
        .child(asking ? (left ? `Stays on the machine only: ${left}. Press again to release.` : "Press again to release.") : ""))
      .when(this.naming !== host, (el) => el.child(textButton(t, `rename-${host}`, entry.nick ? "Rename" : "Nickname", (cx) => { this.startRename(host); cx.notify(); })))
      .child(textButton(t, `release-${host}`, this.releasing === host ? "Releasing…" : asking ? "Release" : "Release…",
        (cx) => this.confirmed(`release-${host}`, cx, () => this.release(host, cx)), { icon: "release", warn: asking, enabled: this.releasing !== host })
        .tooltip("Stop tracking it here; the machine is left as it is")));

    return v_flex().pl(29).pr(12).pb(12).pt(2).gap(8).children(out);
  }
}

function spinner(t) {
  return svg(`${ICONS}/spinner.svg`).size(12).flex_none().text_color(t.muted).spin(900);
}

/** A 26px icon-only button: muted at rest, chalk on hover; `attention` puts a chalk dot on it. */
function iconButton(t, id, icon, tip, onClick, { enabled = true, attention = false, warn = false, on = false } = {}) {
  return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7).relative()
    .border(1).border_color(warn ? t.ansi1 : CLEAR)
    .bg(on ? t.surface : CLEAR)
    .text_color(!enabled ? t.dim : warn ? t.ansi1 : attention || on ? t.foreground : t.muted)
    .tooltip(tip).accessibility_label(tip)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.raised).text_color(warn ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .child(svg(`${ICONS}/${icon}.svg`).size(15))
    .when(attention && enabled, (el) => el.child(div().absolute().top(3).right(3).size(5).rounded(3).bg(t.foreground)));
}

function textButton(t, id, label, onClick, { icon = null, warn = false, enabled = true } = {}) {
  return h_flex().id(id).h(26).px(8).gap(5).flex_none().items_center().rounded(7).text_size(12)
    .border(1).border_color(warn ? t.ansi1 : CLEAR)
    .text_color(!enabled ? t.dim : warn ? t.ansi1 : t.muted)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.raised).text_color(warn ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .when(!!icon, (el) => el.child(svg(`${ICONS}/${icon}.svg`).size(13)))
    .child(label);
}

function primaryButton(t, id, label, onClick, enabled = true) {
  return h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(8).text_size(13).font_weight(500)
    .bg(enabled ? t.accent : t.raised).text_color(enabled ? t.accent_foreground : t.dim)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.86)).on_click((_e, cx) => onClick(cx)))
    .child(label);
}

function chip(t, id, label, onClick) {
  return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(7).border(1).border_color(t.border)
    .font_family(mono()).text_size(12).text_color(t.muted).cursor_pointer()
    .hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => onClick(cx))
    .child(label);
}

/** A black 2px track with one segment per choice; the chosen one is surface with a rule border. */
function segmented(t, id, choices, value, onPick) {
  return h_flex().p(2).gap(2).flex_none().rounded(8).bg(t.background).border(1).border_color(t.border)
    .children(choices.map((c) => h_flex().id(`${id}-${c}`).h(22).px(10).items_center().rounded(6).border(1)
      .font_family(mono()).text_size(12)
      .border_color(c === value ? t.border : CLEAR).bg(c === value ? t.surface : CLEAR)
      .text_color(c === value ? t.foreground : t.muted)
      .when(c !== value, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); onPick(c, cx); }))
      .child(c)));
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

/** The maximize button every side panel has (leo-tabs does the work). */
function maxButton(t) {
  const max = findNode(layout(), "chat-view")?.hidden === true;
  return iconButton(t, "panel-max", max ? "unzoom" : "zoom", max ? "Restore (m)" : "Maximize (m)", () => run("leo-tabs.max"));
}
