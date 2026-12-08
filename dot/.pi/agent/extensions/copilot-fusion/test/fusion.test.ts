import assert from "node:assert/strict";
import test from "node:test";

import { billedCost, discountOf, parseMeta } from "../copilot.ts";
import { fixMessage, parseVerdict, reviewPrompt } from "../review.ts";
import { anchorCadence, driftPrompt, escalates, keptCadence, parsePlan, parseRoute, turnAction } from "../routing.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const later = NOW / 1000 + 3600;

const autoAnswer = {
  session_token: "tok",
  selected_model: { id: "gpt-6.1-terra" },
  expires_at: later,
  selection_reason: "Copilot Fusion selected GPT-6.1 Terra since the task has medium complexity.",
  multi_turn_mode: "model_cards",
  multi_turn: { enabled: true, sigma: { code_gen: 0.2, debugging: 0.2, reasoning: 0.2, tool_use: 0.2 }, escalate_threshold: 2, initial_skip: 2, backoff_coefficient: 2, max_skip: 32, anchor_skip: 0, context_window: 5 },
  hydra_scores: { code_gen: 0.5, debugging: 0.1, reasoning: 0.5, tool_use: 0.2 },
};

test("a Standard route keeps its model, reason, token and drift controls", () => {
  const route = parseRoute(autoAnswer, NOW)!;
  assert.equal(route.model, "gpt-6.1-terra");
  assert.match(route.reason!, /medium complexity/);
  assert.equal(route.expiresAt, later * 1000);
  assert.equal(route.controls?.initialSkip, 2);
  assert.equal(parseRoute({ ...autoAnswer, expires_at: NOW / 1000 + 30 }, NOW), undefined); // about to expire
  assert.equal(parseRoute({ ...autoAnswer, session_token: "" }, NOW), undefined);
  // Unknown multi-turn shapes route without drift checks.
  assert.equal(parseRoute({ ...autoAnswer, multi_turn_mode: "other" }, NOW)!.controls, undefined);
});

test("Standard's cadence: anchor, keep inside the skip window, check after it, back off when kept", () => {
  const route = parseRoute(autoAnswer, NOW)!;
  assert.equal(turnAction(undefined, undefined, NOW), "anchor");
  let cadence = anchorCadence(route); // first check on the next turn (anchor_skip 0)
  assert.equal(turnAction(route, cadence, NOW), "check");
  cadence = keptCadence(cadence, route.controls!); // window 2: next check two turns later
  assert.deepEqual([cadence.since, cadence.window, cadence.nextCheckAt], [1, 4, 4]);
  assert.equal(turnAction(route, cadence, NOW), "keep");
  assert.equal(turnAction(route, { ...cadence, since: 3 }, NOW), "check");
  assert.equal(turnAction(route, { ...cadence, forceCheck: true }, NOW), "check"); // after a compaction
  assert.equal(turnAction(route, cadence, later * 1000), "anchor"); // token expired
});

test("a drift check escalates only when enough capability scores rose by more than sigma", () => {
  const anchor = parseRoute(autoAnswer, NOW)!;
  const drift = (scores: Record<string, number>) => parseRoute({ ...autoAnswer, selected_model: { id: "claude-opus-5.5" }, hydra_scores: scores }, NOW)!;
  assert.equal(escalates(anchor, drift({ code_gen: 0.8, debugging: 0.4, reasoning: 0.5, tool_use: 0.2 })), true);
  assert.equal(escalates(anchor, drift({ code_gen: 0.8, debugging: 0.1, reasoning: 0.5, tool_use: 0.2 })), false); // one rose
  assert.equal(escalates(anchor, drift({ code_gen: 0.1, debugging: 0.0, reasoning: 0.1, tool_use: 0.0 })), false); // easier: sticky
  const prompt = driftPrompt(["a", "b", "x".repeat(2000), "d"], anchor.controls!, 1);
  assert.equal(prompt, `b\n\n${"x".repeat(1022)}\n\nd`);
});

const planAnswer = (pattern: string, steps: any[]) => ({
  fusion_mode: "hydrafusion", fusion_pattern: pattern, plan_version: "2", matched_rule: "r", steps, session: { token: "ptok", expires_at: later },
});

test("plans read as VS Code's phases; unknown shapes are refused", () => {
  const critique = parsePlan(planAnswer("critique", [
    { role: "draft", model_id: "claude-opus-5.5", reasoning_effort: "medium" },
    { role: "critic", model_id: "gpt-6-luna", reasoning_effort: "high" },
    { role: "revision", model_id: "claude-opus-5.5", reasoning_effort: "high" },
  ]), "hydrafusion", NOW)!;
  assert.deepEqual(critique.steps.map((s) => s.phase), ["draft", "critic", "revision"]);
  const cascade = parsePlan(planAnswer("cascade", [{ role: "draft", model_id: "a" }, { role: "escalation", model_id: "b" }, { role: "repair", model_id: "c" }]), "hydrafusion", NOW)!;
  assert.deepEqual(cascade.steps.map((s) => s.phase), ["primary", "judge", "repair"]);
  assert.deepEqual(parsePlan(planAnswer("solo", [{ role: "generation", model_id: "gpt-6-luna" }]), "hydrafusion", NOW)!.steps.map((s) => s.phase), ["primary"]);
  assert.equal(parsePlan(planAnswer("critique", [{ role: "critic", model_id: "a" }]), "hydrafusion", NOW), undefined);
  assert.equal(parsePlan(planAnswer("swarm", [{ role: "draft", model_id: "a" }]), "hydrafusion", NOW), undefined);
  assert.equal(parsePlan(planAnswer("solo", [{ role: "generation", model_id: "a", reasoning_effort: "turbo" }]), "hydrafusion", NOW), undefined);
  assert.equal(parsePlan(planAnswer("solo", [{ role: "generation", model_id: "a" }]), "hydrafusion-max", NOW), undefined); // another mode
});

