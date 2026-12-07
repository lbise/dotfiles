// The spaces as cards, in Herdr's order, not grouped by machine: the machine is a
// quiet tag on the card until it cannot be reached, then the card says so loudly.
// A machine in trouble with no space shown gets a card of its own, which can be
// put away until its state changes. The server button in the header picks which
// machines' spaces and agents show (shared "leo-sidebar.hidden"). Click to switch, right-click for the space menu, drag to reorder (within a
// machine, as Herdr allows). The + beside it asks which machine the new space goes on.
// props.view "work" (layouts/leo-tickets.json) is the leaner Work list: the same cards, each with the
// agents of its space nested as rows (program tile, name over its folder, status; click one to focus it), no colour tile. A space named "#id subject"
// (the Tickets mod names ticket spaces so) shows the id small; its branch is left out, it names the ticket.
// Its agent rows set the order agent.next and Alt+A follow, as the agents block does in layouts/leo.json.

import { div } from "gpui-kit";
import { Popover, h_flex, v_flex } from "gpui-base";
import { agents, appHome, openOverlay, panes, run, setAgentOrder, setShared, shared, spaces, theme } from "herdr";
import { SECTION, agentName, machineLabel, ordered, shortFolder, span } from "./data.js";
import { ORDER, jumping } from "./jump.js";
import { hiddenMachines, knownMachines, machineOf, piState, setHidden, stateOf } from "./live.js";
import { mono, agentTile, alertStrip, card, chrome, machineTag, mark } from "./ui.js";

// The spaces mod's avatar colours, so a space keeps its colour across layouts.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

const TICKET = /^#(\d+)(?:\s+(.*))?$/; // a space the Tickets mod named after its ticket

export class SpacesView {
  /** `work`: the Work list (agents nested in their space's card). */
  constructor(work = false) {
    this.work = work;
    this.pressed = null;
    this.over = null;
    this.picking = false;
    this.adding = false;
    try { this.dismissed = JSON.parse(localStorage.getItem("dismissed") ?? "{}"); } catch { this.dismissed = {}; }
    if (!this.dismissed || typeof this.dismissed !== "object" || Array.isArray(this.dismissed)) this.dismissed = {};
  }

