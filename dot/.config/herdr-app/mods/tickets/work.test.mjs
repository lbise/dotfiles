// node --test mods/tickets/work.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { EMPTY, branchName, branchTicket, claimedElsewhere, glance, grouped, isBuildRun, isRun, laptopOf, sanityEnded, ticketAt, listed, merge, model, onTicket, pick, piModes, piStart, plan, prRepos, refusal, resume, settle, shortCmd, startScript, suggest, tests, ticketOf, ticketSpaces, unsaved, where } from "./work.js";

const repos = (rom, apps = "to4/master") => [{ name: "top", branch: "master" }, { name: "apps", branch: apps }, { name: "rom", branch: rom }];
const folder = (path, rom, extra = {}) => ({ name: path.split("/").pop(), path, repos: repos(rom, extra.apps), runs: extra.runs || [], sanity: extra.sanity || null });
const report = (at, andromeda, journal = []) => ({ at: at * 1000, report: { home: "/h", andromeda, journal } });

test("ticket from a branch: rom first, then the other repos", () => {
  assert.equal(ticketOf("1234-dmtx-fix"), "1234");
  assert.equal(ticketOf("to4/master"), null);
  assert.equal(ticketOf(null), null);
  assert.equal(branchTicket(repos("to4/master", "77-apps")), "77");
  assert.equal(branchTicket(repos("12-rom", "77-apps")), "12");
  assert.equal(branchTicket(repos("to4/master")), null);
});

test("folders: first and last seen, branches, a temp branch keeps the ticket, a claim only without a ticket branch", () => {
  let s = merge(EMPTY, { h1: report(100, [folder("/a", "12-x"), folder("/b", "to4/master")]) });
  assert.deepEqual(s.seen, { 12: { "h1:/a": { host: "h1", root: "/a", first: 100, last: 100, branches: { rom: "12-x" } } } });
  assert.deepEqual(s.last, { "h1:/a": "12" });
  // A temp branch: still 12, live.
  s = merge(s, { h1: report(200, [folder("/a", "tmp")]) });
  assert.equal(s.seen[12]["h1:/a"].last, 200);
  assert.equal(model(s, { h1: report(200, [folder("/a", "tmp")]) })[12].folders[0].live, true);
  // Claimed: the branch still wins (history); the claim names a folder whose branches name no ticket.
  s = merge({ ...s, claims: { "h1:/a": "99", "h1:/b": "99" } }, { h1: report(300, [folder("/a", "12-x"), folder("/b", "to4/master")]) });
  assert.deepEqual(Object.keys(s.seen["99"]), ["h1:/b"]);
  // The old bindings become claims.
  assert.deepEqual(merge({ bindings: { "h1:/c": "5" }, claims: { "h1:/b": "99" } }, {}).claims, { "h1:/b": "99", "h1:/c": "5" });
  // The state passed in is left as it was.
  assert.equal(EMPTY.seen[12], undefined);
});

test("an error entry is not merged; history outlives the machine", () => {
  let s = merge(EMPTY, { h1: report(100, [folder("/a", "12-x")]) });
  s = merge(s, { h1: { at: 500000, error: "unreachable", report: report(100, [folder("/a", "13-y")]).report } });
  assert.equal(s.seen[13], undefined);
  const m = model(s, {});
  assert.equal(m[12].folders.length, 1);
  assert.equal(m[12].folders[0].live, false);
});

test("journal: deduped by (host, t, kind), ticket from its branches else the folder's", () => {
  const journal = [
    { t: 150, kind: "run", root: "/a", rom_branch: "12-x", cmd: "python3 build.py", code: 0 },
    { t: 150, kind: "session", root: "/a", rom_branch: "tmp", session: "s1" },
    { t: 160, kind: "run", root: "/z", rom_branch: "to4/master", cmd: "sanity x" }, // no ticket: dropped
  ];
  let s = merge(EMPTY, { h1: report(200, [folder("/a", "12-x")], journal) });
  s = merge(s, { h1: report(300, [folder("/a", "12-x")], journal) });
  assert.deepEqual(s.journal.map((e) => [e.kind, e.ticket, e.host]), [["run", "12", "h1"], ["session", "12", "h1"]]);
  const m = model(s, {});
  assert.deepEqual(m[12].sessions.map((e) => e.session), ["s1"]);
  assert.deepEqual(m[12].runs.map((e) => e.cmd), ["python3 build.py"]);
});

