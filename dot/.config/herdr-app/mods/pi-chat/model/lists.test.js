import assert from "node:assert/strict";
import { test } from "node:test";
import { completePath, matches, pathChoices, pathWord, parseCommands, parseInfo, parseModels, parseSessions, parseTree, sessionCommand, slashItems, slashQuery, splitFrontMatter } from "./lists.js";
import { formatAge } from "./format.js";

test("sessions are checked and their titles made one line", () => {
  const text = JSON.stringify({ v: 1, at: 5, items: [
    { path: "/s/a.jsonl", title: "Fix\n the  build", cwd: "/w", modified: 10, messages: 4, current: true },
    { path: "", title: "no path" },
    { path: "/s/b.jsonl", title: null, modified: "x" },
  ] });
  assert.deepEqual(parseSessions(text), [
    { path: "/s/a.jsonl", title: "Fix the build", cwd: "/w", modified: 10, messages: 4, current: true },
    { path: "/s/b.jsonl", title: "", cwd: "", modified: null, messages: null, current: false },
  ]);
  assert.equal(parseSessions("{"), null);
  assert.equal(parseSessions(JSON.stringify({ v: 2, items: [] })), null);
});

test("the tree indents under forks only, and marks where Pi is", () => {
  // a - b - c        (active)
  //       \ d - e
  const item = (id, parentId, active = false) => ({ id, parentId, role: "user", text: id, timestamp: 1, active, label: null });
  const text = JSON.stringify({ v: 1, at: 1, leaf: "x9", items: [item("a", null, true), item("b", "a", true), item("c", "b", true), item("d", "b"), item("e", "d")] });
  const rows = parseTree(text);
  assert.deepEqual(rows.map((row) => [row.id, row.depth]), [["a", 0], ["b", 0], ["c", 1], ["d", 1], ["e", 1]]);
  assert.deepEqual(rows.filter((row) => row.current).map((row) => row.id), ["c"]); // leaf not listed: the last active one
  const leafListed = parseTree(JSON.stringify({ v: 1, leaf: "b", items: [item("a", null, true), item("b", "a", true)] }));
  assert.deepEqual(leafListed.filter((row) => row.current).map((row) => row.id), ["b"]);
  // An unlisted parent reads as a root.
  assert.equal(parseTree(JSON.stringify({ v: 1, items: [item("z", "gone")] }))[0].parentId, null);
});

test("commands keep their kind, unknown kinds are commands", () => {
  const text = JSON.stringify({ v: 1, commands: [{ name: "skill:tdd", description: "Test first", kind: "skill" }, { name: "/review", kind: "odd" }, { description: "nameless" }] });
  assert.deepEqual(parseCommands(text), [
    { name: "skill:tdd", description: "Test first", kind: "skill" },
    { name: "review", description: "", kind: "command" },
  ]);
});

test("the slash menu opens while the caret is in a first word that starts with a slash", () => {
  assert.equal(slashQuery("/", 1), "");
  assert.equal(slashQuery("/td", 3), "td");
  assert.equal(slashQuery("/hello world", 1), "");
  assert.equal(slashQuery("/tdhello world", 3), "td");
  assert.equal(slashQuery("/tdd hello", 5), null);
  assert.equal(slashQuery("hello /td", 9), null);
  assert.equal(slashQuery("/td", 0), null);
});

test("the slash menu: session commands first, then by how well the name matches", () => {
  const commands = [
    { name: "skill:tdd", description: "Test-driven development", kind: "skill" },
    { name: "review", description: "Review a new change", kind: "prompt" },
    { name: "skill:triage", description: "Triage issues", kind: "skill" },
  ];
  assert.deepEqual(slashItems("", commands).map((item) => item.name), ["new", "compact", "resume", "tree", "reload", "login", "skill:tdd", "review", "skill:triage"]);
  assert.deepEqual(slashItems("t", commands).map((item) => item.name), ["tree", "skill:tdd", "skill:triage", "compact"]);
  assert.deepEqual(slashItems("new", commands).map((item) => item.name), ["new", "review"]);
  assert.deepEqual(slashItems("zz", commands), []);
});

test("filter words may come in any order", () => {
  assert.ok(matches("build fix", ["Fix the build", "/w"]));
  assert.ok(!matches("test", ["Fix the build"]));
});

