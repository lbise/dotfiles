// The rows of a conversation: your message, the turn's work line with its cell
// strip and steps, the answer, the changed files.

import { div, image } from "gpui-kit";
import { openOverlay } from "herdr";
import { Popup, h_flex, v_flex } from "gpui-base";
import { errorText, formatCost, formatDuration, fusionStepLabel } from "./model/format.js";
import { copyButton, hoverArea, typedText } from "./copy.js";
import { STEP_CELL, stepCell } from "./cells.js";
import { markdown } from "./markdown.js";
import { fileDiff, liveTail, stepList, stepVerb } from "./steps.js";
import { subagentNote } from "./subagents.js";
import { cacheEventCard } from "./cache.js";
import { fusionCard } from "./fusion.js";
import { mono, icon, monoLine } from "./ui.js";

// What a work line holds besides its cells: the words, the chevron, the count.
const LINE_REST = 250;

const PICTURE_W = 360;
const PICTURE_H = 240;

// Your message, selectable, with its copy button beside it. One sent while Pi
// works waits until Pi takes it (a steer): it says so until it reaches the conversation.
// The pictures sent with it from here show under it (a click shows one full size);
// any other picture it holds (sent from Pi's terminal, say) is only counted.
// A skill it invoked (`/skill:name`) leads it as a tag; `text` is then what followed.
function bubble(t, key, text, skill, images, pictures, queued, pointer) {
  const unseen = images - pictures.length;
  const id = `pi-chat-user-${key}`;
  const typed = skill ? `/skill:${skill}${text ? ` ${text}` : ""}` : text;
  // The copy button hangs in the right margin, level with the card's top, as an answer's does.
  return hoverArea(v_flex(), id, pointer)
    .relative()
    .w_full()
    .items_end()
    .pt(18)
    .when(Boolean(typed), (el) =>
      el
        .child(
          v_flex()
            .max_w(560)
            .gap(6)
            .items_start()
            .px(14)
            .py(10)
            .rounded(14)
            .bg(t.surface)
            .when(queued, (el) => el.border_1().border_color(t.border).border_dashed())
            .text_size(15)
            .line_height(1.5)
            .text_color(t.foreground)
            .when(Boolean(skill), (el) => el.child(skillTag(t, skill)))
            .when(Boolean(text), (el) => el.child(typedText(`${id}-text`, text))),
        )
        .child(div().absolute().top(18).right(-34).child(copyButton(t, id, typed, pointer, "Copy your message"))),
    )
    .when(pictures.length > 0, (el) =>
      el.child(
        h_flex()
          .pt(6)
          .gap(6)
          .flex_wrap()
          .justify_end()
          .children(
            pictures.map((rel, index) =>
              div()
                .id(`${id}-picture-${index}`)
                .w(PICTURE_W)
                .h(PICTURE_H)
                .p(4)
                .flex() // image() fits only in a flex parent; in a block one it overflows (main.js)
                .items_center()
                .justify_center()
                .rounded(10)
                .bg(t.surface)
                .cursor_pointer()
                .tooltip("Show full size")
                .on_click(() => openOverlay({ kind: "dialog", mod: "pi-chat", props: { image: rel }, width: 0.9, height: 0.9 }))
                .child(image(rel).size_full()),
            ),
          ),
      ),
    )
    .when(unseen > 0, (el) =>
      el.child(
        h_flex()
          .pt(6)
          .gap(6)
          .items_center()
          .text_size(12.5)
          .text_color(t.muted)
          .child(icon("file", 13))
          .child(unseen === 1 ? "1 image" : `${unseen} images`),
      ),
    )
    .when(queued, (el) =>
      el.child(
        h_flex()
          .pt(6)
          .gap(6)
          .items_center()
          .text_size(12.5)
          .text_color(t.muted)
          .child(icon("history", 13))
          .child("Queued. Pi reads it once its running step ends."),
      ),
    );
}

function skillTag(t, skill) {
  return h_flex()
    .h(22)
    .px(7)
    .gap(5)
    .items_center()
    .rounded(5)
    .bg(t.raised)
    .text_color(t.foreground)
    .font_family(mono())
    .text_size(12.5)
    .line_height(1)
    .child(icon("skill", 13))
    .child(div().child(monoLine(skill)));
}

