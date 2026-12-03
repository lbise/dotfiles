import { test } from "node:test";
import assert from "node:assert/strict";
import { baseNames, commentMessage, nearestBase, parseFiles } from "./files.js";

test("nearest base: fewest commits since parting, then fewest on the base", () => {
  assert.equal(nearestBase([
    { name: "origin/to5/master", ahead: 10754, behind: 3205 },
    { name: "origin/to4/master", ahead: 4, behind: 2 },
    { name: "origin/master", ahead: 4, behind: 953 },
    { name: "origin/bad", ahead: NaN, behind: NaN },
  ]), "origin/to4/master");
  assert.equal(nearestBase([]), null);
});

test("base names: stale local twins and symbolic refs left out", () => {
  const out = [
    "feature\torigin/feature\t",
    "origin/to4/master\t\t\t",
    "to4/master\torigin/to4/master\t[behind 2]\t",
    "mine\torigin/mine\t[ahead 1]\t",
    "both\torigin/both\t[ahead 1, behind 2]\t",
    "old\torigin/old\t[gone]\t",
    "local\t\t\t",
    "origin\t\t\trefs/remotes/origin/to5/master",
    "",
  ].join("\n");
  assert.deepEqual(baseNames(out), ["origin/to4/master", "mine", "both", "old", "local"]);
});

test("files from name-status, numstat and untracked, renames included", () => {
  const nameStatus = ["M", "src/a.c", "R087", "old/b.c", "new/b.c", "D", "gone.txt", "A", "img.png", ""].join("\0");
  const numstat = ["3\t1\tsrc/a.c", "2\t2\t", "old/b.c", "new/b.c", "0\t5\tgone.txt", "-\t-\timg.png", ""].join("\0");
  const { files, limited } = parseFiles(nameStatus, numstat, "fresh.md\0");
  assert.equal(limited, false);
  assert.deepEqual(files.map((f) => [f.path, f.old, f.status, f.add, f.del, f.binary, f.fresh]), [
    ["fresh.md", "fresh.md", "A", 0, 0, false, true],
    ["gone.txt", "gone.txt", "D", 0, 5, false, false],
    ["img.png", "img.png", "A", 0, 0, true, false],
    ["new/b.c", "old/b.c", "R", 2, 2, false, false],
    ["src/a.c", "src/a.c", "M", 3, 1, false, false],
  ]);
});

test("no changes, no files", () => {
  assert.deepEqual(parseFiles("", "", ""), { files: [], limited: false });
});

test("comments make one message: by file and line, where, the lines, what to do", () => {
  const text = commentMessage(
    [
      { id: "1", path: "b.c", side: "old", from: 9, to: 9, excerpt: ["-z"], text: "why removed?" },
      { id: "2", path: "a.c", side: "new", from: 3, to: 4, excerpt: ["+x", "+y"], text: "rename x " },
      { id: "3", path: "a.c", whole: true, text: "split this file" },
    ],
    "the uncommitted changes in /r",
  );
  assert.equal(
    text,
    "Review comments on the uncommitted changes in /r. Address each one:\n\n1. a.c (the whole file)\nsplit this file\n\n2. a.c:3-4\n```diff\n+x\n+y\n```\nrename x\n\n3. b.c:9 (removed lines)\n```diff\n-z\n```\nwhy removed?",
  );
});
