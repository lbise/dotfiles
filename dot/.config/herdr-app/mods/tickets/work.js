// Ticket work: where each ticket was worked on (machine, andromeda clone, branches), its Pi sessions
// and its runs, from the Machines probes (shared "machines.reports", probe.py) and what was seen before
// (shared "tickets.work"). Pure: tested in work.test.mjs.
// A folder's ticket (history): its branches (`<id>-...`, rom first, then the other repos), else its claim, else the
// ticket it was last on (a temp branch keeps it). Times are epoch seconds.
// Claims (spec's ## Claims) are the only thing that makes a clone busy: Start/Resume work claims the clone it uses until
// the ticket is Resolved or closed in the Redmine list (listed()) or settled; a claimed clone is never offered to another.
// Also the helpers the ticket view's Work section needs: the laptop (Herdr's WSL machine) and a machine's label, the
// repos to look for PRs in, the tests list (with the PRs' buildbot runs, gitea.py), a command as one short line,
// reopening a session, Start (and Resume) work's (spec's ## Words, ## Lifecycle): each machine's state and the clone it
// picks (a new `~/andromeda-<n>` when none is free or unclaimed), the machine to suggest, why a clone is refused, the case and
// branch, how Pi starts, the script it runs (cloning first for a new clone); and Settle's: why it waits, the `#id`
// spaces it closes. The UI says machine and clone; "folder" here is a clone (`<host>:<root>`).
// A settled ticket's folders are no longer live until Start/Resume work on it.
//
// State ("tickets.work"):
//   claims:   { "<host>:<root>": id }                    clones claimed by Start/Resume work (once `bindings`)
//   migrated: true                                      once listed() claimed the In Progress tickets' clones
//   last:     { "<host>:<root>": id }                    the ticket each folder was last on
//   seen:     { id: { "<host>:<root>": { host, root, first, last, branches: { repo: branch } } } }
//   journal:  [entry + { host, ticket }]                 journal entries and Pi sessions (probe.py), deduped by (host,
//                                                       session id), else (host, t, kind)
//   settled:  { id: t }                                  tickets settled (Settle), until worked on again
// shortcut: never pruned; prune closed tickets older than N months if shared.json grows too big.
// shortcut: a ticket branch checked out again by hand after Settle does not unsettle it; Start/Resume work does.

export const EMPTY = { claims: {}, last: {}, seen: {}, journal: [], settled: {} };

/** The ticket a branch names ("1234-dmtx-x" → "1234"), or null. */
export const ticketOf = (branch) => /^(\d+)-/.exec(branch || "")?.[1] || null;

/** The ticket a folder's branches name: rom first, then the other repos in order; null: none. */
export function branchTicket(repos = []) {
  const rom = repos.filter((r) => r.name === "rom");
  for (const r of [...rom, ...repos.filter((r) => r.name !== "rom")]) {
    const id = ticketOf(r.branch);
    if (id) return id;
  }
  return null;
}

export const keyOf = (host, root) => `${host}:${root}`;
export const inside = (path, root) => !!path && (path === root || path.startsWith(`${root}/`));
const secs = (ms) => Math.floor(ms / 1000);

/** A folder's ticket now: from its branches, else its claim, else the last one. */
const current = (state, key, repos) => branchTicket(repos) ?? state.claims[key] ?? state.last[key] ?? null;