test("runs: running ones and the latest sanity of a live folder, newest first", () => {
  const live = folder("/a", "12-x", {
    runs: [{ tool: "build", args: "-p x", mine: true }, { tool: "build", args: "-p y", mine: false }, { tool: "sanity", args: "to4", mine: true }],
    sanity: { name: "to4_reg", at: 250, state: "running", failed: [] },
  });
  const journal = [{ t: 220, kind: "run", root: "/a", rom_branch: "12-x", cmd: "python3 build.py", code: 1 }];
  const reports = { h1: report(300, [live], journal) };
  const s = merge(merge(EMPTY, { h1: report(200, [folder("/a", "12-x")]) }), reports);
  const runs = model(s, reports)[12].runs;
  assert.deepEqual(runs.map((r) => [r.kind, r.t]), [["running", 300], ["sanity", 250], ["run", 220]]);
  assert.equal(runs[0].cmd, "build.py -p x");
  // A sanity from before the folder was on the ticket does not count.
  const old = { h1: report(300, [{ ...live, runs: [], sanity: { name: "n", at: 50, state: "done", failed: [] } }]) };
  assert.deepEqual(model(merge(EMPTY, old), old)[12].runs, []);
});

test("claims: released once Resolved or closed in the list; the migration claims In Progress tickets' clones once", () => {
  const list = [{ ref: 7, status: "In Progress" }, { ref: 8, status: "Resolved" }, { ref: 9, status: "Closed", closed: true }, { ref: 10, status: "In Progress" }];
  const reports = { h1: report(100, [folder("/a", "7-x"), folder("/b", "11-y"), folder("/c", "tmp", { apps: "10-z" }), folder("/d", "8-r")]),
    h2: { at: 1, error: "timeout", report: report(1, [folder("/e", "7-old")]).report } };
  const claims = { "h1:/x": "8", "h1:/y": "9", "h1:/z": "12", "h1:/d": "7" };
  let s = listed({ ...EMPTY, claims }, list, {});
  // No reports yet: only the release; 12 is not in the list, its claim stays.
  assert.deepEqual([s.claims, s.migrated], [{ "h1:/z": "12", "h1:/d": "7" }, undefined]);
  s = listed({ ...EMPTY, claims, settled: { 10: 5 } }, list, reports);
  // 7 (rom) on h1 and on the unanswering h2, not 11 (not listed), 8 (Resolved), 10 (settled); a claim is kept.
  assert.deepEqual(s.claims, { "h1:/z": "12", "h1:/d": "7", "h1:/a": "7", "h2:/e": "7" });
  assert.equal(s.migrated, true);
  // Once: a new In Progress branch is not claimed by it later.
  const again = listed(s, list, { h1: report(200, [folder("/f", "10-n")]) });
  assert.deepEqual(again, s);
  assert.equal(listed(s, [{ ref: 7, status: "Resolved" }], reports).claims["h1:/a"], undefined);
});

test("PR repos: rom and every repo with a ticket branch", () => {
  assert.deepEqual(prRepos(undefined), ["andromeda/rom"]);
  assert.deepEqual(prRepos({ folders: [{ branches: { apps: "7-a" } }, { branches: { rom: "7-r", apps: "7-b" } }] }), ["andromeda/rom", "andromeda/apps"]);
});

test("tests: runs and buildbot runs merged, newest first", () => {
  const at = (s) => Math.floor(new Date(s).getTime() / 1000);
  const list = tests([{ kind: "run", t: at("2026-11-25T19:00") }, { kind: "sanity", t: at("2026-11-25T18:00") }],
    [{ repo: "andromeda/rom", number: 5968, runs: [{ at: "2026-11-25 18:30", builder: "b", ok: true, build: 145 }] }]);
  assert.deepEqual(list.map((r) => r.kind), ["run", "build", "sanity"]);
  assert.deepEqual([list[1].number, list[1].t], [5968, at("2026-11-25T18:30")]);
});

