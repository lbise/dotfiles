# Copilot caching and the cost of very long conversations

Verified against official documentation on **2026-12-08**. Research notes for the colleague-facing HTML report; not a quote or invoice forecast.

## Bottom line

**Caching makes repeated context cheaper, not free—and it is not permanent memory.** With token-billed Copilot, repeatedly sending 800,000 tokens can consume substantial credits even when most tokens are cache hits. Idle gaps, changed prefixes, cache writes, new tool output, generated answers, and model-specific long-context pricing add to the cost. The relevant unit is **each model interaction**, not each day, chat tab, or human message. [G1][O1][A1]

## What is documented, versus locally observed

| Claim | Evidence and scope |
| --- | --- |
| **1 GitHub AI credit = $0.01 USD.** | Explicitly confirmed by GitHub. Prices are per million tokens, with separate input, cached-input, output and, for applicable models, cache-write rates. [G1] |
| Token billing is not a flat price per question. | GitHub says interaction cost depends on model and tokens consumed. Included allowances and additional-usage controls depend on the plan. Existing annual Pro/Pro+ plans on legacy request-based billing are a separate case. Do not mix premium-request multipliers with AI-credit accounting. [G1] |
| A long-context premium can apply. | GitHub publishes default/long-context rows and input-token thresholds for applicable models. Several listed GPT models have **272K** thresholds; others differ. Some models have no long-context tier. This is not a universal “all models get expensive above 272K” rule. [G1] |
| Our `/meta` response exposed a GPT threshold of **272,000** tokens. | **Observed undocumented endpoint behavior**, represented by local integration/tests. The public pricing table independently documents 272K for several GPT models today; the endpoint schema, exact model mapping and selection implementation remain undocumented. [L1][L2][G1] |
| Our `/meta` observation advertised **30% off Fusion until 2027-01-01**. | **Observed undocumented promotion, not a public contractual guarantee.** Local code comments describe `fusion-launch-2026`; a test fixture ends at `2027-01-01T00:00:00Z`. Its fixture applies to selected tiers, not automatically every tier/account/model. Recheck live eligibility and dates; do not extend the promotion indefinitely or stack it with Auto discounts without evidence. [L1][L2] |

**Important distinction:** Local tests demonstrate our interpretation, not an independent record of GitHub invoices or proof that a promotion remains active. No authenticated endpoint was queried for this research, and no credentials or raw authenticated responses are included.

## How prompt caching actually helps

Prompt caching reuses computation for an eligible **matching prefix** of the input. It is not a saved answer, does not remove that input from the conversation, and does not make newly generated output free. Stable instructions/reference material belong early; changing questions, timestamps and other dynamic material belong after the reusable prefix. Changes early in the prompt can prevent reuse of subsequent content. Provider/model minimum lengths, breakpoint rules and routing also matter. [O1][A1]

For an 800K-token request with 780K cache reads and 20K new input, price **both** classes, plus output and any separately billed writes. Do not price only the 20K new tokens. Conversely, do not charge all 800K again at the uncached-input rate if the usage reports cache hits. [G1][O1][A1]

### Cache lifetime: practical caveats

These are **direct-provider API rules**, not a promise that Copilot exposes the same settings or uses the same TTL. GitHub's pricing table establishes Copilot's token rates, but the inspected GitHub pages do not establish its exact cache retention/routing contract. [G1][G2]

| Provider documentation | Current documented behavior | Practical implication |
| --- | --- | --- |
| **OpenAI, GPT-5.6 and later** | Default cache-write lifetime is **30 minutes**; Responses API can request a **12-hour minimum** at a higher write rate. A 30-minute read refreshes coverage to at least 30 minutes from that read, but does **not** restart a 12-hour clock. Lifetime governs cache-read pricing eligibility, not guaranteed lower latency on every request. [O1] | Do not assume either the older 5-minute rule or an all-day free cache applies to newer models. Longer retention can cost more to establish. |
| **OpenAI, earlier models** | `in_memory` entries typically last **5–10 minutes of inactivity, up to one hour**. Extended `24h` retention typically keeps entries available around **30 minutes**, with retention up to **24 hours**; support/defaults depend on model and organization policy. Routing to a machine holding the entry matters. [O1] | “Up to 24h” is not a guaranteed overnight hit. Check the actual model, setting and observed usage. |
| **Anthropic** | Default **5-minute** cache lifetime; optional **1-hour** lifetime at a higher write rate. Reuse refreshes the cache without an additional write charge, but the read itself is still billed. Direct-API write rates are 1.25× base input for 5 minutes and 2× for 1 hour; read multipliers vary by model. Matching segments must be identical. [A1] | A lunch break can exceed the default TTL; overnight exceeds both documented durations. Re-establishing the cache can cost more than ordinary input. Do not substitute these API rates for GitHub's Copilot rate card. |

**Leaving a chat open is not documented as keeping its cache warm.** Saving a transcript is not saving a live inference cache. After an idle gap, budget for a cold request unless actual usage proves reuse. Artificial keep-alive requests also cost tokens and are not a free solution. [O1][A1; inference from the lifetime and pricing rules]

## Why 800K context used repeatedly over days is expensive