/** The state with a fresh shared "machines.reports" merged in (a new object; `state` is left as it is). */
export function merge(state, reports) {
  const s = JSON.parse(JSON.stringify({ ...EMPTY, ...(state || {}) })); // EMPTY's own lists stay empty
  if (s.bindings) { // before claims, Start work's links
    s.claims = { ...s.bindings, ...s.claims };
    delete s.bindings;
  }
  const known = new Set(s.journal.map((e) => entryKey(e.host, e)));
  for (const [host, entry] of Object.entries(reports || {})) {
    // An error entry carries the last good report, merged when it came in.
    if (!entry?.report || entry.error) continue;
    const at = secs(entry.at);
    for (const a of entry.report.andromeda || []) {
      const key = keyOf(host, a.path), id = current(s, key, a.repos);
      if (!id) continue;
      s.last[key] = id;
      const f = ((s.seen[id] ||= {})[key] ||= { host, root: a.path, first: at, last: at, branches: {} });
      f.first = Math.min(f.first, at);
      f.last = Math.max(f.last, at);
      for (const r of a.repos || []) if (ticketOf(r.branch) === id) f.branches[r.name] = r.branch;
    }
    for (const e of entry.report.journal || []) {
      const k = entryKey(host, e);
      if (known.has(k)) {
        // A session's file shows up with its first message (probe.py "saved"); `s` is a copy.
        const old = e.kind === "session" && s.journal.find((x) => entryKey(x.host, x) === k);
        if (old) old.saved = old.saved || e.saved;
        continue;
      }
      known.add(k);
      const fkey = keyOf(host, e.root);
      const ticket = ticketOf(e.rom_branch) ?? ticketOf(e.branch) ?? s.claims[fkey] ?? s.last[fkey] ?? null;
      if (ticket) s.journal.push({ ...e, host, ticket });
    }
    // Sessions read from Pi's files (probe.py), found with or without the journal's Pi extension: the ticket their
    // clone was on when they started. One no ticket covers yet is tried again with the next report.
    for (const e of entry.report.sessions || []) {
      const k = entryKey(host, e), ticket = !known.has(k) && ticketAt(s, keyOf(host, e.root), e.t);
      if (!ticket) continue;
      known.add(k);
      s.journal.push({ ...e, host, ticket });
    }
  }
  return s;
}

/** A journal entry's identity: a session's id (its file and the journal's Pi extension name the same one, a resume
 *  too), else its time and kind. */
const entryKey = (host, e) => (e.kind === "session" && e.session ? `${host}|session|${e.session}` : `${host}|${e.t}|${e.kind}`);

// Start work checks the branch out and starts Pi before the next probe sees the branch.
const SLACK = 10 * 60;

/** The ticket folder `key` was on at `t` (epoch s), from what was seen of it: of the tickets seen there around then,
 *  the one that came last; null when none was. */
export function ticketAt(s, key, t) {
  let best = null, from = -Infinity;
  for (const [id, folders] of Object.entries(s.seen)) {
    const f = folders[key];
    if (f && f.first - SLACK <= t && t <= f.last + SLACK && f.first > from) [best, from] = [id, f.first];
  }
  return best;
}

/**
 * Per ticket id: { id, folders, sessions, runs, settled (time or null) }, each newest first.
 * folders: { host, root, branches, first, last, live (never once settled), report (the folder as last probed, when live) };
 * runs: journal runs (kind "run"), runs of mine going on in a live folder ("running") and each live
 * folder's latest sanity run since it is on the ticket ("sanity").
 */
export function model(state, reports) {
  const s = { ...EMPTY, ...(state || {}) };
  const out = {};
  const of = (id) => (out[id] ||= { id, folders: [], sessions: [], runs: [], settled: s.settled[id] ?? null });
  const probed = new Map(); // folder key -> { a, at }: the folders the reports have now
  for (const [host, entry] of Object.entries(reports || {})) {
    for (const a of entry?.report?.andromeda || []) probed.set(keyOf(host, a.path), { a, at: secs(entry.at) });
  }
  for (const [id, folders] of Object.entries(s.seen)) {
    for (const [key, f] of Object.entries(folders)) {
      const now = probed.get(key), live = !!now && current(s, key, now.a.repos) === id && !s.settled[id];
      of(id).folders.push({ ...f, live, ...(live && { report: now.a }) });
      if (!live) continue;
      const sanity = now.a.sanity;
      for (const r of now.a.runs || []) {
        if (!r.mine || (r.tool === "sanity" && sanity?.state === "running")) continue;
        of(id).runs.push({ kind: "running", host: f.host, root: f.root, t: now.at, cmd: `${r.tool}.py ${r.args}`.trim() });
      }
      if (sanity && sanity.at >= f.first) of(id).runs.push({ ...sanity, kind: "sanity", host: f.host, root: f.root, t: sanity.at });
    }
  }
  for (const e of s.journal) {
    if (e.kind === "session" && e.saved === false) continue; // never used: nothing to reopen
    if (e.kind === "run" && !isRun(e.cmd)) continue; // let in by an older rule
    (e.kind === "session" ? of(e.ticket).sessions : of(e.ticket).runs).push(e);
  }
  for (const w of Object.values(out)) {
    w.folders.sort((x, y) => y.last - x.last);
    w.sessions.sort((x, y) => y.t - x.t);
    w.runs.sort((x, y) => y.t - x.t);
  }
  return out;
}

/** The state once the Redmine list (providers' tickets) is in: claims of tickets Resolved or closed there end. The
 *  first time with reports (the migration to claims), clones whose branches name a ticket In Progress there (and not
 *  settled) are claimed. */
