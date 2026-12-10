// What the Machines panel shows of a probe report (probe.py). No Herdr calls: tested in model.test.mjs.

// Branches every component sits on when nothing is being worked on.
const BASE = /^(master|main|to\d+\/master|rel\/.+)$/;

/** "ch03wxuboard310" → "uboard310". */
export const short = (host) => host.replace(/^ch03wx/, "");

/** The WSL machines among `hc machine ls --json`'s (Windows' local machines, where Pi and dotfiles-fleet run). */
export const wslMachines = (machines) => (machines || []).filter((m) => !m.temporary && m.host && /^wsl(\.exe)?\b/i.test(m.target || ""));

/** The local machine's Herdr name: the WSL machine named `chosen` (shared "machines.local"), else the first; undefined:
 *  none. Tickets' laptopOf() (work.js) picks the same. */
export const localOf = (machines, chosen = null) => { const wsl = wslMachines(machines); return (wsl.find((m) => m.name === chosen) || wsl[0])?.name; };

/** The ASIC generations a setup can be built on; a machine's andromeda env is the same name in lower case. */
export const GENS = ["TO4", "TO5"];

// The hardware a work host is wired to, from its name: ch03wx<prefix><number>.
const HARDWARE = [["pevb", "PEVB"], ["uboard3", "UBOARD3"], ["sonic", "Sonic"]];

/** The hardware setup on `host`: from its name, else from a harness config the probe found
 *  (`asics` not null), else "" (a plain machine such as ch03wxpts01). */
export function hardware(host, asics = null) {
  const hit = HARDWARE.find(([prefix]) => new RegExp(`^ch03wx${prefix}\\d+$`).test(host));
  return hit ? hit[1] : asics !== null && asics !== undefined ? family(host) || "Setup" : "";
}

/** What was typed in Add, as an ssh target: "pevb105" → "ch03wxpevb105"; null when it can't be one. */
export function target(typed) {
  const s = typed.trim();
  if (!/^[\w][\w.@:-]*$/.test(s)) return null;
  // shortcut: a bare letters+digits name is taken as a work host; type the full name for anything else.
  return /^[a-z]+\d+$/i.test(s) && !/^ch03/i.test(s) ? `ch03wx${s.toLowerCase()}` : s;
}

/** The hostname an ssh target reaches, as Herdr reports it: "leo@CH03WXPEVB12.corp.ads:22" → "ch03wxpevb12". */
export const bare = (target) => target.replace(/^.*@/, "").replace(/[.:].*$/, "").toLowerCase();

/** The setup type from the hostname's last two digits: "ch03wxuboard310" → "UBOARD3"; "" when it does not fit. */
export function family(host) {
  const m = /^ch03wx(.+?)\d{2}$/.exec(host);
  return m ? m[1].toUpperCase() : "";
}

/** Source components grouped by branch, work branches first: [{ branch, names, base }]. */
export function groups(repos) {
  const by = new Map();
  for (const r of repos.filter((r) => r.src)) by.set(r.branch, [...(by.get(r.branch) || []), r.name]);
  return [...by].map(([branch, names]) => ({ branch, names, base: BASE.test(branch) }))
    .sort((a, b) => a.base - b.base || b.names.length - a.names.length);
}

/** Source components whose current branch has commits no remote has: ["rom ↑2", "apps not pushed"]. */
export function unpushed(repos) {
  return repos.filter((r) => r.src).flatMap((r) => {
    if (r.ahead) return [`${r.name} ↑${r.ahead}`];
    // A detached checkout shows its short hash instead of a branch.
    if (!r.upstream && !BASE.test(r.branch) && !/^[0-9a-f]{7,}$/.test(r.branch)) return [`${r.name} not pushed`];
    return [];
  });
}

/** Every andromeda checkout of a report; with several folders named "andromeda-2/rom". */
export function checkouts(report) {
  const folders = report.andromeda || [];
  return folders.flatMap((a) => folders.length > 1 ? a.repos.map((r) => ({ ...r, name: `${a.name}/${r.name}` })) : a.repos);
}

/** Checkouts with tracked changes, which `c extract --force` would wipe: "rom 3, top 1" or "". */
export function blockers(repos) {
  return repos.filter((r) => r.changed).map((r) => `${r.name} ${r.changed}`).join(", ");
}

/** Why andromeda folder `a` can't be updated or switched now, or "". */
export function refusal(a) {
  const changes = blockers(a.repos);
  // extract --force resets tracked changes; any extract under a running test breaks it.
  // Someone else's run uses their own checkout; only mine would break under an extract.
  return changes ? `Commit or stash first: ${changes}` : a.runs.some((r) => r.mine) ? "A test of yours is running" : "";
}

/** What only this machine keeps, besides tracked changes: "2 untracked · 5 stashes · 48 local-only commits" or "". */
export function onlyHere(report) {
  const repos = [...checkouts(report), ...(report.dotfiles ? [report.dotfiles] : [])];
  const sum = (key) => repos.reduce((n, r) => n + (r[key] || 0), 0);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return [
    sum("untracked") && plural(sum("untracked"), "untracked file", "untracked files"),
    sum("stashes") && plural(sum("stashes"), "stash", "stashes"),
    sum("local") && plural(sum("local"), "local-only commit", "local-only commits"),
  ].filter(Boolean).join(" · ");
}

/** "now", "5m", "3h", "2d" since an epoch in seconds. */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, now / 1000 - at);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** The latest sanity run in one line: "to4_app_ub3_reg · Audio path · 12 done, 1 failed". */
export function sanityLine(s, now = Date.now()) {
  const failed = s.failed.length ? `, ${s.failed.length} failed` : "";
  if (s.state === "running") return `${s.name} · ${s.step || "starting"} · ${s.done} done${failed}`;
  const end = s.state === "done" ? (s.failed.length ? `${s.failed.length} failed` : "all passed") : "stopped";
  return `${s.name} · ${ago(s.at, now)} ago · ${end}`;
}
