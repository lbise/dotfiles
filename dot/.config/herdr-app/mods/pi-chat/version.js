// Pi's version beside its name in the header, and what to do when it is out of
// date: update it (`pi update` on its machine), then restart it on the same session.
// From state.json's `pi` (docs/herdr-chat.md); nothing from an older extension.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { releaseStep } from "./model/release.js";
import { icon, mono } from "./ui.js";

/**
 * The button for the next step, or null when Pi is up to date. Amber: an out-of-date Pi is a warning.
 * @param {Record<string, string>} t The theme.
 * @param {string} id Unique on screen.
 * @param {object|null} state Pi's state.json.
 * @param {(command: object, cx: object) => void} send Drops a command into Pi's inbox.
 */
export function releaseButton(t, id, state, send) {
  const next = releaseStep(state);
  if (!next) return null;
  const chip = h_flex().id(id).flex_none().h(24).px(8).gap(6).items_center().rounded(7).text_size(12).font_medium();
  if (next.step === "updating") {
    return chip.bg(t.surface).text_color(t.muted).child(icon("spinner", 12).spin(900)).child(next.version ? `Updating to ${next.version}…` : "Updating…");
  }
  const restart = next.step === "restart";
  const idle = state.status === "idle";
  const off = restart && !idle;
  const label = restart ? `Restart for ${next.version || "the update"}` : `Update to ${next.version}`;
  const tip = restart
    ? idle
      ? "Quit Pi and start it again in this terminal, on this session"
      : "When Pi is idle: a restart ends what it is doing"
    : `Pi ${state.pi.version} is out of date. Runs pi update on its machine`;
  return chip
    .bg(`${t.ansi3}26`)
    .text_color(off ? t.dim : t.ansi3)
    .tooltip(tip)
    .accessibility_label(label)
    .when(!off, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(`${t.ansi3}40`))
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .on_click((_event, cx) => {
          cx.stop_propagation();
          send({ type: restart ? "restart" : "update" }, cx);
        }),
    )
    .child(icon(restart ? "refresh" : "arrow-up", 12))
    .child(label);
}

/**
 * What stands after "Pi" in the header: its version (pressing it opens what Pi loaded, when `open`
 * is given) and the release button.
 */
export function versionLead(t, id, state, send, open = null) {
  const version = state && state.pi && state.pi.version;
  const parts = [];
  if (version) {
    parts.push(
      div()
        .id(`${id}-version`)
        .flex_none()
        .px(4)
        .rounded(5)
        .font_family(mono())
        .text_size(12)
        .text_color(t.muted)
        .when(Boolean(open), (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(t.surface).text_color(t.foreground))
            .tooltip("Pi's version. Shows what it loaded")
            .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
            .on_click((_event, cx) => {
              cx.stop_propagation();
              open(cx);
            }),
        )
        .child(version),
    );
  }
  const button = releaseButton(t, `${id}-release`, state, send);
  if (button) parts.push(button);
  return parts;
}