  // Every space gets a colour, the least used first; the spaces mod does the same.
  colors(sp) {
    const ids = new Set(sp.map((s) => s.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const s of sp) {
      if (kept[s.id] || s.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[s.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    return kept;
  }

  /** The spaces the list shows, in its order. */
  visible() {
    const hidden = hiddenMachines();
    return spaces().filter((s) => !hidden.has(s.machine ?? ""));
  }

  /** Alt+N (keys.json "layout:leo"): the Nth space of this list, hidden ones skipped. */
  command(command) {
    const n = /^space-([1-9])$/.exec(command)?.[1];
    const space = n && this.visible()[Number(n) - 1];
    if (space) run("space.select", { id: space.id });
  }

  /** A working agent's clock runs on its card. */
  ticking() {
    return this.work && agents().some((a) => a.status === "working");
  }

  /** The Work list's agents by space, most urgent first, and their order for agent.next and Alt+A. */
  nest(sp) {
    const hidden = hiddenMachines();
    const bySpace = new Map();
    for (const a of ordered(agents(), () => 0)) {
      if (hidden.has(machineOf(a.address) ?? "")) continue;
      if (!bySpace.has(a.space)) bySpace.set(a.space, []);
      bySpace.get(a.space).push(a);
    }
    const order = sp.flatMap((s) => (bySpace.get(s.id) || []).map((a) => a.address));
    setAgentOrder(order);
    // For the Alt+A popup, another copy; written only when it changed (setShared re-renders every mod).
    if (JSON.stringify(order) !== JSON.stringify(shared(ORDER) ?? [])) setShared(ORDER, order);
    return { bySpace, order };
  }

  render() {
    const t = theme();
    const all = spaces();
    const colors = this.colors(all);
    const hidden = hiddenMachines();
    const sp = this.visible();
    const withSpaces = new Set(sp.map((s) => s.machine).filter(Boolean));
    const nest = this.work ? this.nest(sp) : null;
    const lone = knownMachines()
      .map((m) => ({ name: m.name, state: stateOf(m.name) }))
      .filter((m) => !withSpaces.has(m.name) && !hidden.has(m.name) && m.state !== "ok" && this.dismissed[m.name] !== m.state);
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13).border_t(1).border_color(t.border)
      .child(h_flex().h(36).flex_none().pt(4).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .child(this.work ? "Work" : "Spaces")
        .child(h_flex().gap(2).items_center()
        .child(this.machinePicker(t, all, hidden))
        .child(this.newSpace(t, all, hidden))))
      .child(v_flex().id("lsb-spaces").flex_1().min_h(0).px(10).pb(10).gap(6).overflow_y_scrollbar()
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children([...lone.map((m) => this.machineCard(t, m)), ...sp.map((s, i) => this.card(t, s, i, colors, nest))]));
  }

  // The header's server button: every machine with a check when its spaces and agents show.
  machinePicker(t, all, hidden) {
    const names = machineNames(all, hidden);
    const button = div().id("machines-pick").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .when(hidden.size > 0, (el) => el.text_color(t.muted))
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Machines shown")
      .child(chrome("server", 13));
    return Popover.new("machines-popover").anchor("top_right").open(this.picking)
      .on_open_change((open, cx) => { this.picking = open; cx.notify(); })
      .trigger(button)
      .content(v_flex().mt(4).min_w(200).p(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
        .children(names.map((m) => {
          const n = all.filter((s) => (s.machine ?? "") === m).length;
          return h_flex().id(`show-${m || "local"}`).h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
            .hover((s) => s.bg(t.hover)).text_size(12.5).text_color(t.foreground)
            .on_click((_e, cx) => { setHidden(m || null, !hidden.has(m)); cx.notify(); })
            .child(hidden.has(m) ? div().size(13).flex_none() : chrome("check", 13).text_color(t.accent))
            .child(chrome(m ? "server" : "monitor", 12).text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().font_family(mono()).child(m ? machineLabel(m) : "this computer"))
            .when(n > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(n))));
        })));
  }

  // The header's +: a menu of machines, the shown space's checked; a pick makes a space there and shows that
  // machine's spaces if they were hidden. On Windows "this computer" is left out (no Windows shell workflow).
  newSpace(t, all, hidden) {
    const names = machineNames(all, hidden).filter((m) => m || !appHome().includes("\\"));
    const current = all.find((s) => s.active)?.machine ?? "";
    const button = div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("New space on…")
      .child(chrome("plus", 14));
    const NOTE = { connecting: "connecting…", down: "unreachable", login: "needs login" };
    return Popover.new("new-space-popover").anchor("top_right").open(this.adding)
      .on_open_change((open, cx) => { this.adding = open; cx.notify(); })
      .trigger(button)
      .content(v_flex().mt(4).min_w(220).p(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
        .child(div().h(24).px(8).flex().items_center().text_size(11.5).text_color(t.dim).child("New space on"))
        .children(names.map((m) => {
          const state = stateOf(m || null), ok = state === "ok" || state === "connecting";
          return h_flex().id(`new-${m || "local"}`).h(28).px(8).gap(8).items_center().rounded(6).text_size(12.5)
            .text_color(ok ? t.foreground : t.dim)
            .when(ok, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
              this.adding = false;
              if (hidden.has(m)) setHidden(m || null, false);
              run("space.new", { machine: m });
              cx.notify();
            }))
            .child(m === current ? chrome("check", 13).text_color(t.accent) : div().size(13).flex_none())
            .child(chrome(m ? "server" : "monitor", 12).text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().font_family(mono()).child(m ? machineLabel(m) : "this computer"))
            .when(state !== "ok", (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(NOTE[state])));
        })));
  }

  // A machine in trouble that has no space to show it on.
  machineCard(t, m) {
    const strip = alertStrip(t, `m-${m.name}`, m.name, m.state);
    return card(t, `machine-${m.name}`, false, m.state)
      .on_click(() => run("app.settings", { section: "machines" }))
      .tooltip("Open Settings › Machines")
      .child(h_flex().px(11).py(8).gap(8).items_center()
        .child(chrome("server", 13).text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(machineLabel(m.name)))
        .child(div().id(`dismiss-${m.name}`).flex_none().px(6).py(2).rounded(5).text_size(11.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Hide until its state changes")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.dismissed[m.name] = m.state;
            localStorage.setItem("dismissed", JSON.stringify(this.dismissed));
            cx.notify();
          })
          .child("Hide")))
      .child(strip);
  }

  card(t, s, i, colors, nest) {
    const color = colors[s.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    const state = stateOf(s.machine);
    const strip = alertStrip(t, s.id, s.machine, state);
    const from = this.pressed === null ? -1 : spaces().findIndex((x) => x.id === this.pressed);
    return card(t, `space-${s.id}`, s.active, state)
      .relative()
      .when(this.pressed === s.id && this.over !== s.id, (el) => el.opacity(0.5))
      .on_mouse_down("left", () => { this.pressed = s.id; this.over = s.id; })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find((x) => x.id === this.pressed);
        const over = source && (source.machine ?? null) === (s.machine ?? null) ? s.id : null;
        if (this.pressed !== null && this.over !== over) { this.over = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const pressed = this.pressed, over = this.over;
        this.pressed = null;
        this.over = null;
        if (pressed !== null && over === s.id && pressed !== s.id) {
          const index = spaces().findIndex((x) => x.id === s.id);
          if (index !== -1) run("space.move", { id: pressed, index: index + 1 });
        } else if (pressed === s.id) run("space.select", { id: s.id });
        cx.notify();
      })
      .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: s.id } } }))
      .when(Boolean(nest), (el) => this.workBody(t, el, s, nest))
      .when(!nest, (el) => el.child(h_flex().px(11).py(9).gap(10).items_center().min_w(0)
        .child(h_flex().size(24).flex_none().rounded(7).bg(fill).items_center().justify_center()
          .text_size(11.5).font_bold().text_color("#ffffff").child([...s.name][0]?.toUpperCase() ?? "?"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(8).items_center().min_w(0)
            .child(div().flex_initial().min_w(0).truncate().font_medium().text_color(t.foreground).child(s.name))
            .child(machineTag(t, s.machine))
            .child(div().flex_1())
            .when(Boolean(s.status) && s.status !== "idle", (el) => el.child(mark(t, s.status, true))))
          .when(Boolean(s.branch), (el) => el.child(h_flex().gap(5).items_center().min_w(0).text_color(t.muted)
            .child(chrome("git-branch", 11))
            .child(div().flex_1().min_w(0).truncate().font_family(mono()).text_size(11.5).child(s.branch)))))))
      .when(Boolean(strip), (el) => el.child(strip))
      // Where a dragged space would land.
      .when(this.pressed !== null && this.over === s.id && this.pressed !== s.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent).when(from < i, (l) => l.bottom(0)).when(from > i, (l) => l.top(0))));
  }
}