1. **Every interaction can resend a large history.** If the client sends 800K input tokens for each of 100 model calls, that is **80 million input-token presentations**, not 800K tokens purchased once. This is arithmetic conditional on what the client actually sends; compaction/truncation can change it.
2. **Warm reads still accumulate.** Even a high cache-hit percentage leaves hundreds of thousands of billable cached tokens per call. Cache-hit percentage alone is not a spending limit. [G1]
3. **Cold starts recur.** Overnight or other long gaps can exceed cache lifetime. A cache miss or expired prefix requires fresh processing and possibly a separately priced cache write. [O1][A1]
4. **Long-context tier selection may amplify the whole request.** For affected models, consult the published long-context row. Our local calculator selects that row from total prompt tokens (`input + cacheRead + cacheWrite`) and applies its rates to each token class; it does **not** apply the premium only to tokens above the threshold. This is local implementation evidence, not proof of GitHub's undocumented endpoint accounting. [G1][L1]
5. **Agent work adds calls and output.** In this repository the Fusion integration can perform routing/planning, execution and review steps. A user turn need not equal one paid model response; count actual model calls and usage. [L3]
6. **Growing conversations add fresh material.** New messages and tool results need input/write processing on subsequent calls; answers incur output charges. Caching the old prefix does not pay for these once and forever. [G1][O1][A1]

A large *allowed context window* is not itself proof that 800K tokens were sent or billed. Use reported input/cache/write/output usage, not the model's advertised maximum or the visible chat length. GitHub recommends regular context/reasoning by default and extended settings only when needed. [G2]

## Short numerical illustration — hypothetical, not model prices

Assume **800K input tokens per call**, 100 calls per day for five days (500 calls). To isolate context costs, omit output, growing history, taxes and subscription fees. Assume each call's 800K tokens are either all ordinary input or all cache reads. **Invented illustrative rates:** ordinary input **$4/M**, cache reads **$0.40/M**. These are not a Copilot/Fusion/model quote.

| Hypothetical scenario | Input-only usage cost | AI credits at $0.01 each |
| --- | ---: | ---: |
| Every call cold, no write premium | `500 × 0.8 × $4 = $1,600` | 160,000 |
| Every call warm (optimistic lower-cost comparison) | `500 × 0.8 × $0.40 = $160` | 16,000 |
| One cold call per day, 99 warm; cold uses ordinary input rate | `5 × (0.8 × $4 + 99 × 0.8 × $0.40) = $174.40` | 17,440 |
| Same daily reset, but cold calls charged instead at hypothetical **$5/M cache-write** | `5 × (0.8 × $5 + 99 × 0.8 × $0.40) = $178.40` | 17,840 |

If a hypothetical long-context tier doubled **all the rates used above**, those totals would double; real models may have different multipliers for input, reads, writes and output. If a verified 30% promotion covered the full illustrated charge, multiply by **0.70** while eligible—not forever. These scenarios demonstrate scale, not a predicted bill. Included plan allowances can absorb some consumption; usage value is not necessarily additional out-of-pocket spend. [G1]

## Calculation and recommendations for the report

With **non-overlapping** token buckets and rates in USD per million:

```text
usage_USD = (ordinary_input × input_rate
           + cache_reads × cached_input_rate
           + cache_writes × write_rate
           + output × output_rate) / 1,000,000
AI_credits = usage_USD / 0.01
```

Choose the model/context-tier rates per interaction. If there are multiple write lifetimes, sum each write bucket at its applicable rate. Provider usage schemas differ: OpenAI's current total input includes the read/write breakdown, whereas Anthropic reports separate input/cache creation/cache read fields. Normalize first; do not double-count. Our `/meta` parser also respects `batch_size`; its credit-denominated rates are **not dollar rates**. [O1][A1][L1]

- Prefer a compact task handoff/summary and retrieve relevant files over dragging yesterday's entire 800K history into every new task. Check quality after compaction; this is a cost/quality tradeoff, not a guarantee.
- Keep reusable prefixes stable; avoid inserting changing metadata before them. Do not assume switching model/account/routing preserves the cache. [O1][A1]
- Display separate **ordinary input, cache read, cache write, output, context tier, discount expiry and total AI credits** where available; identify local estimates as estimates.
- Measure actual token totals and billed usage. Do not equate “90% cached” with “90% cheaper overall”: writes, output, model rates, context tiers and extra calls can dominate.
- Use GitHub's current plan allowance and budget controls. GitHub documents a **Bundled AI credits budget** with **Stop usage when budget limit is reached** to control additional spending. [G1]

## Sources

- **[G1] GitHub — [Models and pricing for GitHub Copilot](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing).** Official Copilot rate card, credit conversion, token classes, long-context thresholds, annual legacy exception and budget guidance. Read through GitHub's official article-body API.
- **[G2] GitHub — [Supported AI models in GitHub Copilot: models with extended capabilities](https://docs.github.com/en/copilot/reference/ai-models/supported-models#models-with-extended-capabilities).** Extended context/reasoning availability and consumption guidance.
- **[O1] OpenAI — [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching).** Prefix matching, model-specific lifetimes, routing, read/write accounting and output behavior. Current docs distinguish GPT-5.6+ from earlier models; do not quote older TTL guidance as universal.
- **[A1] Anthropic — [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) ([official Markdown](https://platform.claude.com/docs/en/build-with-claude/prompt-caching.md)).** TTL, refresh, pricing multipliers, exact-prefix requirements and usage fields.
- **[L1] Local source — [`copilot.ts`](../../dot/.pi/agent/extensions/copilot-fusion/copilot.ts), especially `parseMeta`, `discountOf`, `billedCost`, `metaCache`.** Undocumented endpoint interpretation; not an official GitHub API contract. The one-hour local `/meta` metadata cache is **not** the model's prompt-cache TTL.
- **[L2] Local tests — [`fusion.test.ts`](../../dot/.pi/agent/extensions/copilot-fusion/test/fusion.test.ts), `/meta` fixture and pricing tests.** Fixture encodes 30% promotion, expiry, tier scope and 272,000-token boundary; fixture rates are not a verified live rate card.
- **[L3] Local integration — [`index.ts`](../../dot/.pi/agent/extensions/copilot-fusion/index.ts).** Fusion orchestration and per-response estimated repricing. Local files were under active development when inspected.