// A line of text you may want to copy: an error, a note. Selectable, with a copy button at its end.
function copyLine(t, id, text, color, pointer) {
  return hoverArea(h_flex(), id, pointer)
    .w_full()
    .pt(10)
    .gap(8)
    .items_start()
    .text_size(13)
    .text_color(color)
    .child(div().flex_1().min_w(0).child(typedText(`${id}-text`, text)))
    .child(copyButton(t, id, text, pointer));
}

function tip(t, step) {
  const took = formatDuration(step.durationMs);
  return div()
    .mb(8)
    .px(9)
    .py(5)
    .max_w(520)
    .truncate()
    .rounded(7)
    .bg(t.surface)
    .border_1()
    .border_color(t.border)
    .shadow_lg()
    .font_family(mono())
    .text_size(12)
    .text_color(t.foreground)
    .child(monoLine([`${stepVerb(step)} ${step.label}`, step.ok === false ? "failed" : "", took].filter(Boolean).join(" · ")));
}

// One cell per step; the pointer on a cell names its step.
function cells(ui, turn) {
  const { t, chat } = ui;
  const room = Math.max(8, Math.floor((ui.width - LINE_REST) / (STEP_CELL.width + 2)));
  const hidden = Math.max(0, turn.steps.length - room);
  const shown = turn.steps.slice(hidden).map((step) => {
    const id = `pi-chat-cell-${turn.key}-${step.id}`;
    const hovered = chat.hoveredCell === id;
    // The hit box is the cell and half of each gap beside it, so the pointer never falls between two cells.
    const body = div()
      .id(`${id}-hit`)
      .relative()
      .flex_none()
      .w(STEP_CELL.width + 2)
      .h(STEP_CELL.height + 4)
      .flex()
      .items_center()
      .justify_center()
      .on_hover((over, cx) => {
        if (over) chat.hoveredCell = id;
        else if (chat.hoveredCell === id) chat.hoveredCell = null;
        cx.notify();
      })
      .child(stepCell(t, id, step, { grown: !chat.growing.has(step.id), running: Boolean(turn.live) && step.ok === undefined }))
      .when(hovered, (el) => el.child(div().absolute().top(1).left(0).w(STEP_CELL.width + 2).h(STEP_CELL.height + 2).rounded(2.5).border_1().border_color(t.foreground)));
    return Popup.new(`${id}-tip`, body).anchor("bottom_center").when(hovered, (el) => el.content(tip(t, step)));
  });
  const count = hidden ? [div().flex_none().font_family(mono()).text_size(12).text_color(t.muted).child(`+${hidden}`)] : [];
  return h_flex().flex_none().items_center().children([...count, ...shown]);
}

function workLine(ui, turn, open) {
  const { t, chat } = ui;
  const line = h_flex()
    .id(`pi-chat-work-${turn.key}`)
    .h(34)
    .gap(10)
    .items_center()
    .text_size(13)
    .text_color(t.muted)
    .when(turn.steps.length || turn.narration.length, (el) => el.cursor_pointer().on_click((_event, cx) => chat.toggleTurn(turn.key, cx)));
  const activity = ui.look.activity === "cells" && turn.steps.length ? [cells(ui, turn)] : [];
  const figure = (text) => div().flex_none().font_family(mono()).text_size(12).child(text);
  // Pi idles but subagents it started still run: the turn waits on them, its clock still going.
  if (waitsOn(ui, turn)) {
    const count = ui.waiting.count;
    return line
      .child(icon("spinner", 13).text_color(t.foreground).spin(900))
      .child(div().flex_none().text_color(t.foreground).child(`Waiting for ${count === 1 ? "a subagent" : `${count} subagents`}`))
      .children(activity)
      .child(div().flex_1())
      .when(ui.now !== null && turn.startedAt !== null, (el) => el.child(figure(formatDuration(Math.max(1000, ui.now - turn.startedAt)))));
  }
  // What it does right now is the tail's to say (liveTail, under this line).
  if (turn.live) {
    return line
      .when(!ui.asking, (el) => el.child(icon("spinner", 13).text_color(t.foreground).spin(900)))
      .child(div().flex_none().text_color(t.foreground).child(ui.asking ? "Waiting for your answer" : "Working"))
      .children(activity)
      .child(div().flex_1())
      .child(figure(formatDuration(Math.max(1000, ui.elapsed))));
  }
  const count = turn.steps.length;
  return line
    .child(div().flex_none().child(turn.durationMs ? `Worked for ${formatDuration(turn.durationMs)}` : "Worked"))
    .child(icon(open ? "chevron-down" : "chevron-right", 13))
    .children(activity)
    .child(div().flex_1())
    .when(count, (el) => el.child(figure(`${count} ${count === 1 ? "step" : "steps"}`)));
}