test("a command, short", () => {
  assert.equal(shortCmd("python3 /home/u/andromeda/build.py -p  x"), "build.py -p x");
  assert.equal(shortCmd("python3 /r/devcontainer-exec.py python3 /r/sanity.py to4 reg"), "sanity.py to4 reg");
  assert.equal(shortCmd("./build.py"), "build.py");
  assert.equal(shortCmd("make all"), "make all");
  assert.equal(shortCmd(`build.py ${"x".repeat(80)}`, 20).length, 20);
});

test("a session reopens in its cwd when in the folder, else in rom", () => {
  assert.deepEqual(resume({ root: "/h/andromeda", cwd: "/h/andromeda/apps", session: "s1" }),
    { dir: "/h/andromeda/apps", script: "cd '/h/andromeda/apps' && source '/h/andromeda/sourceme' && exec pi --session 's1'" });
  assert.equal(resume({ root: "/h/andromeda", cwd: "/h/andromeda-2", session: "s1" }).dir, "/h/andromeda/rom");
  // By its file when known: an id is looked up from the current folder only.
  assert.ok(resume({ root: "/h/a", cwd: "/h/a", session: "s1", file: "/s/f.jsonl" }).script.endsWith("pi --session '/s/f.jsonl'"));
});

test("a session Pi never saved (no message) isn't listed, until its file shows up", () => {
  const e = { t: 5, kind: "session", root: "/h/a", cwd: "/h/a", branch: "12-x", session: "s1", file: "/s/f", saved: false };
  const reports = (saved) => ({ h1: { at: 1, report: { andromeda: [], journal: [{ ...e, saved }] } } });
  let s = merge(null, reports(false));
  assert.equal(model(s, {})["12"]?.sessions.length ?? 0, 0);
  s = merge(s, reports(true));
  assert.equal(model(s, {})["12"].sessions.length, 1);
});

test("start work: branch name from the subject", () => {
  assert.equal(branchName("31336", "  Fix: BLE réglage (TO4) -- crash!! "), "31336-dmtx-fix-ble-reglage-to4-crash");
  assert.equal(branchName("7", "€€"), "7-dmtx");
  assert.equal(branchName("7", "[DmTx] [Sched] Add PA/LNA view"), "7-dmtx-add-pa-lna-view");
  const long = branchName("7", "word ".repeat(30));
  assert.ok(long.length <= "7-dmtx-".length + 50 && !long.endsWith("-"), long);
});