export function listed(state, list, reports) {
  const s = merge(state, {}), byId = new Map((list || []).map((x) => [String(x.ref), x]));
  for (const [key, id] of Object.entries(s.claims)) {
    const x = byId.get(id);
    if (x && (x.closed || x.status === "Resolved")) delete s.claims[key];
  }
  if (s.migrated || !Object.keys(reports || {}).length) return s;
  s.migrated = true;
  for (const [host, entry] of Object.entries(reports)) {
    for (const a of entry?.report?.andromeda || []) {
      const id = branchTicket(a.repos), x = byId.get(id);
      if (x?.status === "In Progress" && !x.closed && !s.settled[id]) s.claims[keyOf(host, a.path)] ??= id;
    }
  }
  return s;
}

/** The laptop: among `hc machine ls --json`'s WSL machines, the one named `chosen` (Machines' settings, shared
 *  "machines.local"), else the first (as the Machines mod finds it), as a "machines.hosts" entry { host, name, nick,
 *  gen, laptop: true }; null when there is none. */
export function laptopOf(machines, chosen = null) {
  const wsl = (machines || []).filter((m) => !m.temporary && m.host && /^wsl(\.exe)?\b/i.test(m.target || ""));
  const m = wsl.find((m) => m.name === chosen) || wsl[0];
  return m ? { host: m.host.toLowerCase(), name: m.name, nick: null, gen: null, laptop: true } : null;
}

/** Machine `host` for people (`hosts`: by host): "laptop", else "nick · uboard301"; then the clone at `root` when the
 *  machine has more than one (as last probed): "uboard301 · andromeda-2". */
export function where(hosts, reports, host, root) {
  const h = hosts.get(host), label = h?.laptop ? "laptop" : [h?.nick, host.replace(/^ch03wx/, "")].filter(Boolean).join(" · ");
  return root && reports?.[host]?.report?.andromeda?.length > 1 ? `${label} · ${root.split("/").pop()}` : label;
}

// shortcut: Gitea name = `andromeda/<checkout name>` (gitea.py skips one Gitea doesn't have); map the ones that
// differ if a ticket branch lands in one.
/** The Gitea repos to look for a ticket's PRs in (model()'s entry): rom, and every repo with a ticket branch. */
export function prRepos(w) {
  const names = new Set(["rom"]);
  for (const f of w?.folders || []) for (const name of Object.keys(f.branches || {})) names.add(name);
  return [...names].map((n) => `andromeda/${n}`);
}

/** A ticket's tests, newest first: its runs (model()) and its PRs' buildbot runs (gitea.py, kind "build"). */
export function tests(runs, prs) {
  const builds = (prs || []).flatMap((pr) => (pr.runs || []).map((r) =>
    ({ ...r, kind: "build", repo: pr.repo, number: pr.number, t: secs(new Date(r.at.replace(" ", "T")).getTime()) || 0 })));
  return [...(runs || []), ...builds].sort((x, y) => y.t - x.t);
}

/** The ticket view's status line, from model()'s entry `w` and its PRs (gitea.py): the clones it is live in (Start
 *  work's first), the PR that matters (an open one, else the first) and how many others. */
export function glance(w, prs) {
  const pr = (prs || []).find((p) => p.state === "open") || prs?.[0] || null;
  return { live: (w?.folders || []).filter((f) => f.live), pr, more: Math.max(0, (prs?.length || 0) - 1) };
}

/** True for a build.py run (journal or going on), not a regression suite (sanity, buildbot): the Work section folds
 *  them under their own heading. */
export const isBuildRun = (r) => (r.kind === "run" || r.kind === "running") && shortCmd(r.cmd, Infinity).startsWith("build.py");

/** tests() with each test's repeats folded into its latest (newest first): { ...latest, count, fails }. A journal run
 *  repeats with the same command in the same clone, a buildbot run with the same builder on the same PR; the others
 *  (sanity, runs going on) stay as they are. */
export function grouped(list) {
  const out = [], by = new Map();
  for (const r of list || []) {
    const key = r.kind === "build" ? `b|${r.repo}#${r.number}|${r.builder}` : r.kind === "run" ? `r|${r.host}|${r.root}|${shortCmd(r.cmd, Infinity)}` : null;
    const failed = r.kind === "build" ? r.ok === false : r.kind === "run" && r.code != null && r.code !== 0;
    const g = key && by.get(key);
    if (g) {
      g.count++;
      g.fails += failed ? 1 : 0;
      continue;
    }
    const row = { ...r, count: 1, fails: failed ? 1 : 0 };
    if (key) by.set(key, row);
    out.push(row);
  }
  return out;
}