test("verdicts read VS Code's review JSON and common variants", () => {
  assert.deepEqual(parseVerdict('Sure. {"assessment": "approve", "score": 5, "feedback": ""}'), { assessment: "approve", score: 5, feedback: "" });
  const revise = parseVerdict('{"verdict": "revise", "score": 2.6, "feedback": "NaN TTL passes.", "defect": {"target": "_deadline", "evidence": "ttl <= 0 only"}}')!;
  assert.deepEqual(revise, { assessment: "revise", score: 3, feedback: "NaN TTL passes.", defect: { target: "_deadline", evidence: "ttl <= 0 only" } });
  assert.equal(parseVerdict('{"assessment": "revise"}'), undefined); // changes without saying which
  assert.equal(parseVerdict("no json here"), undefined);
  assert.match(fixMessage("Critique", "gpt-6-luna", revise), /Issue: _deadline — ttl <= 0 only/);
});

test("the review sees the last request, its tool activity and the final answer", () => {
  const prompt = reviewPrompt("critique", [
    { role: "user", content: "old" },
    { role: "user", content: [{ type: "text", text: "Fix the bug" }] },
    { role: "assistant", content: [{ type: "toolCall", name: "read", arguments: { path: "a.c" } }] },
    { role: "toolResult", content: [{ type: "text", text: "int x;" }] },
    { role: "assistant", content: [{ type: "text", text: "Fixed." }] },
  ])!;
  assert.match(prompt, /^Critique the work/);
  assert.match(prompt, /## Request\nFix the bug/);
  assert.match(prompt, /- read\(\{"path":"a.c"\}\)\n {2}result: int x;/);
  assert.match(prompt, /## Final answer\nFixed\./);
  assert.equal(reviewPrompt("cascade", [{ role: "user", content: "hi" }]), undefined); // nothing answered yet
});

const meta = parseMeta({
  auto: { tiers: [
    { id: "balance", type: "auto", status: { enabled: true } },
    { id: "hydrafusion", type: "fusion", status: { enabled: true } },
    { id: "hydrafusion-max", type: "fusion", status: { enabled: false } },
  ] },
  service_messages: [{ kind: "promotion", discount_percent: 30, applies_to: [{ id: "balance", type: "auto_tier" }, { id: "hydrafusion", type: "auto_tier" }], starts_at: "2026-10-28T00:00:00Z", ends_at: "2027-01-01T00:00:00Z" }],
  models: { data: [{ id: "gpt-6.1-sol", billing: { auto_discount: 0.1, token_prices: {
    batch_size: 1_000_000,
    default: { input_price: 200, output_price: 1000, cache_read_price: 10, cache_write_price: 250, max_prompt_tokens: 272000 },
    long_context: { input_price: 400, output_price: 1500, cache_read_price: 20, cache_write_price: 500, max_prompt_tokens: 922000 },
  } } }] },
}, NOW);

test("/meta: levels, the promotion, and the auto discount once it ends", () => {
  assert.deepEqual(meta.levels, { standard: true, high: true, max: false });
  assert.equal(discountOf(meta, "high", "gpt-6.1-sol", NOW), 0.3);
  assert.equal(discountOf(meta, "max", "gpt-6.1-sol", NOW), 0.1); // no promotion on Max here
  assert.equal(discountOf(meta, "high", "gpt-6.1-sol", Date.parse("2027-01-02T00:00:00Z")), 0.1);
  assert.deepEqual(parseMeta({ auto: { tiers: [{ id: "balance", type: "auto", status: { enabled: true } }] } }, NOW).levels, { standard: false, high: false, max: false });
});

test("a request is billed at /meta's prices, its long-context tier past the limit, less the discount", () => {
  const prices = meta.models.get("gpt-6.1-sol")!.prices!;
  // 100k cache reads at 10 credits/M = 1 credit = $0.01; 1k output at 1000 credits/M = $0.01.
  assert.equal(billedCost({ input: 0, output: 1000, cacheRead: 100_000, cacheWrite: 0 }, prices, 0).total.toFixed(4), "0.0200");
  assert.equal(billedCost({ input: 0, output: 1000, cacheRead: 100_000, cacheWrite: 0 }, prices, 0.3).total.toFixed(4), "0.0140");
  // 300k prompt tokens: every token at the long-context price.
  assert.equal(billedCost({ input: 0, output: 0, cacheRead: 300_000, cacheWrite: 0 }, prices, 0).cacheRead.toFixed(4), "0.0600");
});