test("start work: refusal, each machine's state and clone, the suggested machine", () => {
  const free = folder("/h/andromeda", "to4/master");
  const changed = { ...folder("/h/andromeda-2", "to4/master"), repos: [{ name: "rom", branch: "x", changed: 3 }] };
  const running = folder("/h/andromeda", "to4/master", { runs: [{ tool: "sanity", mine: true }] });
  const others = folder("/h/andromeda-4", "to4/master", { runs: [{ tool: "build", mine: false }] });
  assert.equal(refusal(changed), "Commit or stash first: rom 3");
  assert.equal(refusal(running), "A test of yours is running");
  assert.equal(refusal(others), "");
  const reports = { h1: report(100, [running, changed]), h2: report(100, [free, others]), h3: { at: 1, error: "timeout", report: report(1, [free]).report } };
  const hosts = ["h1", "h2", "h3", "h4"];
  // No work yet: h1 has no free clone (a new one, the lowest free name), h2's first is free.
  assert.deepEqual(pick("12", undefined, reports, "h1"), { root: null, clone: "andromeda-3", path: "/h/andromeda-3", state: "free · sanity running, free · rom: 3 uncommitted" });
  assert.deepEqual(pick("12", undefined, reports, "h2"), { root: "/h/andromeda", mine: false, state: "free" });
  assert.deepEqual([pick("12", undefined, reports, "h3"), pick("12", undefined, reports, "h4")], [{ root: null, state: "not answering" }, { root: null, state: "not probed yet" }]);
  assert.deepEqual(pick("12", undefined, { h1: report(1, []) }, "h1"), { root: null, clone: "andromeda", path: "/h/andromeda", state: "no clone" });
  // A colleague's run: information only.
  assert.deepEqual(pick("12", undefined, { h2: report(1, [{ ...others, runs: [{ tool: "build", mine: false, user: "bob" }] }]) }, "h2"),
    { root: "/h/andromeda-4", mine: false, state: "free · bob's build running" });
  // Another ticket's claimed clone is never offered, even on this ticket's branch.
  assert.deepEqual(pick("12", undefined, { h2: report(1, [folder("/h/andromeda", "12-x")]) }, "h2", { "h2:/h/andromeda": "31336" }),
    { root: null, clone: "andromeda-2", path: "/h/andromeda-2", state: "on #31336" });
  assert.deepEqual(suggest("12", undefined, reports, hosts), { host: "h2", root: "/h/andromeda", mine: false, state: "free" });
  // Worked on before and free: that clone; refused: the first free one.
  const w = (host, root) => ({ folders: [{ host, root }] });
  assert.equal(suggest("12", w("h2", "/h/andromeda-4"), reports, hosts).root, "/h/andromeda-4");
  assert.equal(suggest("12", w("h1", "/h/andromeda-2"), reports, hosts).host, "h2");
  // The ticket's claimed clone wins, even refused (Start work then only opens Pi, or says why).
  assert.deepEqual(suggest("12", undefined, reports, hosts, { "h1:/h/andromeda-2": "12" }), { host: "h1", root: "/h/andromeda-2", mine: true, state: "on this ticket" });
  // A branch alone does not make a clone busy: free for another ticket.
  assert.equal(pick("7", undefined, { h1: report(1, [folder("/h/andromeda", "12-x")]) }, "h1").state, "free");
  // Nothing free anywhere: a new clone on the first machine that answers.
  assert.equal(suggest("12", undefined, reports, ["h3", "h1"]).clone, "andromeda-3");
  assert.equal(suggest("12", undefined, reports, ["h3"]).state, "not answering");
  assert.equal(suggest("12", undefined, reports, []), null);
});

test("machines: the laptop from hc machine ls, labels", () => {
  const ls = [{ host: "ch03wxuboard301", name: "3-uboard301", target: "ch03wxuboard301" },
    { host: "CH03CWA69S5TB4", name: "1-wsl", target: "wsl.exe -d Ubuntu-22.04 -e sh -c" }];
  const laptop = laptopOf(ls);
  assert.deepEqual(laptop, { host: "ch03cwa69s5tb4", name: "1-wsl", nick: null, gen: null, laptop: true });
  assert.equal(laptopOf(ls.slice(0, 1)), null);
  const two = [{ host: "ch03cwa69s5tb4", name: "99-wsl-22-04", target: "wsl.exe -d Ubuntu-22.04 -e sh -c" }, ...ls];
  assert.equal(laptopOf(two).name, "99-wsl-22-04"); // none chosen: the first
  assert.equal(laptopOf(two, "1-wsl").name, "1-wsl");
  assert.equal(laptopOf(two, "gone").name, "99-wsl-22-04");
  assert.equal(laptopOf(two, "3-uboard301").name, "99-wsl-22-04"); // not a WSL machine
  assert.equal(laptopOf([{ ...ls[1], temporary: true }]), null);
  const hosts = new Map([[laptop.host, laptop], ["ch03wxuboard301", { host: "ch03wxuboard301", nick: "Nestor" }]]);
  const reports = { ch03wxuboard301: report(1, [folder("/h/andromeda", "x"), folder("/h/andromeda-2", "x")]), ch03cwa69s5tb4: report(1, [folder("/h/andromeda", "x")]) };
  assert.equal(where(hosts, reports, "ch03cwa69s5tb4", "/h/andromeda"), "laptop");
  assert.equal(where(hosts, reports, "ch03wxuboard301", "/h/andromeda-2"), "Nestor · uboard301 · andromeda-2");
  assert.equal(where(hosts, reports, "ch03wxuboard301"), "Nestor · uboard301");
  assert.equal(where(hosts, {}, "ch03wxpevb12", "/h/andromeda"), "pevb12"); // released
});

