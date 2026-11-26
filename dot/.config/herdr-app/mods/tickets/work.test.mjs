// node --test mods/tickets/work.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { EMPTY, bind, branchName, branchTicket, known, merge, model, onTicket, prRepos, refusal, resume, shortCmd, startScript, suggest, tests, ticketOf } from "./work.js";

const repos = (rom, apps = "to4/master") => [{ name: "top", branch: "master" }, { name: "apps", branch: apps }, { name: "rom", branch: rom }];
const folder = (path, rom, extra = {}) => ({ name: path.split("/").pop(), path, repos: repos(rom, extra.apps), runs: extra.runs || [], sanity: extra.sanity || null });
const report = (at, andromeda, journal = []) => ({ at: at * 1000, report: { andromeda, journal } });

test("ticket from a branch: rom first, then the other repos", () => {
  assert.equal(ticketOf("1234-dmtx-fix"), "1234");
  assert.equal(ticketOf("to4/master"), null);
  assert.equal(ticketOf(null), null);
  assert.equal(branchTicket(repos("to4/master", "77-apps")), "77");
  assert.equal(branchTicket(repos("12-rom", "77-apps")), "12");
  assert.equal(branchTicket(repos("to4/master")), null);
});

test("folders: first and last seen, branches, a temp branch keeps the ticket, a binding wins", () => {
  let s = merge(EMPTY, { h1: report(100, [folder("/a", "12-x"), folder("/b", "to4/master")]) });
  assert.deepEqual(s.seen, { 12: { "h1:/a": { host: "h1", root: "/a", first: 100, last: 100, branches: { rom: "12-x" } } } });
  assert.deepEqual(s.last, { "h1:/a": "12" });
  // A temp branch: still 12, live.
  s = merge(s, { h1: report(200, [folder("/a", "tmp")]) });
  assert.equal(s.seen[12]["h1:/a"].last, 200);
  assert.equal(model(s, { h1: report(200, [folder("/a", "tmp")]) })[12].folders[0].live, true);
  // Bound by hand: the binding wins over the branch.
  s = merge({ ...s, bindings: { "h1:/a": "99" } }, { h1: report(300, [folder("/a", "12-x")]) });
  assert.deepEqual(Object.keys(s.seen["99"]), ["h1:/a"]);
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
  const journal = [{ t: 220, kind: "run", root: "/a", rom_branch: "12-x", cmd: "b", code: 1 }];
  const reports = { h1: report(300, [live], journal) };
  const s = merge(merge(EMPTY, { h1: report(200, [folder("/a", "12-x")]) }), reports);
  const runs = model(s, reports)[12].runs;
  assert.deepEqual(runs.map((r) => [r.kind, r.t]), [["running", 300], ["sanity", 250], ["run", 220]]);
  assert.equal(runs[0].cmd, "build.py -p x");
  // A sanity from before the folder was on the ticket does not count.
  const old = { h1: report(300, [{ ...live, runs: [], sanity: { name: "n", at: 50, state: "done", failed: [] } }]) };
  assert.deepEqual(model(merge(EMPTY, old), old)[12].runs, []);
});

test("bind by hand, then unbind: the folder goes back to its branches", () => {
  const reports = { h1: report(100, [folder("/a", "tmp"), folder("/b", "to4/master")]) };
  assert.deepEqual(known(reports).map((k) => k.key), ["h1:/a", "h1:/b"]);
  let s = merge(bind(EMPTY, "h1:/b", "7"), reports);
  assert.equal(model(s, reports)[7].folders[0].live, true);
  s = merge(bind(s, "h1:/b", null), reports);
  assert.deepEqual([s.bindings, s.last], [{}, {}]);
  assert.equal(model(s, reports)[7].folders[0].live, false); // history stays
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
    { dir: "/h/andromeda/apps", script: "cd '/h/andromeda/apps' && source '/h/andromeda/sourceme' && pi --session 's1'" });
  assert.equal(resume({ root: "/h/andromeda", cwd: "/h/andromeda-2", session: "s1" }).dir, "/h/andromeda/rom");
});

