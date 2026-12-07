// The cold-cache card over the reply box: the provider's prompt cache no longer holds the
// conversation (Pi sat idle, or the model changed), so the next prompt pays for all of it again.
// From state.json's `cache` (docs/herdr-chat.md); nothing from an older extension.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { cacheNotice } from "./model/format.js";
import { icon } from "./ui.js";

/** Which cold cache a card is about, so a dismissed one stays away until the next. */
export const cacheKey = (cache) => `${cache.reason}:${cache.since}:${cache.tokens}`;

/**
 * The card, or null when the cache is warm, Pi is not idle or it was dismissed.
 * @param {Record<string, string>} t The theme.
 * @param {object} state Pi's state.json.
 * @param {string|null} dismissed The cacheKey() of the card last dismissed.
 * @param {(cx: object) => void} compact Runs /compact.
 * @param {(cx: object) => void} dismiss Hides this card.
 */
export function cacheCard(t, state, dismissed, compact, dismiss) {
  if (!state.cache || state.status !== "idle" || state.ask || cacheKey(state.cache) === dismissed) return null;
  const { title, text } = cacheNotice(state.cache, state.model && state.model.provider);
  return v_flex()
    .id("pi-chat-cache")
    .w_full()
    .mt(14)
    .p(14)
    .gap(10)
    .rounded(14)
    .border_1()
    .border_color(t.ansi1)
    .bg(`${t.ansi1}1f`)
    .child(div().text_size(14).font_medium().text_color(t.ansi1).child(title))
    .child(div().text_size(13).line_height(1.5).text_color(t.foreground).child(text))
    .child(
      h_flex().justify_end().gap(8).child(
        h_flex()
          .id("pi-chat-cache-dismiss")
          .h(32)
          .px(14)
          .items_center()
          .rounded(9)
          .text_color(t.foreground)
          .text_size(13)
          .font_medium()
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_event, cx) => dismiss(cx))
          .child("Dismiss"),
      ).child(
        h_flex()
          .id("pi-chat-cache-compact")
          .h(32)
          .px(14)
          .gap(8)
          .items_center()
          .rounded(9)
          .bg(t.ansi1)
          .text_color(t.background)
          .text_size(13)
          .font_medium()
          .cursor_pointer()
          .hover((s) => s.opacity(0.86))
          .accessibility_label("Compact the conversation")
          .on_click((_event, cx) => compact(cx))
          .child(icon("compact", 14))
          .child("Compact"),
      ),
    );
}
