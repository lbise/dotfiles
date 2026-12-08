/**
 * Copilot Fusion's routing decisions, without I/O: what a level means, how GitHub's answers to
 * `POST /auto` and `POST /model/fusion` read, Standard's multi-turn cadence, and the phases a plan runs.
 *
 * The wire format and the cadence follow jgrumboe/pi-github-copilot-auto (MIT), which traced them
 * from Copilot's own clients. Phase names and labels are VS Code's (src/vs/platform/agentHost/node/
 * copilot/copilotFusionProgress.ts), so the chat reads as VS Code's Fusion does.
 */

export type Level = "standard" | "high" | "max";

/** Each level, its `/meta` tier id (Standard is Auto's `balance` tier with `fusion: true`), and its name. */
export const LEVELS: Record<Level, { tier: string; name: string }> = {
  standard: { tier: "balance", name: "Standard" },
  high: { tier: "hydrafusion", name: "High" },
  max: { tier: "hydrafusion-max", name: "Max" },
};

export const isLevel = (id: unknown): id is Level => typeof id === "string" && Object.hasOwn(LEVELS, id);

/** VS Code's phase kinds: how a step of a plan shows. */
export type Phase = "primary" | "draft" | "judge" | "critic" | "repair" | "revision";

export const PHASE_LABELS: Record<Phase, string> = {
  primary: "Main pass",
  draft: "First pass",
  judge: "Review pass",
  critic: "Critique pass",
  repair: "Fix-up pass",
  revision: "Revision pass",
};

/** GitHub's plan patterns, named as VS Code names them. */
export const PATTERN_NAMES: Record<string, string> = { solo: "Single", cascade: "Cascade", critique: "Critique" };

// ---- POST /auto (Standard) ----

export type Scores = Record<string, number>;

/** Server-side controls of the drift checks that keep an anchored model or escalate from it. */
export type Controls = {
  initialSkip: number;
  contextWindow: number;
  backoff: number;
  maxSkip: number;
  anchorSkip: number;
  escalateThreshold: number;
  sigma: Scores;
};

export type Route = {
  model: string;
  /** "Copilot Fusion selected GPT-6.1 Terra since the task has medium complexity." */
  reason?: string;
  token: string;
  /** Epoch ms. */
  expiresAt: number;
  scores?: Scores;
  controls?: Controls;
};

const SCORE_KEYS = ["code_gen", "debugging", "reasoning", "tool_use"];
/** Expiry margin: a token this close to its end is not used for another request. */
export const EXPIRY_MARGIN_MS = 60_000;

const int = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const scoresOf = (v: any): Scores | undefined =>
  v && typeof v === "object" && SCORE_KEYS.every((k) => typeof v[k] === "number" && Number.isFinite(v[k]))
    ? Object.fromEntries(SCORE_KEYS.map((k) => [k, v[k]]))
    : undefined;

/** A `POST /auto` answer, or undefined when it lacks a model, a token or a usable expiry. */
export function parseRoute(data: any, now: number): Route | undefined {
  const model = data?.selected_model?.id;
  const token = data?.session_token;
  const expiresAt = typeof data?.expires_at === "number" ? data.expires_at * 1000 : NaN;
  if (typeof model !== "string" || !model || typeof token !== "string" || !token || !(expiresAt > now + EXPIRY_MARGIN_MS)) return undefined;
  const scores = scoresOf(data.hydra_scores);
  const mt = data.multi_turn;
  const sigma = scoresOf(mt?.sigma);
  // Only the shapes seen from GitHub are interpreted; anything else anchors every turn.
  const controls =
    data.multi_turn_mode === "model_cards" && mt?.enabled === true && scores && sigma &&
    int(mt.initial_skip, 0, 64) && int(mt.context_window, 1, 50) && int(mt.max_skip, 0, 256) &&
    (mt.anchor_skip ?? 0) === 0 && int(mt.backoff_coefficient, 1, 8) && int(mt.escalate_threshold, 1, SCORE_KEYS.length)
      ? {
          initialSkip: mt.initial_skip,
          contextWindow: mt.context_window,
          backoff: mt.backoff_coefficient,
          maxSkip: mt.max_skip,
          anchorSkip: 0,
          escalateThreshold: mt.escalate_threshold,
          sigma,
        }
      : undefined;
  return {
    model,
    ...(typeof data.selection_reason === "string" && data.selection_reason && { reason: data.selection_reason }),
    token,
    expiresAt,
    ...(scores && { scores }),
    ...(controls && { controls }),
  };
}

/** Where a Standard conversation is in its cadence: user turns since the anchor, and when to check next. */
export type Cadence = { since: number; window: number; nextCheckAt: number; forceCheck: boolean; historyStart: number };