function work(ui, turn) {
  const { t, chat } = ui;
  const open = chat.openTurns.get(turn.key);
  // While Pi works and the list is closed, its last three steps and thoughts show under the line.
  const tail = turn.live && open !== true ? liveTail(t, turn, ui.now, (cx) => chat.toggleTurn(turn.key, cx)) : null;
  return v_flex()
    .w_full()
    .pt(10)
    .child(workLine(ui, turn, open === true))
    .when(tail !== null, (el) => el.child(tail))
    .when(open !== undefined, (el) => el.child(stepList(t, turn, open, chat.openSteps, (id, cx) => chat.toggleStep(id, cx), { views: chat.code, diffs: chat.diffs, pointer: chat.pointer, width: ui.width, machine: chat.shown ? chat.shown.machine : null, now: ui.now, taskFor: (step) => chat.taskFor(step), openTask: (task, cx) => chat.openChild(task, cx) })));
}

// A file's row opens its diff under it.
function fileRow(t, turn, file, counts, line, chat, rowKey) {
  const id = `pi-chat-file-${turn.key}-${file.path}`;
  const open = chat.openSteps.has(id);
  const steps = (file.steps || []).map((stepId) => turn.steps.find((step) => step.id === stepId)).filter(Boolean);
  const diff = open ? fileDiff(t, `${id}-diff`, file.path, steps, { pointer: chat.pointer, diffs: chat.diffs }) : null;
  const opens = steps.some((step) => step.diff);
  return v_flex()
    .border_t(1)
    .border_color(t.border)
    .child(
      line()
        .id(id)
        .text_color(t.muted)
        .when(opens, (el) => el.cursor_pointer().hover((s) => s.bg(t.surface)).on_click((_event, cx) => chat.toggleStep(id, cx, rowKey)))
        .child(icon(opens ? (open ? "chevron-down" : "chevron-right") : "file", 13))
        .child(div().flex_1().min_w(0).truncate().font_family(mono()).text_size(12).child(monoLine(file.path)))
        .child(counts(file.added, file.removed)),
    )
    .when(diff !== null, (el) => el.child(div().pr(12).child(diff)));
}

