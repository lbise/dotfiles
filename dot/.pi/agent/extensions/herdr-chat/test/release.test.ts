import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { checkLatest, newerVersion, relaunchCommand, release, releaseState, selfUpdate } from "../release.ts";

afterEach(() => void delete (globalThis as any)[Symbol.for("herdr-chat.release")]);

test("versions compare as numbers, a release above its prereleases", () => {
  assert.equal(newerVersion("1.10.0", "1.9.3"), true);
  assert.equal(newerVersion("1.7.0", "1.7.0"), false);
  assert.equal(newerVersion("1.6.9", "1.7.0"), false);
  assert.equal(newerVersion("1.8.0", "1.8.0-rc.1"), true);
  assert.equal(newerVersion("1.8.0-rc.1", "1.8.0"), false);
  assert.equal(newerVersion("nightly", "1.7.0"), true); // not x.y.z: different is newer, as Pi's own check
});

test("only a newer release is published", () => {
  Object.assign(release(), { version: "1.7.0", latest: "1.7.0" });
  assert.equal(releaseState().latest, null);
  release().latest = "1.8.0";
  assert.equal(releaseState().latest, "1.8.0");
  release().version = null;
  assert.equal(releaseState().latest, null);
});

test("pi.dev is asked again only after six hours", async () => {
  let asked = 0;
  const latest = async () => (asked++, "1.8.0");
  checkLatest(latest, () => {}, 1000);
  checkLatest(latest, () => {}, 2000);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(asked, 1);
  assert.equal(release().latest, "1.8.0");
  checkLatest(latest, () => {}, 1000 + 6 * 60 * 60 * 1000);
  assert.equal(asked, 2);
});

test("the restart command resumes the session, quoted the same in every shell", () => {
  assert.equal(relaunchCommand(null), "pi");
  assert.equal(relaunchCommand("/home/u/.pi/agent/sessions/--x--/a b.jsonl"), "pi --session '/home/u/.pi/agent/sessions/--x--/a b.jsonl'");
  assert.equal(relaunchCommand("/s/it's.jsonl"), null);
});

test("an update that leaves the old version installed fails", async () => {
  const exec = (version: string, code = 0) => async (_cmd: string, args: string[]) =>
    args.includes("update") ? { stdout: "Updating pi...", stderr: code ? "npm ERR! nope" : "", code, killed: false } : { stdout: `${version}\n`, stderr: "", code: 0, killed: false };
  assert.equal(await selfUpdate(exec("1.8.0"), "1.7.0"), "1.8.0");
  await assert.rejects(selfUpdate(exec("1.7.0"), "1.7.0"), /still reports 1.7.0/);
  await assert.rejects(selfUpdate(exec("1.8.0", 1), "1.7.0"), /npm ERR! nope/);
});
