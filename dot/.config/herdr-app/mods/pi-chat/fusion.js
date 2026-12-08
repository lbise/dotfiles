// Copilot Fusion's cards in the conversation (the copilot-fusion Pi extension writes them): the model
// Standard picked and why, the workflow High/Max planned with each step's model, and a review step's
// verdict. Each run, VS Code shows the same milestones.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { fusionCardText } from "./model/format.js";
import { mono, monoLine } from "./ui.js";

/**
 * @param {Record<string, string>} t The theme.
 * @param {string} key The row's key.
 * @param {import("./model/transcript.js").FusionCard} card
 */
export function fusionCard(t, key, card) {
  const { title, tone, lines, steps, meta } = fusionCardText(card);
  const color = tone === "ok" ? t.ansi2 : tone === "warn" ? t.ansi3 : tone === "error" ? t.ansi1 : t.accent;
  return div()
    .w_full()
    .pt(12)
    .child(
      v_flex()
        .id(`pi-chat-fusion-${key}`)
        .w_full()
        .px(14)
        .py(10)
        .gap(4)
        .rounded(12)
        .border_1()
        .border_color(color)
        .bg(`${color}1f`)
        .child(
          h_flex().gap(10).items_baseline()
            .child(div().flex_1().min_w(0).text_size(13).font_medium().text_color(color).child(title))
            .when(Boolean(meta), (el) => el.child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.muted).child(monoLine(meta)))),
        )
        .children(lines.map((line) => div().text_size(13).line_height(1.5).text_color(t.foreground).child(line)))
        .children(steps.map((step, i) =>
          h_flex().gap(10).items_baseline().text_size(13)
            .child(div().flex_none().w(18).text_color(t.muted).child(`${i + 1}.`))
            .child(div().flex_none().w(120).text_color(t.foreground).child(step.label))
            .child(div().min_w(0).truncate().font_family(mono()).text_size(12).text_color(t.foreground).child(monoLine(step.model)))
            .when(Boolean(step.effort), (el) => el.child(div().flex_none().text_size(12).text_color(t.muted).child(step.effort))),
        )),
    );
}