test("start work: the script, quoted; case 1 only Pi", () => {
  const a = folder("/h/and'romeda", "to4/master");
  const s = startScript(a, { id: "12", subject: `it's "$(echo pwned)"`, env: "to4", branch: "12-dmtx-x", case: 0 });
  assert.equal(s, `cd '/h/and'\\''romeda' && source sourceme && git pull && python3 swcmp.py extract 'to4' --force && `
    + `if git -C rom show-ref --verify --quiet refs/heads/'12-dmtx-x'; then git -C rom checkout '12-dmtx-x'; else git -C rom checkout -b '12-dmtx-x'; fi && `
    + `cd rom && exec pi --name '#12 it'\\''s "$(echo pwned)"'`);
  // bash -n parses it, and the quoted words come back as they were.
  execFileSync("bash", ["-n", "-c", s]);
  assert.equal(execFileSync("bash", ["-c", `printf %s ${s.split("pi --name ")[1]}`]).toString(), `#12 it's "$(echo pwned)"`);
  assert.ok(onTicket(folder("/r", "12-dmtx-x"), 12));
  // A new clone: dotfiles-fleet's recipe (clone, login), then the usual steps.
  const c = startScript({ path: "/h/andromeda-2" }, { id: "12", subject: "s", env: "to4", branch: "12-dmtx-s", case: 0, clone: true });
  assert.ok(c.startsWith("git clone git@ch03git.phonak.com:andromeda/top.git '/h/andromeda-2' && cd '/h/andromeda-2' && source sourceme && python3 swcmp.py login && git pull && python3 swcmp.py extract 'to4' --force && "), c);
  execFileSync("bash", ["-n", "-c", c]);
  assert.equal(startScript(folder("/r", "12-old"), { id: "12", subject: "s", env: "to4", branch: "12-old", case: 1 }),
    "cd '/r' && source sourceme && cd rom && exec pi --name '#12 s'");
  // The machine's update script first: it stops at its first failing line (not only the last counts), the terminal
  // waits for Enter, then work starts anyway.
  const u = startScript({ path: "/r" }, { id: "12", subject: "s", branch: "12-old", case: 1, update: "echo one # it's\nfalse\necho two\n" });
  assert.equal(u, `bash -ec 'echo one # it'\\''s\nfalse\necho two' || read -rp 'Update failed. Enter: start work anyway ' _; cd '/r' && source sourceme && cd rom && exec pi --name '#12 s'`);
  execFileSync("bash", ["-n", "-c", u]);
  const ran = (script) => execFileSync("bash", ["-c", script.replace(/; cd .*/, "; echo next")], { input: "\n", stdio: ["pipe", "pipe", "pipe"] }).toString();
  assert.equal(ran(u), "one\nnext\n");
  assert.equal(ran(startScript({ path: "/r" }, { id: "12", subject: "s", branch: "b", case: 1, update: "echo one" })), "one\nnext\n");
});