// The Work list's card: the space (ticket id small when it is a ticket's), its machine, the branch when no
// ticket names it, then a row per agent. The card turns the blocked colour while one of them needs you.
SpacesView.prototype.workBody = function (t, el, s, nest) {
  const list = nest.bySpace.get(s.id) || [];
  const m = TICKET.exec(s.name);
  const numbered = jumping();
  const blocked = list.some((a) => a.status === "blocked") && stateOf(s.machine) === "ok";
  const cwds = new Map(panes().map((p) => [p.pane, p.cwd]));
  return el
    .when(blocked, (el) => el.border_color(t.blocked).when(!s.active, (el) => el.bg(t.blocked + "1f")))
    .child(v_flex().px(11).pt(8).pb(list.length ? 4 : 8).gap(2).min_w(0)
      .child(h_flex().gap(8).items_center().min_w(0)
        .when(Boolean(m), (el) => el.child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.muted).child(`#${m[1]}`)))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(m ? (m[2] || "") : s.name))
        .child(machineTag(t, s.machine)))
      .when(!m && Boolean(s.branch), (el) => el.child(h_flex().gap(5).items_center().min_w(0).text_color(t.muted)
        .child(chrome("git-branch", 11))
        .child(div().flex_1().min_w(0).truncate().font_family(mono()).text_size(11.5).child(s.branch)))))
    .when(list.length > 0, (el) => el.child(v_flex().px(4).pb(4).gap(1)
      .children(list.map((a) => this.agentRow(t, a, numbered ? nest.order.indexOf(a.address) + 1 : 0, cwds.get(a.pane))))));
};

// An agent in its space's card: its program tile with the status badge (the Alt+A number while that popup is
// open), its name with its folder under it, its status in words and a clock while working. Its own hover (raised, which shows on a
// hovered or selected card, both surface) and click (focus it), kept from the card's (select the space, drag);
// the focused agent keeps the raised fill with an input border.
SpacesView.prototype.agentRow = function (t, a, number, cwd) {
  const st = a.app === "pi" ? piState(a.address, a.status).state : null;
  const turn = st?.turn;
  const running = a.status === "working" && turn && turn.endedAt == null;
  return h_flex().id(`ag-${a.address}`).min_h(30).py(3).px(6).gap(8).items_center().rounded(7).min_w(0).cursor_pointer()
    .border_1().border_color(a.focused ? t.input : "#00000000")
    .when(a.focused, (el) => el.bg(t.raised))
    .hover((s) => s.bg(t.raised))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_up("left", (_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: a.pane }); })
    .child(agentTile(t, a.program, a.status, 20, number > 0 && number < 10 ? number : null))
    .child(v_flex().flex_1().min_w(0)
      .child(div().min_w(0).truncate().text_size(12.5)
        .text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground).child(rowName(a, st?.title)))
      .when(Boolean(cwd), (el) => el.child(div().min_w(0).truncate().font_family(mono()).text_size(11).text_color(t.muted).child(shortFolder(cwd)))))
    .child(div().flex_none().text_size(11.5)
      .when(a.status === "blocked", (el) => el.font_medium().text_color(t.blocked))
      .when(a.status !== "blocked", (el) => el.text_color(t.muted))
      .child(SECTION[a.status] ?? a.status ?? ""))
    .when(Boolean(running), (el) => el.child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.muted).child(span(Date.now() - turn.startedAt))));
};

/** Every machine, "" (this computer) first: `hc machine ls`'s, those with spaces and the hidden ones. */
function machineNames(all, hidden) {
  return ["", ...new Set([...knownMachines().map((m) => m.name), ...all.map((s) => s.machine), ...hidden].filter(Boolean))];
}

/** An agent's name in its space's card: the space's own name says nothing there, so the program's instead. */
function rowName(a, piTitle) {
  const name = agentName(a, piTitle, false);
  return name === a.space_name ? (a.program?.name ?? name) : name;
}
