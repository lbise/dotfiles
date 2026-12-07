import assert from "node:assert/strict";
import { test } from "node:test";
import { takeDraft } from "./draft.js";

test("Pi's new draft: in place of an untouched box, after typed text, dropped while settling", () => {
  assert.deepEqual(takeDraft("", "", "", false), { box: null, took: "" });
  assert.deepEqual(takeDraft("", "review", "", false), { box: "review", took: "review" });
  assert.deepEqual(takeDraft("old", "review", "old", true), { box: "review", took: "review" });
  assert.deepEqual(takeDraft("", "review", "my note\n", false), { box: "my note\n\nreview", took: "review" });
  assert.deepEqual(takeDraft("", "review", "my note", true), { box: null, took: "review" });
  assert.deepEqual(takeDraft("review", "", "my note", false), { box: null, took: "" }); // Pi's cleared: the typing stays
});