test("resume work: the case and branch", () => {
  const w = { id: "12", folders: [{ branches: { rom: "12-dmtx-new" } }, { branches: { rom: "12-dmtx-old", apps: "12-dmtx-x-2" } }] };
  const moved = folder("/h/a", "to4/master"), on = folder("/h/a", "12-dmtx-new");
  // No history: a new branch from the subject.
  assert.deepEqual(plan("12", "X", undefined, [], moved), { case: 0, branch: "12-dmtx-x" });
  // A folder still on the ticket's branch: only Pi.
  assert.deepEqual(plan("12", "X", w, [{ state: "open" }], on), { case: 1, branch: "12-dmtx-new" });
  // Moved on: the last rom branch; none in the folders: the rom PR's.
  assert.deepEqual(plan("12", "X", w, [], moved), { case: 2, branch: "12-dmtx-new" });
  assert.deepEqual(plan("12", "X", { folders: [] }, [{ repo: "andromeda/rom", head: "12-pr", state: "closed" }], moved), { case: 2, branch: "12-pr" });
  // Every PR merged (even with a folder on the branch): the next free suffix.
  const merged = [{ repo: "andromeda/rom", head: "12-dmtx-x-3", state: "merged" }, { repo: "andromeda/apps", head: "12-dmtx-x", state: "merged" }];
  assert.deepEqual(plan("12", "X", w, merged, on), { case: 3, branch: "12-dmtx-x-4" });
  assert.deepEqual(plan("12", "X", w, [merged[1]], on), { case: 3, branch: "12-dmtx-x-3" });
  assert.equal(plan("12", "X", w, [merged[0], { state: "open" }], moved).case, 2);
});

test("resume work: how Pi starts", () => {
  const e = { host: "h1", root: "/h/a", cwd: "/h/a/rom", session: "s1", file: "/s/f's.jsonl" };
  assert.deepEqual(piModes(1, e, "h1", "/h/a"), ["resume", "fork", "fresh"]);
  assert.deepEqual(piModes(2, e, "h1", "/h/a"), ["fork", "fresh", "resume"]);
  assert.deepEqual(piModes(1, e, "h1", "/h/b"), ["fork", "fresh"]);
  assert.deepEqual(piModes(3, e, "h2", "/h/a"), ["fresh"]);
  assert.deepEqual(piModes(0, null, "h1", "/h/a"), ["fresh"]);
  assert.equal(piStart("resume", e, "12", "s"), "cd '/h/a/rom' && exec pi --session 's1'");
  assert.equal(piStart("fork", e, "12", "s"), "cd rom && exec pi --fork '/s/f'\\''s.jsonl' --name '#12 s'");
  assert.equal(piStart("fork", { ...e, file: undefined }, "12", "s"), "cd rom && exec pi --fork 's1' --name '#12 s'");
  const s = startScript(folder("/h/a", "to4/master"), { id: "12", subject: "s", env: "to4", branch: "12-b", case: 2, pi: "fork", session: e });
  assert.ok(s.includes("else git -C rom fetch -q origin '12-b' && git -C rom checkout '12-b'; fi && cd rom && exec pi --fork"), s);
  execFileSync("bash", ["-n", "-c", s]);
});

test("settle: what waits, which spaces, the state", () => {
  const reports = { h1: report(100, [{ ...folder("/h/a", "12-x"), repos: [
    { name: "rom", branch: "12-x", changed: 2, ahead: 1, upstream: true },
    { name: "apps", branch: "12-y", changed: 0, ahead: null, upstream: false },
    { name: "top", branch: "master", changed: 5, ahead: 3, upstream: true }] }]) };
  const w = { folders: [{ host: "h1", root: "/h/a" }, { host: "h9", root: "/gone" }] };
  assert.equal(unsaved(w, reports, "12"), "a: rom (2 uncommitted, 1 unpushed), apps (never pushed)");
  assert.equal(unsaved(w, reports, "12", (host) => host), "h1: rom (2 uncommitted, 1 unpushed), apps (never pushed)");
  assert.equal(unsaved(w, reports, "13"), "");
  const clean = { h1: report(100, [{ ...folder("/h/a", "12-x"), repos: [{ name: "rom", branch: "12-x", changed: 0, ahead: 0, upstream: true }] }]) };
  assert.equal(unsaved(w, clean, "12"), "");
  // A run of mine in the live folder would die with the space; one in a folder the ticket left is not its own.
  const running = { h1: report(100, [{ ...folder("/h/a", "12-x"), repos: [{ name: "rom", branch: "12-x", changed: 0, ahead: 0, upstream: true }],
    runs: [{ tool: "sanity", mine: true }, { tool: "build", mine: false }] }]) };
  assert.equal(unsaved({ folders: [{ host: "h1", root: "/h/a", live: true }] }, running, "12"), "a: sanity.py running");
  assert.equal(unsaved(w, running, "12"), "");
  assert.deepEqual(ticketSpaces([{ name: "#12 Fix" }, { name: "#12" }, { name: "#123 x" }, { name: "x #12" }], "12").map((s) => s.name), ["#12 Fix", "#12"]);
  // Settled: its claims end, its folder no longer live (free for another ticket), until worked on again.
  let s = merge({ ...EMPTY, claims: { "h1:/h/a": "12", "h1:/b": "7" } }, { h1: report(100, [folder("/h/a", "12-x"), folder("/b", "tmp")]) });
  assert.equal(pick("7", undefined, clean, "h1", s.claims).state, "on #12");
  s = settle(s, "12", 500);
  assert.deepEqual([s.claims, s.settled], [{ "h1:/b": "7" }, { 12: 500 }]);
  const m = model(s, clean)[12];
  assert.equal(m.settled, 500);
  assert.equal(m.folders.some((f) => f.live), false);
  assert.equal(pick("7", undefined, clean, "h1", s.claims).state, "free");
  // The clone is still on the ticket's branch: Resume suggests it.
  assert.deepEqual(suggest("12", m, clean, ["h1"], s.claims), { host: "h1", root: "/h/a", mine: true, state: "on this ticket" });
  s = settle(s, "12", null);
  assert.deepEqual(s.settled, {});
  assert.equal(model(s, clean)[12].folders[0].live, true);
});