// shortcut: the journal writers' rule (.pi/agent/extensions/journal isAndromedaRun), copied to leave out entries an
// older rule let in (a grep of build.py, a heredoc line); drop it once those entries are gone.
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g;
/** True when `cmd` runs build.py or sanity.py (a heredoc's body is text, not commands). */
export function isRun(cmd) {
  const c = String(cmd || "").replace(HEREDOC, "");
  return /(^|[;&|(\n]\s*)(\S*\/)?(build|sanity)\.py(\s|[;&|)]|$)/.test(c)
    || /(^|\s|\/)python[0-9.]*\s+(-\S*\s+)*(\S*\/)?(build|sanity)\.py(\s|[;&|)]|$)/.test(c);
}

/** The sanity runs that ended between two probe reports of a machine: a clone's latest run, running in `before`, done
 *  or stopped in `after`: [{ path, sanity }] (`after`'s). One already replaced by a newer run is left out: its end
 *  was not seen. */
export function sanityEnded(before, after) {
  const was = new Map((before?.andromeda || []).map((a) => [a.path, a.sanity]));
  return (after?.andromeda || []).flatMap((a) => {
    const old = was.get(a.path);
    return old?.state === "running" && a.sanity?.at === old.at && a.sanity.state !== "running" ? [{ path: a.path, sanity: a.sanity }] : [];
  });
}

