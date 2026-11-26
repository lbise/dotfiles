// The sidebar's footer: Settings, with Herdr's dot when an update waits. Herdr's own
// footer (workspace-chrome) also has Add machine, which the Machines panel covers.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, theme, updates } from "herdr";
import { chrome } from "./ui.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export class FooterView {
  render() {
    const t = theme();
    const rail = (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160; // as workspace-chrome decides
    const ready = div().size(6).rounded_full().bg(t.accent);
    return h_flex().size_full().px(8).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .when(rail, (el) => el.px(0).justify_center())
      .child(h_flex().id("settings").h(28).px(8).gap(9).items_center().rounded(8).relative()
        .when(rail, (el) => el.w(32).px(0).justify_center().tooltip("Settings"))
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(() => run("app.settings"))
        .child(chrome("settings", 14))
        .when(!rail, (el) => el.child("Settings"))
        .when(Boolean(updates().app.ready), (el) => el.child(rail ? ready.absolute().top(5).right(6) : ready)));
  }
}