export function anchorCadence(route: Route, historyStart = 0): Cadence {
  const c = route.controls;
  return { since: 0, window: Math.min(c?.initialSkip ?? 0, c?.maxSkip ?? 0), nextCheckAt: (c?.anchorSkip ?? 0) + 1, forceCheck: false, historyStart };
}

export const routeUsable = (route: Route | undefined, now: number): route is Route => !!route && now < route.expiresAt - EXPIRY_MARGIN_MS;

/**
 * What a new user turn on Standard does: keep the anchored model inside the skip window, check for
 * drift once it ends, or anchor afresh when there is no usable anchor with drift controls.
 */
export function turnAction(anchor: Route | undefined, cadence: Cadence | undefined, now: number): "anchor" | "keep" | "check" {
  if (!routeUsable(anchor, now) || !anchor.controls || !anchor.scores || !cadence) return "anchor";
  return !cadence.forceCheck && cadence.since + 1 < cadence.nextCheckAt ? "keep" : "check";
}

/** Native drift prompts truncate each user message to this many characters. */
const DRIFT_MESSAGE_MAX = 1022;

/** The drift check's prompt: the last `context_window + 1` user messages since `historyStart`, each cut short. */
export function driftPrompt(history: string[], controls: Controls, historyStart: number): string {
  return history
    .slice(historyStart)
    .filter(Boolean)
    .slice(-(controls.contextWindow + 1))
    .map((text) => text.slice(0, DRIFT_MESSAGE_MAX))
    .join("\n\n");
}

/** Escalate when at least `escalate_threshold` capability scores rose above the anchor's by more than sigma. */
export function escalates(anchor: Route, drift: Route): boolean {
  const c = anchor.controls;
  if (!c || !anchor.scores || !drift.scores) return false;
  const rose = SCORE_KEYS.filter((k) => drift.scores![k] - anchor.scores![k] > c.sigma[k]).length;
  return rose >= c.escalateThreshold;
}

/** The cadence after a drift check kept the anchor: the window grows by the backoff. */
export function keptCadence(cadence: Cadence, controls: Controls): Cadence {
  const since = cadence.since + 1;
  return { since, window: Math.min(cadence.window * controls.backoff, controls.maxSkip), nextCheckAt: since + cadence.window + 1, forceCheck: false, historyStart: cadence.historyStart };
}

// ---- POST /model/fusion (High, Max) ----

export type Step = { role: string; model: string; effort?: string; phase: Phase };

export type Plan = {
  pattern: string;
  rule?: string;
  steps: Step[];
  token: string;
  expiresAt: number;
};

const EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);
export const PLAN_VERSION = "2";

/** The phase each role plays, per pattern. Unknown pairs are null: the plan's shape is unknown. */
function phaseOf(pattern: string, role: string, index: number): Phase | null {
  if (pattern === "solo") return index === 0 && role === "generation" ? "primary" : null;
  const roles: Record<string, [string, Phase][]> = {
    cascade: [["draft", "primary"], ["escalation", "judge"], ["repair", "repair"]],
    critique: [["draft", "draft"], ["critic", "critic"], ["revision", "revision"]],
  };
  const expected = roles[pattern]?.[index];
  return expected && expected[0] === role ? expected[1] : null;
}

/** A `POST /model/fusion` answer for `mode`, or undefined when it is not one GitHub was seen to send. */
export function parsePlan(data: any, mode: string, now: number): Plan | undefined {
  if (data?.fusion_mode !== mode || data.plan_version !== PLAN_VERSION || typeof data.fusion_pattern !== "string") return undefined;
  if (!Array.isArray(data.steps) || !data.steps.length || data.steps.length > 3) return undefined;
  const steps: Step[] = [];
  for (const [i, s] of data.steps.entries()) {
    const phase = phaseOf(data.fusion_pattern, s?.role, i);
    if (!phase || typeof s.model_id !== "string" || !s.model_id) return undefined;
    const effort = s.reasoning_effort ?? undefined;
    if (effort !== undefined && !EFFORTS.has(effort)) return undefined;
    steps.push({ role: s.role, model: s.model_id, phase, ...(effort && { effort }) });
  }
  const token = data.session?.token;
  const expiresAt = typeof data.session?.expires_at === "number" ? data.session.expires_at * 1000 : NaN;
  if (typeof token !== "string" || !token || !(expiresAt > now + EXPIRY_MARGIN_MS)) return undefined;
  return { pattern: data.fusion_pattern, ...(typeof data.matched_rule === "string" && { rule: data.matched_rule }), steps, token, expiresAt };
}

/** A multi-step plan's review step and the fix that runs when the review asks for changes. */
export const reviewStep = (plan: Plan): Step | undefined => plan.steps[1];
export const fixStep = (plan: Plan): Step | undefined => plan.steps[2];

/** Steps without an effort ran at medium natively. */
export const DEFAULT_EFFORT = "medium";
