// What Pi loaded for the session: its version, context files, skills, prompt
// templates and extensions (info.json), as Pi lists them when it starts. Shown in
// place of an empty conversation, and from the session menu at any time. A skill,
// prompt or context file opens to its content, read from Pi's machine.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { splitFrontMatter } from "./model/lists.js";
import { readResource } from "./feeds.js";
import { headerButton, mark } from "./header.js";
import { markdown } from "./markdown.js";
import { Timeline } from "./timeline.js";
import { icon, mono, shortFolder } from "./ui.js";
import { releaseButton } from "./version.js";
import { releaseStep } from "./model/release.js";

const GROUPS = [
  { key: "context", label: "Context", opens: true },
  { key: "skills", label: "Skills", opens: true },
  { key: "prompts", label: "Prompts", opens: true },
  { key: "extensions", label: "Extensions", opens: false },
];

/** A timeline that starts at the top: a list is read from its start, not its end. */
function fromTop() {
  const timeline = new Timeline();
  timeline.following = false;
  return timeline;
}

export class InfoPanel {
  constructor() {
    this.timeline = fromTop();
    this.opened = new Set(); // paths shown open
    this.contents = new Map(); // path -> { text, cut } | { error } | null while it is read
  }

  /** Another Pi or session: nothing open, back at the top, contents read again. */
  reset() {
    this.timeline = fromTop();
    this.opened.clear();
    this.contents.clear();
  }

  toggle(feed, item, cx) {
    const path = item.path;
    this.timeline.hold();
    if (this.opened.delete(path)) return cx.notify();
    this.opened.add(path);
    cx.notify();
    if (this.contents.has(path) && !this.contents.get(path)?.error) return;
    this.contents.set(path, null);
    cx.spawn(async (cx) => {
      try {
        this.contents.set(path, await readResource(feed, path));
      } catch (err) {
        this.contents.set(path, { error: String((err && err.message) || err) });
      }
      cx.notify();
    });
  }

  rows(info, welcome) {
    const rows = [{ key: "info-head", kind: "head", estimate: welcome ? 100 : 80 }];
    for (const group of GROUPS) {
      const items = info[group.key];
      if (!items.length) continue;
      rows.push({ key: `info-${group.key}`, kind: "group", estimate: 40, group, count: items.length });
      items.forEach((item, index) => {
        const key = `info-${group.key}-${index}`;
        rows.push({ key, kind: "item", estimate: 30, group, item });
        if (group.opens && item.path && this.opened.has(item.path)) rows.push({ key: `${key}-content`, kind: "content", estimate: 200, item });
      });
    }
    return rows;
  }

  head(t, state, ui) {
    const version = state && state.pi && state.pi.version;
    const title = div().text_size(15).font_medium().text_color(t.foreground).child(version ? `Pi ${version}` : "Pi");
    const line = div().text_size(13).text_color(t.muted).child(ui.welcome ? "Nothing here yet. Write to Pi below to start. This is what it loaded:" : "What this session loaded.");
    const next = releaseStep(state);
    const news = !next || next.step === "updating" ? "" : next.step === "update" ? `Pi ${next.version} is out.` : `Pi ${next.version || "the update"} is installed. Restart Pi to use it.`;
    const button = releaseButton(t, "pi-chat-info-release", state, ui.send);
    return h_flex()
      .w_full()
      .pt(ui.welcome ? 28 : 18)
      .pb(4)
      .gap(12)
      .items_start()
      .when(Boolean(ui.close), (el) => el.child(headerButton(t, "pi-chat-info-back", icon("arrow-left"), "Back to the conversation (Esc)", false, ui.close)))
      .child(mark(t, ui.program, 40))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(4)
          .child(title)
          .child(line)
          .when(Boolean(button), (el) =>
            el.child(h_flex().pt(6).gap(10).items_center().flex_wrap().when(Boolean(news), (row) => row.child(div().text_size(13).text_color(t.ansi3).child(news))).child(button))),
      );
  }

  item(t, feed, row) {
    const { group, item } = row;
    const opens = group.opens && Boolean(item.path);
    const open = opens && this.opened.has(item.path);
    const name = group.key === "context" ? shortFolder(item.name) : group.key === "prompts" ? `/${item.name}` : item.name;
    const note = group.key === "extensions" ? shortFolder(item.path || "") : item.description;
    return h_flex()
      .id(`pi-chat-${row.key}`)
      .w_full()
      .h(30)
      .px(6)
      .gap(10)
      .items_center()
      .rounded(6)
      .text_size(13)
      .when(opens, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.surface))
          .on_click((_event, cx) => this.toggle(feed, item, cx)),
      )
      .child(div().w(14).flex_none().text_color(t.muted).when(opens, (el) => el.child(icon(open ? "chevron-down" : "chevron-right", 14))))
      .child(div().flex_none().max_w(320).truncate().text_color(t.foreground).when(group.key !== "skills", (el) => el.font_family(mono()).text_size(12.5)).child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(note));
  }

  content(t, row, ui) {
    const path = row.item.path;
    const read = this.contents.get(path);
    const inner = v_flex().w_full().pl(14).border_l(2).border_color(t.border);
    const box = (child) => v_flex().w_full().mt(2).mb(10).pl(30).child(child);
    if (read === null || read === undefined) return box(inner.child(h_flex().h(28).gap(8).items_center().text_size(12.5).text_color(t.muted).child(icon("spinner", 13).spin(900)).child("Reading…")));
    if (read.error) return box(inner.child(div().text_size(12.5).text_color(t.ansi1).child(`Could not read ${shortFolder(path)}: ${read.error}`)));
    const { front, body } = splitFrontMatter(read.text);
    const text = (front ? `\`\`\`yaml\n${front}\n\`\`\`\n\n` : "") + body;
    return box(
      inner
      .child(div().pb(8).font_family(mono()).text_size(12).text_color(t.muted).child(shortFolder(path)))
      .child(markdown(t, `pi-chat-${row.key}`, text, ui.pointer, ui.code, Math.max(200, ui.width - 46)))
      .when(read.cut, (el) => el.child(div().pt(8).text_size(12.5).text_color(t.muted).child("Cut short: the file is longer than the chat shows."))),
    );
  }

  /**
   * The panel, scrolling on its own.
   * @param {Record<string, string>} t The theme.
   * @param {object} feed Pi's feed; `feed.info` is what it loaded (not null).
   * @param {{ welcome: boolean, close: ((cx: object) => void)|null, width: number, readingWidth: number, zoom: number, pointer: object, code: object, program: object|null, send: (command: object, cx: object) => void }} ui
   *   `welcome`: in place of an empty conversation. `close`: the back button's action, none in the welcome.
   *   `program`: Pi's, for its logo. `send`: drops a command (update, restart) into Pi's inbox.
   */
  render(t, feed, ui) {
    const info = feed.info;
    const draw = (row) => {
      if (row.kind === "head") return this.head(t, feed.chat.state, ui);
      if (row.kind === "group") {
        return h_flex().w_full().pt(14).pb(4).px(6).gap(6).items_center().text_size(12.5).text_color(t.muted)
          .child(div().child(row.group.label))
          .child(div().font_family(mono()).text_size(12).child(String(row.count)));
      }
      if (row.kind === "item") return this.item(t, feed, row);
      return this.content(t, row, ui);
    };
    return this.timeline.render({ items: this.rows(info, ui.welcome), row: draw, width: ui.readingWidth, zoom: ui.zoom, ready: false, thumb: t.border });
  }
}
