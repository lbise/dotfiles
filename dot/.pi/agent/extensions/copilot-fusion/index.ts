/**
 * Copilot Fusion as Pi virtual models: github-copilot/fusion-standard, /fusion-high, /fusion-max.
 *
 * Pi keeps its own agent loop and tools; `route()` picks the model GitHub's router chose for each
 * request, and every request carries the Fusion session token, which bills it as Fusion (30% off
 * during the fusion-launch-2026 promotion):
 *
 * - Standard: `POST /auto` anchors a model for the conversation; later user turns keep it inside the
 *   server's skip window and run drift checks after it, moving to another model only when the task
 *   got harder (Copilot's own multi-turn cadence, which also keeps the prompt cache).
 * - High and Max: `POST /model/fusion` plans each user turn: one step (Single), or a draft followed
 *   by a review that, when it asks for changes, runs a fix step (Cascade: judge then repair;
 *   Critique: critic then revision). The draft and the fix are ordinary Pi turns with tools; the
 *   review is one tool-less request at the settle boundary.
 *
 * Pi records the model that answered on each reply (virtual models), so the transcript, Pi's footer
 * and `/session` name it. On top of that:
 * - each reply is priced as GitHub bills it (`/meta` prices, long-context tier, discount) and tagged
 *   `fusion` { level, model, phase, effort?, pattern? };
 * - custom entries "copilot-fusion" are the cards: a Standard route or escalation, a High/Max plan, a review;
 * - the review's usage is a usage entry, so session totals hold every request;
 * - pi.events "copilot-fusion:phase" announces a review while it runs (the chat shows it as a step).
 *
 * Routing state, session tokens included, lives in memory: after a reload the next request routes afresh.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

import { API_VERSION, baseUrlOf, billedCost, discountOf, metaCache, postAuto, postPlan, type Auth } from "./copilot.ts";
import { fixMessage, parseVerdict, REVIEW_SYSTEM_PROMPT, reviewPrompt, type Verdict } from "./review.ts";
import {
  anchorCadence, DEFAULT_EFFORT, driftPrompt, escalates, EXPIRY_MARGIN_MS, fixStep, isLevel, keptCadence, LEVELS, parsePlan,
  parseRoute, PATTERN_NAMES, PHASE_LABELS, PLAN_VERSION, reviewStep, routeUsable, turnAction,
  type Cadence, type Level, type Phase, type Plan, type Route, type Step,
} from "./routing.ts";

export const PROVIDER = "github-copilot";
export const ID_PREFIX = "fusion-";
export const ENTRY = "copilot-fusion";
export const FEEDBACK = "copilot-fusion-feedback";
export const PHASE_EVENT = "copilot-fusion:phase";
const REVIEW_TIMEOUT_MS = 180_000;
/** Router prompt cap for requests that are not a user turn (summaries). */
const AUX_PROMPT_MAX = 16_000;
const HISTORY_MAX = 64;

export type FusionTag = { level: Level; model: string; phase: Phase; effort?: string; pattern?: string };

export type Card =
  | { kind: "route"; level: "standard"; model: string; reason?: string; decision: "anchor" | "escalated"; from?: string }
  | { kind: "plan"; level: Level; pattern: string; rule?: string; steps: Array<{ role: string; phase: Phase; model: string; effort?: string }> }
  | {
      kind: "review"; level: Level; pattern: string; phase: Phase; model: string; effort?: string; durationMs: number; usd: number;
      verdict?: Verdict; error?: string; fix?: { phase: Phase; model: string };
    };

/** What the current request runs on, with the token that bills it. */
type Exec = { model: string; token: string; expiresAt: number; tag: FusionTag };

type Conv = {
  /** User messages so far (the drift checks read them). */
  history: string[];
  /** The model requests go to until the next routing decision. */
  exec?: Exec;
  route?: Route;
  cadence?: Cadence;
  plan?: Plan;
  /** High/Max: where the plan of the current turn is. */
  stage?: "draft" | "review-due" | "fix" | "done";
  previous?: { model_id: string; reasoning_effort?: string };
};