test("start work: branch name from the subject", () => {
  assert.equal(branchName("31336", "  Fix: BLE réglage (TO4) -- crash!! "), "31336-dmtx-fix-ble-reglage-to4-crash");
  assert.equal(branchName("7", "€€"), "7-dmtx");
  assert.equal(branchName("7", "[DmTx] [Sched] Add PA/LNA view"), "7-dmtx-add-pa-lna-view");
  const long = branchName("7", "word ".repeat(30));
  assert.ok(long.length <= "7-dmtx-".length + 50 && !long.endsWith("-"), long);
});

test("start work: refusal and the suggested folder", () => {
  const free = folder("/h/andromeda", "to4/master");
  const changed = { ...folder("/h/andromeda-2", "to4/master"), repos: [{ name: "rom", branch: "x", changed: 3 }] };
  const running = folder("/h/andromeda-3", "to4/master", { runs: [{ tool: "build", mine: true }] });
  const others = folder("/h/andromeda-4", "to4/master", { runs: [{ tool: "build", mine: false }] });
  assert.equal(refusal(changed), "Commit or stash first: rom 3");
  assert.equal(refusal(running), "A test of yours is running");
  assert.equal(refusal(others), "");
  const reports = { h1: report(100, [changed, running]), h2: report(100, [free, others]) };
  // No work yet: the first free folder.
  assert.deepEqual(suggest(undefined, reports, ["h1", "h2"]), { host: "h2", root: "/h/andromeda" });
  // Worked on before (not live), and free: that one; refused: the first free one.
  const w = (host, root, live = false) => ({ folders: [{ host, root, live }] });
  assert.deepEqual(suggest(w("h2", "/h/andromeda-4"), reports, ["h1", "h2"]), { host: "h2", root: "/h/andromeda-4" });
  assert.deepEqual(suggest(w("h1", "/h/andromeda-2"), reports, ["h1", "h2"]), { host: "h2", root: "/h/andromeda" });
  // The ticket's live folder wins, even refused (Start work then only opens Pi, or says why).
  assert.deepEqual(suggest(w("h1", "/h/andromeda-2", true), reports, ["h1", "h2"]), { host: "h1", root: "/h/andromeda-2" });
  // One machine picked; nothing free on it: its first folder.
  assert.deepEqual(suggest(undefined, reports, ["h1"]), { host: "h1", root: "/h/andromeda-2" });
  assert.equal(suggest(undefined, reports, ["h3"]), null);
});

test("start work: the script, quoted; on the ticket's branch only Pi", () => {
  const a = folder("/h/and'romeda", "to4/master");
  const s = startScript(a, { id: "12", subject: `it's "$(echo pwned)"`, env: "to4", branch: "12-dmtx-x" });
  assert.equal(s, `cd '/h/and'\\''romeda' && source sourceme && git pull && python3 swcmp.py extract 'to4' --force && cd rom && `
    + `if git show-ref --verify --quiet refs/heads/'12-dmtx-x'; then git checkout '12-dmtx-x'; else git checkout -b '12-dmtx-x'; fi && `
    + `pi --name '#12 it'\\''s "$(echo pwned)"'`);
  // bash -n parses it, and the quoted words come back as they were.
  execFileSync("bash", ["-n", "-c", s]);
  assert.equal(execFileSync("bash", ["-c", `printf %s ${s.split("pi --name ")[1]}`]).toString(), `#12 it's "$(echo pwned)"`);
  assert.ok(onTicket(folder("/r", "12-dmtx-x"), 12));
  assert.equal(startScript(folder("/r", "12-old"), { id: "12", subject: "s", env: "to4", branch: "12-new" }),
    "cd '/r' && source sourceme && cd rom && pi --name '#12 s'");
});