test("a reply that is a session command", () => {
  assert.deepEqual(sessionCommand("/new"), { action: "new", instructions: "" });
  assert.deepEqual(sessionCommand(" /compact keep the API notes \n"), { action: "compact", instructions: "keep the API notes" });
  assert.deepEqual(sessionCommand("/tree"), { action: "tree", instructions: "" });
  assert.deepEqual(sessionCommand("/reload"), { action: "reload", instructions: "" });
  assert.deepEqual(sessionCommand("/login anthropic"), { action: "login", instructions: "anthropic" });
  assert.equal(sessionCommand("/new thing"), null);
  assert.equal(sessionCommand("/newer"), null);
  assert.equal(sessionCommand("please /new"), null);
});

test("ages", () => {
  const now = 1_000_000_000_000;
  assert.equal(formatAge(now - 20_000, now), "now");
  assert.equal(formatAge(now - 5 * 60_000, now), "5m ago");
  assert.equal(formatAge(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(formatAge(now - 2 * 86_400_000, now), "2d ago");
  assert.equal(formatAge(now - 20 * 86_400_000, now), "2w ago");
  assert.equal(formatAge(now - 400 * 86_400_000, now), "1y ago");
  assert.equal(formatAge(null, now), "");
});

test("models.json: every model, the scoped and current ones marked", () => {
  const text = JSON.stringify({ v: 1, items: [{ provider: "openai", id: "gpt-6", scoped: true, current: true }, { provider: "x" }, { provider: "a", id: "b", name: "B", rebill: 0.75 }] });
  assert.deepEqual(parseModels(text), [
    { provider: "openai", id: "gpt-6", name: "gpt-6", scoped: true, current: true, rebill: null },
    { provider: "a", id: "b", name: "B", scoped: false, current: false, rebill: 0.75 },
  ]);
  assert.equal(parseModels("{"), null);
});

test("a path at the end of the reply completes as far as its matches agree", () => {
  assert.deepEqual(pathWord("look at @src/a"), { start: 9, word: "src/a" });
  assert.equal(pathWord("trailing "), null);
  assert.equal(completePath("see src/a", ["src/afh.c", "src/afh.h"]), "see src/afh.");
  assert.equal(completePath("see @src", ["src/"]), "see @src/");
  assert.equal(completePath("see src/afh.c", ["src/afh.c"]), "see src/afh.c ");
  assert.equal(completePath("see src/a", ["src/a.c", "src/b.c"]), "see src/a"); // nothing more in common
  assert.equal(completePath("see x", []), "see x");
});

test("the path menu keeps what the typed path still starts", () => {
  const found = ["~/src/", "~/scratch.md", "~/docs/"];
  assert.deepEqual(pathChoices(found, "see ~/s"), ["~/src/", "~/scratch.md"]);
  assert.deepEqual(pathChoices(found, "see ~/sr"), ["~/src/"]);
  assert.deepEqual(pathChoices(found, "see ~/x"), []);
  assert.deepEqual(pathChoices(found, "see "), []);
});

test("info names what Pi loaded and drops what it cannot show", () => {
  const text = JSON.stringify({ v: 1,
    context: [{ path: "/home/u/AGENTS.md" }, { path: 3 }],
    skills: [{ name: "tdd", description: "Test\n first", path: "/s/tdd/SKILL.md" }, { description: "nameless" }],
    prompts: [{ name: "review", path: null }],
    extensions: [{ path: "/e/usage/index.ts" }, { path: "/e/rtk.ts" }, { path: "/n/pi-footer/src/index.ts" }, {}] });
  assert.deepEqual(parseInfo(text), {
    context: [{ name: "/home/u/AGENTS.md", description: "", path: "/home/u/AGENTS.md" }],
    skills: [{ name: "tdd", description: "Test first", path: "/s/tdd/SKILL.md" }],
    prompts: [{ name: "review", description: "", path: null }],
    extensions: [{ name: "usage", description: "", path: "/e/usage/index.ts" }, { name: "rtk", description: "", path: "/e/rtk.ts" }, { name: "pi-footer", description: "", path: "/n/pi-footer/src/index.ts" }],
  });
  assert.deepEqual(parseInfo(JSON.stringify({ v: 1 })), { context: [], skills: [], prompts: [], extensions: [] });
  assert.equal(parseInfo("{"), null);
  assert.equal(parseInfo(JSON.stringify({ v: 2 })), null);
});

test("front matter comes apart from the body", () => {
  assert.deepEqual(splitFrontMatter("---\nname: tdd\n---\n# TDD\n"), { front: "name: tdd", body: "# TDD\n" });
  assert.deepEqual(splitFrontMatter("# No front\n---\n"), { front: "", body: "# No front\n---\n" });
});
