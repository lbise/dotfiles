import assert from "node:assert/strict";
import test from "node:test";

import { coldCache, lastReplies, rebillUsd } from "../cache.ts";

const opus = { provider: "github-copilot", id: "claude-opus-5.5", promptCache: { short: 300 }, cost: { input: 4, cacheWrite: 5 } };
const luna = { provider: "github-copilot", id: "gpt-6-luna", cost: { input: 0.1, cacheWrite: 0.125 } };
const MIN = 60_000;
const used = (at: number) => new Map([["github-copilot/claude-opus-5.5", at]]);

test("re-bill is the cache-write price where the model caches, else the input price", () => {
  assert.equal(rebillUsd(opus, 150_000), 0.75);
  assert.equal(rebillUsd(luna, 1_000_000), 0.1);
});

test("a warm cache, a fresh session or a small context does not warn", () => {
  assert.equal(coldCache(opus, 150_000, used(0), 4 * MIN), null);
  assert.equal(coldCache(opus, 150_000, new Map(), 60 * MIN), null);
  assert.equal(coldCache(opus, 10_000, used(0), 60 * MIN), null); // $0.05
  assert.equal(coldCache(opus, null, used(0), 60 * MIN), null); // right after a compaction
});

test("an expired cache and a model the session has not used warn", () => {
  assert.deepEqual(coldCache(opus, 150_000, used(0), 47 * MIN), { reason: "idle", tokens: 150_000, usd: 0.75, since: 0 });
  const other = { ...opus, id: "claude-opus-4.8" };
  assert.deepEqual(coldCache(other, 150_000, used(0), 1 * MIN), { reason: "model", tokens: 150_000, usd: 0.75, since: null });
  // No cache lifetime: only a switch is known to be cold.
  assert.equal(coldCache(luna, 2_000_000, new Map([["github-copilot/gpt-6-luna", 0]]), 60 * MIN), null);
});

test("last replies per model come from the assistant messages", () => {
  const reply = (model: string, timestamp: number) => ({ type: "message", message: { role: "assistant", provider: "p", model, timestamp } });
  const last = lastReplies([reply("a", 5), reply("b", 7), reply("a", 3), { type: "message", message: { role: "user", timestamp: 9 } }]);
  assert.deepEqual([...last], [["p/a", 5], ["p/b", 7]]);
});
