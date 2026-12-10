// node mods/machines/model.test.mjs
import assert from "node:assert/strict";
import { ago, bare, blockers, checkouts, family, groups, hardware, localOf, onlyHere, refusal, sanityLine, short, target, unpushed } from "./model.js";

{
  const ls = [{ host: "h", name: "2-uboard", target: "uboard" }, { host: "l", name: "99-wsl-22-04", target: "wsl.exe -d Ubuntu-22.04" },
    { host: "l", name: "1-wsl", target: "wsl.exe -d Ubuntu-24.04" }, { host: "l", name: "tmp", target: "wsl", temporary: true }];
  assert.equal(localOf(ls), "99-wsl-22-04");
  assert.equal(localOf(ls, "1-wsl"), "1-wsl");
  assert.equal(localOf(ls, "2-uboard"), "99-wsl-22-04");
  assert.equal(localOf(ls, "tmp"), "99-wsl-22-04");
  assert.equal(localOf([]), undefined);
}

assert.equal(short("ch03wxuboard310"), "uboard310");
assert.equal(family("ch03wxuboard310"), "UBOARD3");
assert.equal(family("ch03wxpevb12"), "PEVB");
assert.equal(family("ch03wxfpga01"), "FPGA");
assert.equal(family("ch03cwa69s5tb4"), "");

assert.equal(hardware("ch03wxpevb105"), "PEVB");
assert.equal(hardware("ch03wxuboard310"), "UBOARD3");
assert.equal(hardware("ch03wxsonic02"), "Sonic");
assert.equal(hardware("ch03wxpts01"), "");
assert.equal(hardware("ch03wxpts01", null), "");
// A harness config on an unknown name still makes it a setup.
assert.equal(hardware("ch03wxfpga01", 2), "FPGA");
assert.equal(hardware("labbox", 0), "Setup");

assert.equal(target(" pevb105 "), "ch03wxpevb105");
assert.equal(target("ch03wxpts01"), "ch03wxpts01");
assert.equal(target("leo@ch03wxpevb12.corp.ads"), "leo@ch03wxpevb12.corp.ads");
assert.equal(target(""), null);
assert.equal(target("-oProxyCommand=x"), null);
assert.equal(target("a b"), null);
assert.equal(bare("leo@CH03WXPEVB12.corp.ads:22"), "ch03wxpevb12");
assert.equal(bare("ch03wxuboard301"), "ch03wxuboard301");

const repo = (name, branch, more = {}) => ({ name, branch, src: true, upstream: true, ahead: 0, changed: 0, untracked: 0, stashes: 0, local: 0, ...more });
const repos = [
  repo("top", "master"),
  repo("rom", "31178-sinegen", { ahead: 2, changed: 3 }),
  repo("apps", "31178-sinegen", { upstream: false, ahead: null }),
  repo("bt", "rel/1_5", { stashes: 2 }),
  repo("buildsystem", "to4/master", { local: 4, untracked: 1 }),
  repo("dsp", "4be09321", { src: false, upstream: false, local: 7 }),
];

assert.deepEqual(groups(repos), [
  { branch: "31178-sinegen", names: ["rom", "apps"], base: false },
  { branch: "master", names: ["top"], base: true },
  { branch: "rel/1_5", names: ["bt"], base: true },
  { branch: "to4/master", names: ["buildsystem"], base: true },
]);
// A detached source component (hash) is not "not pushed"; binary clones are left out.
assert.deepEqual(unpushed([...repos, repo("tx", "e08850a", { upstream: false })]), ["rom ↑2", "apps not pushed"]);

const one = { name: "andromeda", repos, runs: [] };
const report = { andromeda: [one], dotfiles: repo("dotfiles", "master", { stashes: 1 }) };
assert.equal(blockers(checkouts(report)), "rom 3");
assert.equal(blockers(checkouts({ andromeda: [] })), "");
assert.equal(onlyHere(report), "1 untracked file · 3 stashes · 11 local-only commits");
assert.equal(onlyHere({ andromeda: [], dotfiles: null }), "");

// Several folders: checkouts are named by folder; refusals are per folder.
const mine = { tool: "sanity", mine: true }, theirs = { tool: "build", mine: false };
const two = { name: "andromeda-2", repos: [repo("top", "master", { stashes: 1 })], runs: [mine] };
const both = { andromeda: [one, two], dotfiles: null };
assert.equal(blockers(checkouts(both)), "andromeda/rom 3");
assert.equal(onlyHere(both), "1 untracked file · 3 stashes · 11 local-only commits");
assert.equal(refusal(one), "Commit or stash first: rom 3");
assert.equal(refusal(two), "A test of yours is running");
assert.equal(refusal({ ...two, runs: [theirs] }), "");

const now = 1_000_000_000_000; // ms
assert.equal(ago(now / 1000 - 30, now), "now");
assert.equal(ago(now / 1000 - 300, now), "5m");
assert.equal(ago(now / 1000 - 3 * 3600, now), "3h");
assert.equal(ago(now / 1000 - 2 * 86400, now), "2d");

const run = { name: "to4_app_ub3_reg", at: now / 1000 - 7200, done: 12, failed: ["Audio path"], step: "BLE" };
assert.equal(sanityLine({ ...run, state: "running" }, now), "to4_app_ub3_reg · BLE · 12 done, 1 failed");
assert.equal(sanityLine({ ...run, state: "done" }, now), "to4_app_ub3_reg · 2h ago · 1 failed");
assert.equal(sanityLine({ ...run, state: "done", failed: [] }, now), "to4_app_ub3_reg · 2h ago · all passed");
assert.equal(sanityLine({ ...run, state: "stopped" }, now), "to4_app_ub3_reg · 2h ago · stopped");

console.log("ok");
