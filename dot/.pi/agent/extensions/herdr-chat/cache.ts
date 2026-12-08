/**
 * Whether the provider's prompt cache still holds the session's context, and what the next prompt
 * costs when it does not: the whole context sent again at the full price.
 *
 * A model's cache lives `promptCache.short` seconds after the last request that used it (a reply
 * or one of Pi's cache-warming refreshes). A model the session has not used yet has no cache at all.
 */

type PricedModel = {
  provider: string;
  id: string;
  promptCache?: { short?: number };
  cost?: { input?: number; cacheWrite?: number };
};

/** Below this, a cold cache is not worth a mention (the model picker's re-bill). */
export const MIN_REBILL_USD = 0.1;
/** Below this, a cold cache is not worth the card over the reply box (state.json's `cache`). */
export const WARN_REBILL_USD = 1;

export type ColdCache = { reason: "idle" | "model"; tokens: number; usd: number; since: number | null };

export const modelKey = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;

/** USD to send `tokens` of context to `model` with nothing cached: cache-write price where it caches, else input price. */
export function rebillUsd(model: PricedModel, tokens: number): number {
  const price = (model.promptCache ? model.cost?.cacheWrite : model.cost?.input) ?? model.cost?.input ?? 0;
  return Math.round((tokens * price) / 100) / 1e4; // price per million tokens; to 1/100 of a cent
}

/**
 * The re-bill the next prompt on `model` costs, or null when its cache is warm, unknown or the cost is below `min`.
 * @param lastUsed Model key -> epoch ms of its last request in this session.
 */
export function coldCache(model: PricedModel | undefined, tokens: number | null, lastUsed: Map<string, number>, now: number, min = MIN_REBILL_USD): ColdCache | null {
  if (!model || !tokens || !lastUsed.size) return null; // nothing sent yet: nothing to lose
  const since = lastUsed.get(modelKey(model));
  const ttl = model.promptCache?.short;
  let reason: ColdCache["reason"];
  if (since === undefined) reason = "model";
  else if (ttl && now - since > ttl * 1000) reason = "idle";
  else return null;
  const usd = rebillUsd(model, tokens);
  return usd >= min ? { reason, tokens, usd, since: since ?? null } : null;
}

/** Each model's last reply in the session entries. */
export function lastReplies(entries: any[]): Map<string, number> {
  const last = new Map<string, number>();
  for (const entry of entries) {
    const m = entry?.type === "message" ? entry.message : null;
    if (m?.role !== "assistant" || typeof m.provider !== "string" || typeof m.model !== "string" || typeof m.timestamp !== "number") continue;
    const key = modelKey({ provider: m.provider, id: m.model });
    last.set(key, Math.max(last.get(key) ?? 0, m.timestamp));
  }
  return last;
}