test("start work: another ticket's claimed clone is not free", () => {
  const reports = { h1: report(100, [folder("/h/andromeda", "to4/master"), folder("/h/andromeda-3", "to4/master")]) };
  assert.equal(suggest("12", undefined, reports, ["h1"], { "h1:/h/andromeda": "7" }).root, "/h/andromeda-3");
  assert.deepEqual(suggest("12", undefined, reports, ["h1"], { "h1:/h/andromeda": "7", "h1:/h/andromeda-3": "8" }),
    { host: "h1", root: null, clone: "andromeda-2", path: "/h/andromeda-2", state: "on #7, on #8" });
});

test("claimedElsewhere: the ticket's clones on other machines", () => {
  const claims = { "h1:/a": "12", "h1:/b": "7", "h10:/a": "12", "h2:/a": "12" };
  assert.deepEqual(claimedElsewhere(claims, 12, "h1"), ["h10:/a", "h2:/a"]);
  assert.deepEqual(claimedElsewhere(claims, "12", "h3"), ["h1:/a", "h10:/a", "h2:/a"]);
  assert.deepEqual(claimedElsewhere(undefined, "12", "h1"), []);
});

test("glance: live clones, the open PR first", () => {
  const w = { folders: [{ host: "h1", root: "/a", live: false }, { host: "h1", root: "/b", live: true }] };
  const prs = [{ state: "merged", number: 1, runs: [] }, { state: "open", number: 2, runs: [] }];
  const g = glance(w, prs);
  assert.deepEqual(g.live.map((f) => f.root), ["/b"]);
  assert.equal(g.pr.number, 2);
  assert.equal(g.more, 1);
  assert.deepEqual(glance(undefined, undefined), { live: [], pr: null, more: 0 });
});

test("isBuildRun: build.py runs, not sanity nor buildbot", () => {
  assert.ok(isBuildRun({ kind: "run", cmd: "cd rom && python3 ../build.py -p x" }));
  assert.ok(isBuildRun({ kind: "running", cmd: "build.py -p x" }));
  assert.ok(!isBuildRun({ kind: "run", cmd: "python3 sanity.py to4_reg" }));
  assert.ok(!isBuildRun({ kind: "sanity", name: "to4_reg" }));
  assert.ok(!isBuildRun({ kind: "build", builder: "to4-dmtx_reg_ub3" }));
});