const levelOf = (model: { provider?: string; id?: string } | undefined): Level | undefined => {
  const id = model?.provider === PROVIDER && model.id?.startsWith(ID_PREFIX) ? model.id.slice(ID_PREFIX.length) : undefined;
  return isLevel(id) ? id : undefined;
};

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.filter((c) => c?.type === "text").map((c) => c.text ?? "").join("\n").trim() : "";

/** One line per card, for Pi's terminal; the chat draws its own. */
export function cardLine(card: Card): string {
  const name = `Fusion ${LEVELS[card.level].name}`;
  if (card.kind === "route") {
    return card.decision === "escalated"
      ? `${name}: moved from ${card.from} to ${card.model}, the task got harder`
      : `${name} → ${card.model}${card.reason ? `. ${card.reason}` : ""}`;
  }
  if (card.kind === "plan") {
    return `${name}: ${PATTERN_NAMES[card.pattern] ?? card.pattern} workflow · ${card.steps.map((s) => `${PHASE_LABELS[s.phase]} ${s.model}${s.effort ? ` (${s.effort})` : ""}`).join(" → ")}`;
  }
  const head = `${name}: ${PHASE_LABELS[card.phase]} by ${card.model}`;
  if (card.error) return `${head} failed (${card.error}); the answer stands`;
  const v = card.verdict;
  if (!v) return `${head} gave no verdict; the answer stands`;
  const score = v.score !== undefined ? `, ${v.score}/5` : "";
  return v.assessment === "approve"
    ? `${head}: approved${score}`
    : `${head}: changes requested${score}${card.fix ? `; ${PHASE_LABELS[card.fix.phase]} by ${card.fix.model}` : ""}. ${v.feedback}`;
}

