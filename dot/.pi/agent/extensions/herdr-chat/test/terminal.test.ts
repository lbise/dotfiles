import assert from "node:assert/strict";
import test from "node:test";

import { currentTerminal, sendArgs, stateDirName } from "../terminal.ts";

test("Pi's terminal is a Rex block or a herdr-core terminal", () => {
  assert.deepEqual(currentTerminal({ HC_TERMINAL_ID: "t7" }), { kind: "herdr", id: "t7" });
  assert.deepEqual(currentTerminal({ REX_BLOCK: "block:01a2-b" }), { kind: "rex", id: "block:01a2-b" });
  assert.equal(currentTerminal({}), null);
});

test("with both set, the terminal that set TERM_PROGRAM wins", () => {
  // A server started from the other terminal passes its variable on to every terminal it runs.
  assert.deepEqual(currentTerminal({ HC_TERMINAL_ID: "t7", REX_BLOCK: "block:x", TERM_PROGRAM: "rex" }), { kind: "rex", id: "block:x" });
  assert.deepEqual(currentTerminal({ HC_TERMINAL_ID: "t7", REX_BLOCK: "block:x" }), { kind: "herdr", id: "t7" });
});

test("the state directory is named after the terminal, safely", () => {
  assert.equal(stateDirName({ kind: "herdr", id: "t7" }), "t7");
  assert.equal(stateDirName({ kind: "rex", id: "block:01a25119-cf09-7105-a841-059d732bd175" }), "block-01a25119-cf09-7105-a841-059d732bd175");
  assert.equal(stateDirName({ kind: "herdr", id: "../escape" }), null);
  assert.equal(stateDirName({ kind: "rex", id: "block:../x" }), null);
});

test("Pi is typed back into its terminal with that terminal's own CLI", () => {
  assert.deepEqual(sendArgs({ kind: "herdr", id: "t7" }, "pi"), ["hc", "send", "t7", "pi"]);
  assert.deepEqual(sendArgs({ kind: "rex", id: "block:x" }, "pi"), ["rex", "send", "--block", "block:x", "--submit", "pi"]);
});
