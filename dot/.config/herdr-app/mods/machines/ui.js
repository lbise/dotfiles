// The Machines mod's controls, shared by its panel and the Updates window (updates.js).
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

const CLEAR = "#00000000";
const ICONS = "mods/machines/icons";
// A press a control takes must not start dragging a floating window.
const stop = (_e, cx) => cx.stop_propagation();

export function spinner(t) {
  return svg(`${ICONS}/spinner.svg`).size(12).flex_none().text_color(t.muted).spin(900);
}

/** A 26px icon-only button: muted at rest, chalk on hover; `attention` puts a chalk dot on it. */
export function iconButton(t, id, icon, tip, onClick, { enabled = true, attention = false, warn = false, on = false } = {}) {
  return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(7).relative()
    .border(1).border_color(warn ? t.ansi1 : CLEAR)
    .bg(on ? t.surface : CLEAR)
    .text_color(!enabled ? t.dim : warn ? t.ansi1 : attention || on ? t.foreground : t.muted)
    .tooltip(tip).accessibility_label(tip)
    .when(enabled, (el) => el.cursor_pointer().on_mouse_down("left", stop).hover((s) => s.bg(t.raised).text_color(warn ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .child(svg(`${ICONS}/${icon}.svg`).size(15))
    .when(attention && enabled, (el) => el.child(div().absolute().top(3).right(3).size(5).rounded(3).bg(t.foreground)));
}

export function textButton(t, id, label, onClick, { icon = null, warn = false, enabled = true } = {}) {
  return h_flex().id(id).h(26).px(8).gap(5).flex_none().items_center().rounded(7).text_size(12)
    .border(1).border_color(warn ? t.ansi1 : CLEAR)
    .text_color(!enabled ? t.dim : warn ? t.ansi1 : t.muted)
    .when(enabled, (el) => el.cursor_pointer().on_mouse_down("left", stop).hover((s) => s.bg(t.raised).text_color(warn ? t.ansi1 : t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .when(!!icon, (el) => el.child(svg(`${ICONS}/${icon}.svg`).size(13)))
    .child(label);
}

export function primaryButton(t, id, label, onClick, enabled = true) {
  return h_flex().id(id).h(28).px(12).flex_none().items_center().rounded(8).text_size(13).font_weight(500)
    .bg(enabled ? t.accent : t.raised).text_color(enabled ? t.accent_foreground : t.dim)
    .when(enabled, (el) => el.cursor_pointer().on_mouse_down("left", stop).hover((s) => s.opacity(0.86)).on_click((_e, cx) => onClick(cx)))
    .child(label);
}

