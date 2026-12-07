/**
 * Compacts with a cheap model instead of the session's.
 *
 * Pi summarizes with the session's model by default. The summary request sends the conversation
 * as fresh text, so it never reads the prompt cache: compacting 150k tokens on Claude Opus 5.5
 * costs ~$0.60 in input alone, on GPT-6 Luna ~$0.02. Pi's own compaction runs (same prompt, same
 * kept messages, same file lists), only on the cheap model. Without that model's credentials, or
 * when it fails, Pi compacts as usual.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { compact } from "@earendil-works/pi-coding-agent";

const PROVIDER = "github-copilot";
const MODEL_ID = "gpt-6-luna";

export default function (pi: ExtensionAPI) {
  pi.on("session_before_compact", async (event, ctx) => {
    const model = ctx.modelRegistry.find(PROVIDER, MODEL_ID);
    if (!model || !ctx.modelRegistry.hasConfiguredAuth(model)) return;
    if (ctx.model?.provider === PROVIDER && ctx.model.id === MODEL_ID) return;
    // The registry's stream resolves the key, headers and account endpoint per request, as Pi's own calls do.
    const stream = (m: any, context: any, options: any) => ctx.modelRegistry.streamSimple(m, context, options);
    try {
      const compaction = await compact(event.preparation, model, undefined, undefined, event.customInstructions, event.signal, "medium", stream as any);
      return { compaction };
    } catch (err) {
      if (event.signal.aborted) return { cancel: true };
      const message = err instanceof Error ? err.message : String(err);
      ctx.ui.notify(`Compaction with ${MODEL_ID} failed (${message}); compacting with ${ctx.model?.id ?? "the session's model"}`, "warning");
      return;
    }
  });
}