function files(t, turn, chat, rowKey) {
  const added = turn.files.reduce((sum, file) => sum + file.added, 0);
  const removed = turn.files.reduce((sum, file) => sum + file.removed, 0);
  const counts = (plus, minus) =>
    h_flex()
      .flex_none()
      .gap(8)
      .font_family(mono())
      .text_size(12)
      .child(div().text_color(t.ansi2).child(`+${plus}`))
      .when(minus > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${minus}`)));
  const line = () => h_flex().h(34).px(12).gap(8).items_center();
  const count = turn.files.length;
  return div()
    .w_full()
    .pt(14)
    .child(
      v_flex()
        .w_full()
        .rounded(10)
        .border_1()
        .border_color(t.border)
        .text_size(13)
        .child(
          line()
            .child(div().flex_1().font_medium().text_color(t.foreground).child(`${count} changed ${count === 1 ? "file" : "files"}`))
            .child(counts(added, removed)),
        )
        .children(turn.files.map((file) => fileRow(t, turn, file, counts, line, chat, rowKey))),
    );
}

function quiet(t, text) {
  return div().w_full().pt(10).text_size(13).text_color(t.muted).child(text);
}

const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Today's answers by their time alone; older ones add the day.
const stamp = (ms, now = new Date()) => {
  const d = new Date(ms);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === now.toDateString() ? time : `${MONTHS[d.getMonth()]} ${d.getDate()} ${time}`;
};

/** True when `turn` is the last one and subagents it started still run while Pi idles. */
function waitsOn(ui, turn) {
  return !turn.live && !!ui.waiting && ui.waiting.count > 0 && ui.waiting.key === turn.key;
}

// Under a finished answer: copy, fork from it, and when, by which model, at what cost.
function answerFooter(ui, id, turn) {
  const { t, chat } = ui;
  const pointer = chat.pointer;
  const copied = pointer.copied === id;
  const button = (key, glyph, label, onClick) =>
    div()
      .id(`${id}-${key}`)
      .size(24)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .cursor_pointer()
      .hover((s) => s.bg(t.surface).text_color(t.foreground))
      .tooltip(label)
      .accessibility_label(label)
      .on_click((_event, cx) => onClick(cx))
      .child(icon(glyph, 13));
  const meta = [
    turn.endedAt ? stamp(turn.endedAt) : "",
    fusionStepLabel(turn.fusion),
    turn.model ? [turn.model.provider, turn.model.id].filter(Boolean).join("/") : "",
    turn.cost ? formatCost(turn.cost) : "",
  ].filter(Boolean);
  return h_flex()
    .pt(6)
    .gap(2)
    .items_center()
    .text_color(t.muted)
    .child(button("copy", copied ? "check" : "copy", copied ? "Copied" : "Copy the answer", (cx) => pointer.copy(id, turn.answer, cx)))
    .when(!ui.readOnly && Boolean(turn.lastId), (el) => el.child(button("fork", "branch", "Fork a new session from here", (cx) => chat.forkAt(turn.lastId, cx))))
    .when(meta.length > 0, (el) => el.child(div().pl(6).min_w(0).truncate().font_family(mono()).text_size(11.5).child(monoLine(meta.join(" · ")))));
}

const NOTES = { compaction: "Context compacted.", branch: "Came back from another branch." };

/**
 * Draws one row of rows.js.
 * @param {object} item
 * @param {{ t: Record<string, string>, look: object, width: number, elapsed: number, asking: boolean, waiting: { count: number, key: string|null }|null, chat: object }} ui
 *   `chat` is the view: what is open and hovered, and the handlers; `waiting` the subagents the last turn still runs.
 */
export function drawRow(item, ui) {
  const { t } = ui;
  const pointer = ui.chat.pointer;
  if (item.kind === "dismissed") return quiet(t, "You dismissed the questions.");
  if (item.kind === "user") return bubble(t, item.key, item.text || (item.skill || (item.pictures && item.pictures.length) ? "" : "Image"), item.skill || null, item.images || 0, item.pictures || [], item.queued === true, pointer);
  if (item.kind === "work") return work(ui, item.turn);
  // An answer follows its turn's work line; one given without any work comes right after the message.
  if (item.kind === "answer") {
    const gap = item.turn.steps.length || item.turn.live || item.turn.narration.length ? 4 : 12;
    const id = `pi-chat-md-${item.key}`;
    return v_flex()
      .w_full()
      .pt(gap)
      .child(markdown(t, id, item.turn.answer, pointer, ui.chat.code, ui.width))
      .when(!item.turn.live && !waitsOn(ui, item.turn), (el) => el.child(answerFooter(ui, id, item.turn)));
  }
  if (item.kind === "files") return files(t, item.turn, ui.chat, item.key);
  if (item.kind === "cache") return cacheEventCard(t, item.key, item.event);
  if (item.kind === "fusion") return fusionCard(t, item.key, item.card);
  if (item.kind === "end") {
    const error = item.turn.error;
    if (!error) return quiet(t, "Stopped.");
    return copyLine(t, `pi-chat-end-${item.key}`, `Pi stopped with an error: ${errorText(error)}`, t.ansi1, pointer);
  }
  if (item.kind === "note") {
    if (NOTES[item.note.kind]) return quiet(t, NOTES[item.note.kind]);
    if (item.note.task) return subagentNote(t, item.key, item.note.task, (task, cx) => ui.chat.openChild(task, cx));
    return copyLine(t, `pi-chat-note-${item.key}`, [item.note.title, item.note.text].filter(Boolean).join(": "), t.muted, pointer);
  }
  if (item.kind === "compacting") {
    return h_flex().w_full().pt(10).h(44).gap(10).items_center().text_size(13).text_color(t.foreground)
      .child(icon("spinner", 13).spin(900))
      .child(div().child("Compacting…"));
  }
  return quiet(t, "Earlier messages are not loaded.");
}
