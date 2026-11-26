// Chat settings, under the header's button: how tool activity is drawn and the
// reading width. Colours and fonts are the app's (Settings > Look).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { mono } from "./ui.js";

const WIDTH = 228;
const ACTIVITY = [
  { value: "cells", label: "Cells" },
  { value: "text", label: "Text only" },
];
const READING = [
  { value: 680, label: "Narrow" },
  { value: 760, label: "Medium" },
  { value: 900, label: "Wide" },
];

export class SettingsPanel {
  /** @param {(change: object, cx: object) => void} change Takes the fields that changed. */
  constructor(change) {
    this.change = change;
  }

  label(t, text, value) {
    return h_flex()
      .mt(14)
      .mb(6)
      .text_size(12)
      .text_color(t.muted)
      .child(div().flex_1().child(text))
      .when(value, (el) => el.child(div().font_family(mono()).text_color(t.foreground).child(value)));
  }

  choice(t, name, options, current, field) {
    return h_flex()
      .p(2)
      .rounded(8)
      .bg(t.background)
      .children(
        options.map((option) => {
          const on = option.value === current;
          return div()
            .id(`pi-chat-set-${name}-${option.value}`)
            .flex_1()
            .h(26)
            .flex()
            .items_center()
            .justify_center()
            .rounded(6)
            .text_size(12.5)
            .text_color(on ? t.foreground : t.muted)
            .when(on, (el) => el.bg(t.surface).border_1().border_color(t.border))
            .when(!on, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_event, cx) => this.change({ [field]: option.value }, cx)))
            .child(option.label);
        }),
      );
  }

  /**
   * @param {Record<string, string>} t The theme.
   * @param {import("./model/settings.js").ChatSettings} look
   * @param {(cx: object) => void} close
   */
  render(t, look, close) {
    return v_flex()
      .id("pi-chat-settings-panel")
      .w(WIDTH)
      .mt(8)
      .p(14)
      .rounded(12)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .shadow_lg()
      .text_color(t.foreground)
      .on_mouse_down_out((_event, cx) => close(cx))
      .child(div().text_size(13).font_semibold().child("Chat settings"))
      .child(this.label(t, "Tool activity", ""))
      .child(this.choice(t, "activity", ACTIVITY, look.activity, "activity"))
      .child(this.label(t, "Reading width", String(look.width)))
      .child(this.choice(t, "width", READING, look.width, "width"));
  }
}
