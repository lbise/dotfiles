// The cold-cache card over the reply box: the provider's prompt cache no longer holds the
// conversation (Pi sat idle, or the model changed), so the next prompt pays for all of it again.
// From state.json's `cache` (docs/herdr-chat.md); nothing from an older extension.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { cacheNotice } from "./model/format.js";
import { icon } from "./ui.js";

/**
 * The card, or null when the cache is warm or Pi is not idle.
 * @param {Record<string, string>} t The theme.
 * @param {object} state Pi's state.json.
 * @param {number} now Epoch ms on Pi's machine.
 * @param {(cx: object) => void} compact Runs /compact.
 */
export function cacheCard(t, state, now, compact) {
  if (!state.cache || state.status !== "idle" || state.ask) return null;
  const { title, text } = cacheNotice(state.cache, state.model && state.model.provider, now);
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
      h_flex().justify_end().child(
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
