// Ticket work: where each ticket was worked on (machine, andromeda folder, branches), its Pi sessions
// and its runs, from the Machines probes (shared "machines.reports", probe.py) and what was seen before
// (shared "tickets.work"). Pure: tested in work.test.mjs.
// A folder's ticket: a manual binding, else its branches (`<id>-...`, rom first, then the other repos),
// else the ticket it was last on (a temp branch keeps it). Times are epoch seconds.
// Also the helpers the ticket view's Work section needs: binding by hand, the repos to look for PRs in,
// the tests list (with the PRs' buildbot runs, gitea.py), a command as one short line, reopening a session,
// and Start work's: the branch name, the folder to suggest, why a folder is refused, the script it runs.
//
// State ("tickets.work"):
//   bindings: { "<host>:<root>": id }                    folders bound by hand
//   last:     { "<host>:<root>": id }                    the ticket each folder was last on
//   seen:     { id: { "<host>:<root>": { host, root, first, last, branches: { repo: branch } } } }
//   journal:  [entry + { host, ticket }]                 journal entries (probe.py), deduped by (host, t, kind)
// shortcut: never pruned; prune closed tickets older than N months if shared.json grows too big.

export const EMPTY = { bindings: {}, last: {}, seen: {}, journal: [] };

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

/** A folder's ticket now: bound, else from its branches, else the last one. */
const current = (state, key, repos) => state.bindings[key] ?? branchTicket(repos) ?? state.last[key] ?? null;

/** The state with a fresh shared "machines.reports" merged in (a new object; `state` is left as it is). */
export function merge(state, reports) {
  const s = { ...EMPTY, ...JSON.parse(JSON.stringify(state || {})) };
  const known = new Set(s.journal.map((e) => `${e.host}|${e.t}|${e.kind}`));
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
      const k = `${host}|${e.t}|${e.kind}`;
      if (known.has(k)) continue;
      known.add(k);
      const fkey = keyOf(host, e.root);
      const ticket = s.bindings[fkey] ?? ticketOf(e.rom_branch) ?? ticketOf(e.branch) ?? s.last[fkey] ?? null;
      if (ticket) s.journal.push({ ...e, host, ticket });
    }
  }
  return s;
}

/**
 * Per ticket id: { id, folders, sessions, runs }, each newest first.
 * folders: { host, root, branches, first, last, live, report (the folder as last probed, when live) };
 * runs: journal runs (kind "run"), runs of mine going on in a live folder ("running") and each live
 * folder's latest sanity run since it is on the ticket ("sanity").
 */
export function model(state, reports) {
  const s = { ...EMPTY, ...(state || {}) };
  const out = {};
  const of = (id) => (out[id] ||= { id, folders: [], sessions: [], runs: [] });
  const probed = new Map(); // folder key -> { a, at }: the folders the reports have now
  for (const [host, entry] of Object.entries(reports || {})) {
    for (const a of entry?.report?.andromeda || []) probed.set(keyOf(host, a.path), { a, at: secs(entry.at) });
  }
  for (const [id, folders] of Object.entries(s.seen)) {
    for (const [key, f] of Object.entries(folders)) {
      const now = probed.get(key), live = !!now && current(s, key, now.a.repos) === id;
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
  for (const e of s.journal) (e.kind === "session" ? of(e.ticket).sessions : of(e.ticket).runs).push(e);
  for (const w of Object.values(out)) {
    w.folders.sort((x, y) => y.last - x.last);
    w.sessions.sort((x, y) => y.t - x.t);
    w.runs.sort((x, y) => y.t - x.t);
  }
  return out;
}

/** The andromeda folders the reports know: [{ key, host, root, name }]. */
export function known(reports) {
  return Object.entries(reports || {}).flatMap(([host, e]) =>
    (e?.report?.andromeda || []).map((a) => ({ key: keyOf(host, a.path), host, root: a.path, name: a.name })));
}

/** The state with folder `key` bound to ticket `id` by hand, or unbound (`id` null): the folder then goes
 *  back to its branches (its last ticket is forgotten when it came from this binding). Merge to see it. */
export function bind(state, key, id) {
  const s = { ...EMPTY, ...state, bindings: { ...state?.bindings }, last: { ...state?.last } };
  if (id) s.bindings[key] = id;
  else {
    if (s.last[key] === s.bindings[key]) delete s.last[key];
    delete s.bindings[key];
  }
  return s;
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
  return { dir, script: `cd ${quote(dir)} && source ${quote(`${e.root}/sourceme`)} && pi --session ${quote(e.session)}` };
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

/** The folder Start work suggests on `hosts` (in order) for model()'s entry `w`: the ticket's live folder,
 *  else a free one it was worked on, else any free one, else the first; { host, root } or null. */
export function suggest(w, reports, hosts) {
  const all = hosts.flatMap((host) => (reports?.[host]?.report?.andromeda || []).map((a) => ({ host, a })));
  const worked = (f) => (w?.folders || []).find((x) => x.host === f.host && x.root === f.a.path);
  const best = all.find((f) => worked(f)?.live) || all.find((f) => worked(f) && !refusal(f.a))
    || all.find((f) => !refusal(f.a)) || all[0];
  return best ? { host: best.host, root: best.a.path } : null;
}

/** Start work's bash script in folder `a`: when rom is already on the ticket's branch only Pi opens there;
 *  else pull, extract `env` (--force), check out `branch` (created unless it exists), then Pi. */
export function startScript(a, { id, subject, env, branch }) {
  const [cd, pi, b] = [`cd ${quote(a.path)} && source sourceme`, `pi --name ${quote(`#${id} ${subject}`)}`, quote(branch)];
  if (onTicket(a, id)) return `${cd} && cd rom && ${pi}`;
  return `${cd} && git pull && python3 swcmp.py extract ${quote(env)} --force && cd rom && `
    + `if git show-ref --verify --quiet refs/heads/${b}; then git checkout ${b}; else git checkout -b ${b}; fi && ${pi}`;
}