export default function (pi: ExtensionAPI, fetchFn: typeof fetch = fetch) {
  const meta = metaCache(fetchFn);
  const convs = new Map<string, Conv>();
  /** The token of the request `route()` just chose, for its headers. */
  let pendingToken: string | undefined;

  const convOf = (ctx: ExtensionContext) => {
    const sid = ctx.sessionManager.getSessionId();
    let conv = convs.get(sid);
    if (!conv) convs.set(sid, (conv = { history: [] }));
    return conv;
  };

  async function authOf(ctx: ExtensionContext): Promise<Auth> {
    const token = await ctx.modelRegistry.getApiKeyForProvider(PROVIDER);
    if (!token) throw new Error("GitHub Copilot is not logged in: run /login");
    return { token, baseUrl: baseUrlOf(token, ctx.modelRegistry.find(PROVIDER, "gpt-6-luna")?.baseUrl ?? "https://api.githubcopilot.com") };
  }

  function physical(ctx: ExtensionContext, id: string) {
    const model = ctx.modelRegistry.find(PROVIDER, id);
    if (!model) throw new Error(`Copilot Fusion picked ${id}, which Pi's model catalog does not list yet: run pi update`);
    return model;
  }

  const autoBody = (prompt: string, multiTurn: Record<string, unknown>, image: boolean) =>
    ({ prompt, tier: LEVELS.standard.tier, fusion: true, has_image: image, hydra_rl_multi_turn: {}, multi_turn: multiTurn });

  async function anchor(auth: Auth, prompt: string, image: boolean, signal?: AbortSignal): Promise<Route> {
    const route = parseRoute(await postAuto(fetchFn, auth, autoBody(prompt, { routing_intent: "anchor", turns_since_anchor: 0 }, image), signal), Date.now());
    if (!route) throw new Error("Copilot Fusion answered POST /auto without a usable route");
    return route;
  }

  const routeExec = (route: Route): Exec => ({ model: route.model, token: route.token, expiresAt: route.expiresAt, tag: { level: "standard", model: route.model, phase: "primary" } });
  const stepExec = (level: Level, plan: Plan, step: Step): Exec =>
    ({ model: step.model, token: plan.token, expiresAt: plan.expiresAt, tag: { level, model: step.model, phase: step.phase, effort: step.effort ?? DEFAULT_EFFORT, pattern: plan.pattern } });

  /** Standard, new user turn: Copilot's multi-turn cadence (anchor, keep, or drift check). */
  async function standardTurn(conv: Conv, auth: Auth, image: boolean, signal?: AbortSignal): Promise<Exec> {
    const action = turnAction(conv.route, conv.cadence, Date.now());
    const prompt = conv.history.at(-1) ?? "";
    if (action === "keep") {
      conv.cadence = { ...conv.cadence!, since: conv.cadence!.since + 1 };
    } else if (action === "check") {
      const route = conv.route!;
      const cadence = conv.cadence!;
      const since = cadence.since + 1;
      const drift = await postAuto(fetchFn, auth, autoBody(driftPrompt(conv.history, route.controls!, cadence.historyStart), {
        routing_intent: "drift_check", turns_since_anchor: since, current_skip_window: cadence.window, anchor_cap_vector: route.scores,
      }, image), signal).then((data) => parseRoute(data, Date.now()), () => undefined);
      if (!drift) {
        conv.cadence = { ...cadence, since, nextCheckAt: since + 1 }; // retry on the next turn
      } else if (escalates(route, drift)) {
        conv.route = drift;
        conv.cadence = anchorCadence(drift, conv.history.length - 1);
        pi.appendEntry<Card>(ENTRY, { kind: "route", level: "standard", model: drift.model, ...(drift.reason && { reason: drift.reason }), decision: "escalated", from: route.model });
      } else {
        conv.cadence = keptCadence(cadence, route.controls!);
      }
    } else {
      const route = await anchor(auth, prompt, image, signal);
      conv.route = route;
      conv.cadence = anchorCadence(route, conv.history.length - 1);
      pi.appendEntry<Card>(ENTRY, { kind: "route", level: "standard", model: route.model, ...(route.reason && { reason: route.reason }), decision: "anchor" });
    }
    return routeExec(conv.route!);
  }

  /** High and Max, new user turn: a new plan; its first step drafts. */
  async function plannedTurn(level: Level, conv: Conv, auth: Auth, signal?: AbortSignal): Promise<Exec> {
    const mode = LEVELS[level].tier;
    const plan = parsePlan(await postPlan(fetchFn, auth, {
      prompt: conv.history.at(-1) ?? "", fusion_mode: mode, plan_version: PLAN_VERSION, ...(conv.previous && { previous_turn: conv.previous }),
    }, signal), mode, Date.now());
    if (!plan) throw new Error(`Copilot Fusion ${LEVELS[level].name} answered POST /model/fusion with a plan of an unknown shape`);
    conv.plan = plan;
    conv.stage = plan.steps.length > 1 ? "draft" : "done";
    pi.appendEntry<Card>(ENTRY, {
      kind: "plan", level, pattern: plan.pattern, ...(plan.rule && { rule: plan.rule }),
      steps: plan.steps.map((s) => ({ role: s.role, phase: s.phase, model: s.model, ...(s.effort && { effort: s.effort }) })),
    });
    return stepExec(level, plan, plan.steps[0]);
  }

  async function route(request: any, ctx: ExtensionContext) {
    const level = levelOf(request.model)!;
    const conv = convOf(ctx);
    const auth = await authOf(ctx);
    const m = await meta(auth);
    if (!m.levels[level]) throw new Error(`Copilot Fusion ${LEVELS[level].name} is not enabled for this account (GET /meta)`);
    const now = Date.now();
    const lastUser = [...request.messages].reverse().find((msg: any) => msg?.role === "user");
    const image = Array.isArray(lastUser?.content) && lastUser.content.some((c: any) => c?.type === "image");
    const usable = (exec: Exec | undefined): exec is Exec => !!exec && now < exec.expiresAt - EXPIRY_MARGIN_MS;
    // Another level's route does not carry over.
    if (conv.exec && conv.exec.tag.level !== level) conv.exec = undefined;

    let exec: Exec;
    let thinking = request.thinkingLevel;
    if (request.reason === "direct") {
      // Summaries and the like: the current model at medium effort, else a one-off Standard route.
      exec = usable(conv.exec) ? conv.exec : routeExec(await anchor(auth, textOf(lastUser?.content).slice(-AUX_PROMPT_MAX), image, request.signal));
      pendingToken = exec.token;
      return { model: physical(ctx, exec.model), thinkingLevel: "medium" };
    }
    if (request.reason === "user" || !usable(conv.exec)) {
      if (request.reason === "user") conv.history = [...conv.history, textOf(lastUser?.content)].slice(-HISTORY_MAX);
      else if (!conv.history.length) conv.history = [textOf(lastUser?.content)];
      exec = level === "standard" ? await standardTurn(conv, auth, image, request.signal) : await plannedTurn(level, conv, auth, request.signal);
    } else if (conv.stage === "fix" && conv.plan && fixStep(conv.plan)) {
      // The run continues on the plan's fix step after the review asked for changes.
      exec = stepExec(level, conv.plan, fixStep(conv.plan)!);
      conv.stage = "done";
    } else {
      exec = conv.exec; // tool follow-ups and retries stay on the turn's model: its cache and thinking signatures
    }
    conv.exec = exec;
    pendingToken = exec.token;
    if (exec.tag.effort) thinking = exec.tag.effort; // a plan step fixes its effort
    return { model: physical(ctx, exec.model), thinkingLevel: thinking };
  }

  for (const level of Object.keys(LEVELS) as Level[]) {
    pi.registerVirtualModel({
      provider: PROVIDER,
      id: `${ID_PREFIX}${level}`,
      name: `Copilot Fusion ${LEVELS[level].name}`,
      // Standard passes the selected level on; High and Max take the plan's effort for each step.
      thinkingLevels: level === "standard" ? ["low", "medium", "high"] : ["medium"],
      contextWindow: 400_000,
      maxTokens: 64_000,
      route: route as any,
    });
  }

  pi.on("before_provider_headers", (event) => {
    if (!pendingToken) return;
    event.headers["Copilot-Session-Token"] = pendingToken;
    event.headers["X-GitHub-Api-Version"] = API_VERSION;
    pendingToken = undefined;
  });

  // Each reply: GitHub's price (discount, long-context tier) and which Fusion step wrote it.
  pi.on("message_end", async (event, ctx) => {
    const message: any = event.message;
    const level = levelOf(ctx.model);
    const exec = convs.get(ctx.sessionManager.getSessionId())?.exec;
    if (message?.role !== "assistant" || !level || !exec || message.provider !== PROVIDER || message.model !== exec.model) return;
    let usage = message.usage;
    try {
      const m = await meta(await authOf(ctx));
      const prices = m.models.get(exec.model)?.prices;
      if (prices && usage) usage = { ...usage, cost: billedCost(usage, prices, discountOf(m, level, exec.model, Date.now())) };
    } catch {
      // Pi's own price stands.
    }
    return { message: { ...message, usage, fusion: exec.tag } };
  });

  /** The review step of a finished draft; returns the card and, when changes were asked for, the fix message. */
  async function review(level: Level, conv: Conv, messages: any[], ctx: ExtensionContext): Promise<{ card: Card; fix?: string } | undefined> {
    const plan = conv.plan!;
    const step = reviewStep(plan);
    const prompt = step && reviewPrompt(plan.pattern, messages);
    if (!step || !prompt) return undefined;
    const effort = step.effort ?? DEFAULT_EFFORT;
    const startedAt = Date.now();
    const id = `fusion-review-${startedAt}`;
    const label = PHASE_LABELS[step.phase];
    pi.events.emit(PHASE_EVENT, { id, label, model: step.model, startedAt, endedAt: null });
    ctx.ui.setWorkingMessage(`Copilot Fusion ${label.toLowerCase()} by ${step.model}…`);
    let verdict: Verdict | undefined;
    let error: string | undefined;
    let usd = 0;
    try {
      const auth = await authOf(ctx);
      const m = await meta(auth);
      const prices = m.models.get(step.model)?.prices;
      const timeout = AbortSignal.timeout(REVIEW_TIMEOUT_MS);
      const inner = ctx.modelRegistry.streamSimple(physical(ctx, step.model), {
        systemPrompt: REVIEW_SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt, timestamp: Date.now() }],
      } as any, {
        reasoning: effort,
        maxRetries: 1,
        signal: ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout,
        headers: { "Copilot-Session-Token": plan.token, "X-GitHub-Api-Version": API_VERSION },
      } as any);
      for await (const event of inner as AsyncIterable<any>) {
        if (event.type === "error") throw new Error(event.error?.errorMessage || "the request failed");
        if (event.type !== "done") continue;
        const usage = prices ? { ...event.message.usage, cost: billedCost(event.message.usage, prices, discountOf(m, level, step.model, Date.now())) } : event.message.usage;
        usd = usage?.cost?.total ?? 0;
        pi.appendUsage({ kind: "fusion-review", provider: PROVIDER, model: step.model, usage, note: `Fusion ${LEVELS[level].name} ${label}` });
        verdict = parseVerdict(textOf(event.message.content));
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      pi.events.emit(PHASE_EVENT, { id, label, model: step.model, startedAt, endedAt: Date.now(), ok: !error });
      ctx.ui.setWorkingMessage();
    }
    const fix = fixStep(plan);
    const runFix = verdict?.assessment === "revise" && !!fix && Date.now() < plan.expiresAt - EXPIRY_MARGIN_MS;
    const card: Card = {
      kind: "review", level, pattern: plan.pattern, phase: step.phase, model: step.model, effort, durationMs: Date.now() - startedAt, usd,
      ...(verdict && { verdict }), ...(error && { error }), ...(runFix && { fix: { phase: fix!.phase, model: fix!.model } }),
    };
    return { card, ...(runFix && { fix: fixMessage(PATTERN_NAMES[plan.pattern] ?? plan.pattern, step.model, verdict!) }) };
  }

  pi.registerEntryRenderer<Card>(ENTRY, (entry, _options, theme) => new Text(theme.fg("muted", cardLine(entry.data as Card)), 1, 0));

  // Copilot checks for drift on the first turn after a compaction.
  pi.on("session_compact", (_event, ctx) => {
    const conv = convs.get(ctx.sessionManager.getSessionId());
    if (conv?.cadence) conv.cadence = { ...conv.cadence, forceCheck: true };
  });

  // Another branch holds other user messages and another turn: route afresh.
  pi.on("session_tree", (_event, ctx) => void convs.delete(ctx.sessionManager.getSessionId()));

  pi.on("agent_before_settle", async (event, ctx) => {
    const level = levelOf(ctx.model);
    const conv = convs.get(ctx.sessionManager.getSessionId());
    if (!level || level === "standard" || !conv?.plan || !conv.exec) return;
    conv.previous = { model_id: conv.exec.model, ...(conv.exec.tag.effort && { reasoning_effort: conv.exec.tag.effort }) };
    if (conv.stage !== "draft") return;
    conv.stage = "done";
    if (event.outcome !== "completed") return;
    const result = await review(level, conv, event.context.contextMessages as any[], ctx);
    if (!result) return;
    const entries = [...event.entries, { type: "custom" as const, customType: ENTRY, data: result.card }];
    if (!result.fix) return { entries };
    conv.stage = "fix";
    entries.push({ type: "custom_message", customType: FEEDBACK, content: result.fix, display: false } as any);
    return { entries, continue: true };
  });
}
