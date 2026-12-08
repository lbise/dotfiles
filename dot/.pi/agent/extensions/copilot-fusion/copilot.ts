/**
 * Copilot's (undocumented) Fusion endpoints, and pricing a request as GitHub bills it.
 *
 * - `GET /meta` (API 2026-09-21): which Fusion levels the account has, each model's token prices
 *   (a default price up to `max_prompt_tokens`, a long-context price above it) and promotions such
 *   as fusion-launch-2026 (30% off the Fusion tiers until 2027-01-01).
 * - `POST /auto` (API 2026-08-01) with `fusion: true`: Standard's route, a model and a session token.
 * - `POST /model/fusion`: High and Max, a plan of steps (model and effort each) and a session token.
 *
 * Chat requests send the session token as `Copilot-Session-Token`, which bills them as Fusion.
 */

import type { Level } from "./routing.ts";
import { LEVELS } from "./routing.ts";

export const API_VERSION = "2026-08-01";
const META_API_VERSION = "2026-09-21";
const TIMEOUT_MS = 15_000;
const META_TTL_MS = 60 * 60 * 1000;

/** Copilot's router answers only VS Code's first-party identity (a third-party one gets a 404). */
const CLIENT_HEADERS = {
  "User-Agent": "GitHubCopilotChat/0.67.0",
  "Editor-Version": "vscode/1.139.0",
  "Editor-Plugin-Version": "copilot-chat/0.67.0",
  "Copilot-Integration-Id": "vscode-chat",
};

export type Auth = { token: string; baseUrl: string };

/** The API host a Copilot token is for: its `proxy-ep`, else the given fallback. */
export function baseUrlOf(token: string, fallback: string): string {
  const ep = /proxy-ep=([^;]+)/.exec(token)?.[1];
  return ep ? `https://${ep.replace(/^proxy\./, "api.")}` : fallback;
}

type Fetch = typeof fetch;

async function call(fetchFn: Fetch, auth: Auth, path: string, body?: unknown, version = API_VERSION, signal?: AbortSignal): Promise<any> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetchFn(`${auth.baseUrl}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...CLIENT_HEADERS, Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json", Accept: "application/json", "X-GitHub-Api-Version": version },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  // Status only: an authenticated body can hold tokens.
  if (!res.ok) throw new Error(`Copilot ${path} answered HTTP ${res.status}`);
  return res.json();
}

export const postAuto = (fetchFn: Fetch, auth: Auth, body: Record<string, unknown>, signal?: AbortSignal) => call(fetchFn, auth, "/auto", body, API_VERSION, signal);
export const postPlan = (fetchFn: Fetch, auth: Auth, body: Record<string, unknown>, signal?: AbortSignal) => call(fetchFn, auth, "/model/fusion", body, API_VERSION, signal);

// ---- /meta ----

type PriceSet = { input_price: number; output_price: number; cache_read_price: number; cache_write_price: number; max_prompt_tokens?: number };
export type Prices = { batch: number; default: PriceSet; long?: PriceSet };

export type Meta = {
  /** Levels the account may use. */
  levels: Record<Level, boolean>;
  /** Fraction off each Fusion tier now (the promotion when one runs, else the model's Auto discount). */
  promotions: Array<{ tiers: string[]; fraction: number; startsAt: number; endsAt: number }>;
  models: Map<string, { prices?: Prices; autoDiscount: number }>;
  at: number;
};

export function parseMeta(data: any, now: number): Meta {
  const tiers: any[] = Array.isArray(data?.auto?.tiers) ? data.auto.tiers : [];
  const enabled = (id: string) => tiers.some((t) => t?.id === id && t.status?.enabled === true);
  // Standard is Auto's balance tier; it only counts as Fusion when the account has a Fusion tier at all.
  const fusion = tiers.some((t) => t?.type === "fusion");
  const levels = {
    standard: fusion && enabled(LEVELS.standard.tier),
    high: enabled(LEVELS.high.tier),
    max: enabled(LEVELS.max.tier),
  };
  const promotions = (Array.isArray(data?.service_messages) ? data.service_messages : [])
    .filter((m: any) => m?.kind === "promotion" && typeof m.discount_percent === "number" && Array.isArray(m.applies_to))
    .map((m: any) => ({
      tiers: m.applies_to.filter((a: any) => a?.type === "auto_tier").map((a: any) => a.id),
      fraction: m.discount_percent / 100,
      startsAt: Date.parse(m.starts_at ?? "") || 0,
      endsAt: Date.parse(m.ends_at ?? "") || Infinity,
    }));
  const models = new Map<string, { prices?: Prices; autoDiscount: number }>();
  for (const m of Array.isArray(data?.models?.data) ? data.models.data : []) {
    const tp = m?.billing?.token_prices;
    const prices = tp?.default && typeof tp.default.input_price === "number"
      ? { batch: tp.batch_size || 1_000_000, default: tp.default, ...(tp.long_context && { long: tp.long_context }) }
      : undefined;
    if (typeof m?.id === "string") models.set(m.id, { ...(prices && { prices }), autoDiscount: typeof m.billing?.auto_discount === "number" ? m.billing.auto_discount : 0 });
  }
  return { levels, promotions, models, at: now };
}

/** The fraction GitHub takes off `model`'s price on `level` at `now`. */
export function discountOf(meta: Meta, level: Level, model: string, now: number): number {
  const promo = meta.promotions.find((p) => p.tiers.includes(LEVELS[level].tier) && p.startsAt <= now && now < p.endsAt);
  return promo ? promo.fraction : (meta.models.get(model)?.autoDiscount ?? 0);
}

export type Cost = { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * What GitHub bills for `usage`: /meta prices are in credits (1 credit = $0.01) per `batch_size`
 * tokens, the long-context set past the default's `max_prompt_tokens`, less `discount`.
 */
export function billedCost(usage: Tokens, prices: Prices, discount: number): Cost {
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
  const set = prices.long && prices.default.max_prompt_tokens && prompt > prices.default.max_prompt_tokens ? prices.long : prices.default;
  const usd = (tokens: number, credits: number) => (tokens * credits * (1 - discount)) / 100 / prices.batch;
  const cost = {
    input: usd(usage.input, set.input_price),
    output: usd(usage.output, set.output_price),
    cacheRead: usd(usage.cacheRead, set.cache_read_price),
    cacheWrite: usd(usage.cacheWrite, set.cache_write_price),
  };
  return { ...cost, total: cost.input + cost.output + cost.cacheRead + cost.cacheWrite };
}

/** `/meta`, fetched once an hour per process: it changes when the account's entitlement or promotions do. */
export function metaCache(fetchFn: Fetch) {
  let meta: Meta | undefined;
  let inflight: Promise<Meta> | undefined;
  return async (auth: Auth): Promise<Meta> => {
    if (meta && Date.now() - meta.at < META_TTL_MS) return meta;
    inflight ??= call(fetchFn, auth, "/meta", undefined, META_API_VERSION)
      .then((data) => (meta = parseMeta(data, Date.now())))
      .finally(() => (inflight = undefined));
    return inflight;
  };
}