test("isRun: build.py and sanity.py runs, not a grep of them nor a heredoc's text", () => {
  assert.ok(isRun("python3 /h/andromeda/build.py --platform=default -p prj/docs/pwp_spec"));
  assert.ok(isRun("cd rom\npython3 build.py -p x"));
  assert.ok(!isRun("sed -n 1,80p SKILL.md | grep -n 'build.py'"));
  assert.ok(!isRun("cat > README.md <<'EOF'\nbuild.py -p rom/prj/docs/pwp\nEOF"));
  assert.ok(isRun("cat > a <<EOF\nx\nEOF\npython3 build.py"));
});

test("grouped: a test's repeats fold into its latest, with counts", () => {
  const run = (t, cmd, code, root = "/a") => ({ kind: "run", host: "h1", root, t, cmd, code });
  const g = grouped([run(3, "python3 build.py -p x", 0), run(2, "build.py -p x", 1), run(1, "build.py -p y", 1), run(0, "build.py -p x", 0, "/b"),
    { kind: "sanity", t: 0 }, { kind: "build", repo: "r", number: 1, builder: "b1", ok: false, t: 0 }, { kind: "build", repo: "r", number: 1, builder: "b1", ok: true, t: 0 }]);
  assert.deepEqual(g.map((r) => [r.kind, r.t, r.count, r.fails]), [["run", 3, 2, 1], ["run", 1, 1, 1], ["run", 0, 1, 0], ["sanity", 0, 1, 0], ["build", 0, 2, 1]]);
});

test("sanityEnded: the same run, running before, done or stopped now", () => {
  const rep = (...sanity) => ({ andromeda: sanity.map((s, i) => ({ path: `/c${i}`, sanity: s })) });
  const before = rep({ at: 1, state: "running" }, { at: 1, state: "running" }, { at: 1, state: "running" }, { at: 1, state: "done" });
  const after = rep({ at: 1, state: "done", failed: [] }, { at: 1, state: "running" }, { at: 2, state: "running" }, { at: 1, state: "done" });
  assert.deepEqual(sanityEnded(before, after), [{ path: "/c0", sanity: { at: 1, state: "done", failed: [] } }]);
  assert.deepEqual(sanityEnded(undefined, after), []);
});

test("model leaves out journal runs that are not runs", () => {
  const s = { ...EMPTY, journal: [{ kind: "run", ticket: "12", t: 1, cmd: "grep build.py x" }, { kind: "run", ticket: "12", t: 2, cmd: "python3 build.py" }] };
  assert.deepEqual(model(s, {})[12].runs.map((r) => r.t), [2]);
});

test("sessions from Pi's files: the ticket the clone was on when they started, once each", () => {
  // The clone: on 28063 since long, on 31647 from 1000 to 5000 (seen by probes), then on 28063 again.
  let s = { ...EMPTY, seen: { 28063: { "h1:/a": { host: "h1", root: "/a", first: 0, last: 9000, branches: {} } },
    31647: { "h1:/a": { host: "h1", root: "/a", first: 1000, last: 5000, branches: {} } } }, claims: { "h1:/a": "28063" } };
  assert.equal(ticketAt(s, "h1:/a", 2000), "31647");
  assert.equal(ticketAt(s, "h1:/a", 8000), "28063");
  assert.equal(ticketAt(s, "h1:/a", 950), "31647"); // started just before the probe saw the branch
  assert.equal(ticketAt(s, "h2:/a", 2000), null);
  const session = (t, id) => ({ t, kind: "session", root: "/a", cwd: "/a/rom", session: id, file: `/f/${id}`, saved: true });
  const r = (at, sessions, journal = []) => ({ h1: { at: at * 1000, report: { home: "/h", andromeda: [], journal, sessions } } });
  s = merge(s, r(9000, [session(2000, "a"), session(8000, "b"), session(-99999, "old")]));
  assert.deepEqual(s.journal.map((e) => [e.session, e.ticket]), [["a", "31647"], ["b", "28063"]]);
  // The extension's entry of the same session, and the next report, add nothing.
  s = merge(s, r(9100, [session(2000, "a"), session(8000, "b")], [{ ...session(8000, "b"), rom_branch: "28063-x" }]));
  assert.equal(s.journal.length, 2);
  assert.deepEqual(model(s, {})[31647].sessions.map((e) => e.session), ["a"]);
});