/** A command on one line, from its build.py or sanity.py on (python and paths before it go), cut at `max`. */
export function shortCmd(cmd, max = 60) {
  const text = String(cmd || "");
  const at = [...text.matchAll(/(?:^|[\s;&|(/])((?:build|sanity)\.py)\b/g)].pop();
  const s = (at ? text.slice(at.index + at[0].length - at[1].length) : text).replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** A session entry's reopening: in its cwd when that is in its folder, else `<root>/rom`. */
export function resume(e) {
  const dir = inside(e.cwd, e.root) ? e.cwd : `${e.root}/rom`;
  return { dir, script: `cd ${quote(dir)} && source ${quote(`${e.root}/sourceme`)} && exec pi --session ${quote(e.file || e.session)}` };
}

// Start work ---------------------------------------------------------------

/** A ticket's branch: "<id>-dmtx-<slug>", the subject (less its leading "[DmTx]"-like tags) lowercased to a-z,
 *  0-9 and single dashes, at most 50 chars. */
export function branchName(id, subject) {
  const slug = String(subject || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 50).replace(/^-+|-+$/g, "");
  return slug ? `${id}-dmtx-${slug}` : `${id}-dmtx`;
}

/** True when andromeda folder `a` (a report's entry) has ticket `id`'s branch in rom. */
export const onTicket = (a, id) => ticketOf(a?.repos?.find((r) => r.name === "rom")?.branch) === String(id);

/** Why `c e --force` can't run in folder `a` now, or "": the Machines mod's refusal() (model.js), copied
 *  (mods cannot import each other). */
export function refusal(a) {
  const changes = (a.repos || []).filter((r) => r.changed).map((r) => `${r.name} ${r.changed}`).join(", ");
  // extract --force resets tracked changes; any extract under a running test breaks it.
  return changes ? `Commit or stash first: ${changes}` : (a.runs || []).some((r) => r.mine) ? "A test of yours is running" : "";
}

/** Why an unclaimed clone `a` is refused, short ("cf6: 1 uncommitted", "sanity running"), or "". */
const reason = (a) => {
  const run = (a.runs || []).find((r) => r.mine);
  return run ? `${run.tool} running` : (a.repos || []).filter((r) => r.changed).map((r) => `${r.name}: ${r.changed} uncommitted`).join(", ");
};

/**
 * Start work for ticket `id` (model()'s entry `w`; `claims`: the state's) on machine `host`: the clone it uses and the
 * machine's state. The ticket's clone (claimed by it, else unclaimed with rom still on its branch; even refused: the
 * form says why), else an unclaimed safe one (it was worked on first): { root, mine, state: "on this ticket" | "free",
 * a colleague's run added }. None: a new clone, `~/andromeda` else the lowest free `~/andromeda-<n>`: { root: null,
 * clone, path, state: "on #id" (claimed) or "free · <why refused>" per clone }. Not probed or not answering: { root:
 * null, state }.
 */
// shortcut: a new clone shows once cloned and probed; a second one asked for before that gets the same name (its
// git clone then fails). Count clones being made if that bites.
export function pick(id, w, reports, host, claims = {}) {
  const e = reports?.[host];
  if (!e?.report || e.error) return { root: null, state: e ? "not answering" : "not probed yet" };
  const clones = e.report.andromeda || [], owner = (a) => claims[keyOf(host, a.path)];
  const worked = (a) => (w?.folders || []).some((f) => f.host === host && f.root === a.path);
  const free = (a) => !owner(a) && !reason(a);
  const mine = clones.find((a) => owner(a) === String(id)) || clones.find((a) => !owner(a) && onTicket(a, id));
  const best = mine || clones.find((a) => worked(a) && free(a)) || clones.find(free);
  if (best) {
    const other = (best.runs || []).find((r) => !r.mine); // information only
    return { root: best.path, mine: !!mine, state: `${mine ? "on this ticket" : "free"}${other ? ` · ${other.user}'s ${other.tool} running` : ""}` };
  }
  const names = new Set(clones.map((a) => a.path.split("/").pop()));
  let n = 1;
  while (names.has(n > 1 ? `andromeda-${n}` : "andromeda")) n++;
  const clone = n > 1 ? `andromeda-${n}` : "andromeda";
  const why = clones.map((a) => (owner(a) ? `on #${owner(a)}` : `free · ${reason(a)}`));
  return { root: null, clone, path: `${e.report.home}/${clone}`, state: [...new Set(why)].join(", ") || "no clone" };
}

/** The clones ("<host>:<root>") ticket `id` claims on machines other than `host`: Start work there moves the ticket,
 *  freeing them (unless the form's "Free" is off). */
export const claimedElsewhere = (claims, id, host) =>
  Object.keys(claims || {}).filter((k) => claims[k] === String(id) && !k.startsWith(`${host}:`));

/** The machine Start work suggests among `hosts` (in order; the laptop first): the ticket's clone, else a free one
 *  it was worked on, else any free one, else a new clone on the first answering, else the first; { host, ...pick() }
 *  or null. */
export function suggest(id, w, reports, hosts, claims = {}) {
  const picks = hosts.map((host) => ({ host, ...pick(id, w, reports, host, claims) }));
  const worked = (p) => p.root && (w?.folders || []).some((f) => f.host === p.host && f.root === p.root);
  return picks.find((p) => p.mine) || picks.find(worked) || picks.find((p) => p.root) || picks.find((p) => p.clone) || picks[0] || null;
}

/**
 * Start/Resume work's case in folder `a` (## Lifecycle), from model()'s entry `w` and the ticket's PRs (gitea.py):
 * 1: rom still on the ticket's branch, only Pi opens there; 2: the folder moved on, the ticket's last rom branch is
 * checked out again; 3: every PR merged, a new `<id>-dmtx-<slug>-N` (next free N from 2); 0: no branch yet, a new one.
 * { case, branch }.
 */
export function plan(id, subject, w, prs, a) {
  const base = branchName(id, subject);
  if (prs?.length && prs.every((p) => p.state === "merged")) {
    const taken = new Set([...(w?.folders || []).flatMap((f) => Object.values(f.branches || {})), ...prs.map((p) => p.head)]);
    let n = 2;
    while (taken.has(`${base}-${n}`)) n++;
    return { case: 3, branch: `${base}-${n}` };
  }
  if (onTicket(a, id)) return { case: 1, branch: a.repos.find((r) => r.name === "rom").branch };
  const last = (w?.folders || []).map((f) => f.branches?.rom).find(Boolean) || prs?.find((p) => p.repo === "andromeda/rom")?.head;
  return last ? { case: 2, branch: last } : { case: 0, branch: base };
}

/** How Pi may start in folder `root` of `host` with the ticket's last session entry `e`, the default first: "resume" it
 *  (case 1, same folder), "fork" it (same machine: the default otherwise), or "fresh" (always; the only one when
 *  the session is on another machine or there is none). */
export function piModes(c, e, host, root) {
  const modes = [...(e?.host === host ? [...(e.root === root ? ["resume"] : []), "fork"] : []), "fresh"];
  return c === 1 ? modes : [...modes.filter((m) => m !== "resume"), ...modes.filter((m) => m === "resume")];
}

/** Pi's start, from the folder: resume session entry `e` in its cwd, fork it into rom (its file, else its id),
 *  or a fresh session named "#id subject". `exec`: Pi must be the terminal's foreground process (pi-chat matches
 *  its pid), which bash only does by itself for a plain `&&` list (not after the update's `;`). */
export function piStart(mode, e, id, subject) {
  if (mode === "resume") return `cd ${quote(resume(e).dir)} && exec pi --session ${quote(e.session)}`;
  return `cd rom && exec pi ${mode === "fork" ? `--fork ${quote(e.file || e.session)} ` : ""}--name ${quote(`#${id} ${subject}`)}`;
}

// shortcut: the work andromeda remote, as dotfiles-fleet's; pass it in if another one appears.
const ANDROMEDA = "git@ch03git.phonak.com:andromeda/top.git";

/** Start/Resume work's bash script in folder `a` for plan()'s case `c`: in case 1 only Pi; else pull, extract `env`
 *  (--force), check out `branch` in rom (case 2: the local one, else origin's; else created unless it exists),
 *  then Pi (piStart(), `pi` mode with session entry `session`). `clone`: a new clone at `a.path`, cloned and logged
 *  in first (dotfiles-fleet's recipe; its extract is the usual one). `update`: the machine's update script (Machines'
 *  shared "machines.update"), run first in its own bash -e (it stops at the first failing command); when it fails,
 *  the terminal waits for Enter (Pi's full screen would hide the error), then work starts anyway. */
export function startScript(a, { id, subject, env, branch, case: c, pi = "fresh", session = null, clone = false, update = "" }) {
  const [b, rom] = [quote(branch), "git -C rom"];
  const checkout = `if ${rom} show-ref --verify --quiet refs/heads/${b}; then ${rom} checkout ${b}; `
    + (c === 2 ? `else ${rom} fetch -q origin ${b} && ${rom} checkout ${b}; fi` : `else ${rom} checkout -b ${b}; fi`);
  const setup = c === 1 ? "" : `git pull && python3 swcmp.py extract ${quote(env)} --force && ${checkout} && `;
  const [get, login] = clone ? [`git clone ${ANDROMEDA} ${quote(a.path)} && `, "python3 swcmp.py login && "] : ["", ""];
  // Its own bash: -e is ignored in a subshell on the left of ||.
  const pre = update.trim() ? `bash -ec ${quote(update.trim())} || read -rp 'Update failed. Enter: start work anyway ' _; ` : "";
  return `${pre}${get}cd ${quote(a.path)} && source sourceme && ${login}${setup}${piStart(pi, session, id, subject)}`;
}

// Settle -------------------------------------------------------------------

/** Why Settle should wait for ticket `id` (model()'s entry `w`): uncommitted or unpushed commits in a checkout on an
 *  `<id>-` branch of one of its folders, or a run of mine in its live one, as last probed (`reports`), each folder
 *  named by `place(host, root)` (where()); "" when none. */
export function unsaved(w, reports, id, place = (_host, root) => root.split("/").pop()) {
  return (w?.folders || []).flatMap((f) => {
    const a = reports?.[f.host]?.report?.andromeda?.find((x) => x.path === f.root);
    const work = (a?.repos || []).filter((r) => ticketOf(r.branch) === String(id)).flatMap((r) => {
      const what = [r.changed && `${r.changed} uncommitted`, r.ahead && `${r.ahead} unpushed`, !r.upstream && "never pushed"].filter(Boolean);
      return what.length ? [`${r.name} (${what.join(", ")})`] : [];
    });
    // Closing the space ends its terminals, and a sanity run in one with them.
    const runs = f.live ? (a?.runs || []).filter((r) => r.mine).map((r) => `${r.tool}.py running`) : [];
    return work.length || runs.length ? [`${place(f.host, f.root)}: ${[...work, ...runs].join(", ")}`] : [];
  }).join("; ");
}

/** Ticket `id`'s spaces: named "#id" or "#id subject" (Start work names them, cards.js renames the one in its folder). */
export const ticketSpaces = (spaces, id) => (spaces || []).filter((s) => s.name === `#${id}` || s.name.startsWith(`#${id} `));

/** The state with ticket `id` settled at `at` (epoch s): its claims ended, its folders no longer live;
 *  `at` null: worked on again (Start/Resume work). */
export function settle(state, id, at) {
  const s = merge(state, {});
  if (at == null) delete s.settled[id];
  else {
    for (const [key, t] of Object.entries(s.claims)) if (t === String(id)) delete s.claims[key];
    s.settled[id] = at;
  }
  return s;
}
