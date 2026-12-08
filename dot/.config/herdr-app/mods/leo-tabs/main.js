// Clone of Herdr's built-in tabs mod (read-only, replaced on every start), plus
// Usage, Tickets and Machines side panels after Files/Changes, and in a ticket's "#id" space a button that opens
// that ticket there (leo-tabs.ticket; leo-tabs.open-ticket-<id> for the sanity toasts). It owns the side panel:
// `leo-tabs.<panel>` toggles one, `leo-tabs.max` maximizes the shown one (the
// chat hidden, the panel across the work area) or restores it; the panels'
// own maximize buttons run the same command. The keyboard follows: a panel shown
// or maximized gets it (`<mod>.focus`), and closing one hands it back to the chat
// or the focused terminal. It also records the theme picked in Settings > Look
// into settings.json, where Neovim reads it (see nvim's core/theme.lua).
import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, nextCommand, focused, home, appHome, readTextFile, writeTextFile } from "herdr";

// Machines is for the work machines only (user 13lbise).
const WORK = /[\\/]13lbise$/i.test(home());
const MINE = ["usage", "tickets", ...(WORK ? ["machines"] : [])];
const PANELS = ["files", "changes", ...MINE];
// The mod in each panel that takes the keyboard; Files is Herdr's own and takes none.
const KEYS = { changes: "review", usage: "usage", tickets: "tickets", machines: "machines" };
const SETTLE_MS = 80; // a mod shown by a layout change hears commands once drawn
const MAX = "panel.max"; // { px }: the side panel's width before it was maximized

// The picker keeps its choice in layouts/.state; settings.json is tracked in the
// dotfiles, so the name travels to every machine's Neovim from there.
async function recordTheme(name) {
  const path = `${appHome()}/settings.json`;
  const text = await readTextFile(path);
  const saved = text ? JSON.parse(text) : {};
  if (saved.theme === name) return;
  await writeTextFile(path, `${JSON.stringify({ ...saved, theme: name }, null, 2)}\n`, text);
}

/** The Redmine ticket the active space is named after ("#31511 subject": the Tickets mod names them so), or undefined. */
const spaceTicket = () => /^#(\d+)(?:\s|$)/.exec(spaces().find((s) => s.active)?.name ?? "")?.[1];

/** "2 machines out of date" from the Machines mod's probes (probe.py "outdated"); "" when none is. */
function outdatedMachines() {
  const reports = shared("machines.reports") ?? {};
  const n = (shared("machines.hosts") ?? []).filter(h => !reports[h.host]?.error && reports[h.host]?.report?.outdated?.length).length;
  return n ? `${n} machine${n > 1 ? "s" : ""} out of date` : "";
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "max") this.maximize(cx);
        else if (command === "ticket") this.openTicket(spaceTicket(), cx);
        else if (/^open-ticket-\d+$/.test(command)) this.openTicket(command.slice("open-ticket-".length), cx);
        else if (PANELS.includes(command)) this.toggle(command, cx);
        cx.notify();
      }
    });
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    try { this.maxed = JSON.parse(localStorage.getItem("maxed") ?? "{}"); } catch { this.maxed = {}; }
    if (!this.maxed || typeof this.maxed !== "object" || Array.isArray(this.maxed)) this.maxed = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space, and whether it was maximized: switching shows that
  // space's choice (closed if it never had one), and opening, closing or maximizing it records it.
  syncPanel(space, panel, body, chat, enabled, cx) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    const max = Boolean(now && chat?.hidden);
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        const wantMax = Boolean(want && this.maxed[space.id]);
        if (want !== now || wantMax !== max) {
          this.pending = { want, wantMax, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          if (wantMax && !max) this.expand(panel);
          else if (!wantMax && chat?.hidden) this.restore(panel);
          if (wantMax) this.focusPanel(want, cx);
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if ((this.pending.want !== now || this.pending.wantMax !== max) && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] !== now) {
      this.panels[space.id] = now;
      localStorage.setItem("panels", JSON.stringify(this.panels));
    }
    if (Boolean(this.maxed[space.id]) !== max) {
      if (max) this.maxed[space.id] = true;
      else delete this.maxed[space.id];
      localStorage.setItem("maxed", JSON.stringify(this.maxed));
    }
  }

  /** Shows Redmine ticket `ref` in the Tickets panel (shared "tickets.open", read by the panel's copy when it starts,
   *  or on tickets.open once it runs), as its cards do. */
  openTicket(ref, cx) {
    if (!ref) return;
    setShared("tickets.open", { ref, at: Date.now() });
    run("layout.select", { stack: "panel-body", child: "tickets" });
    run("layout.show", { id: "panel" });
    this.focusPanel("tickets", cx);
    cx.timer.after(SETTLE_MS, () => run("tickets.open"));
  }

  toggle(id, cx) {
    const panel = find(layout(), "panel"), body = find(layout(), "panel-body");
    if (panel && !panel.hidden && body?.active === id) {
      run("layout.hide", { id: "panel" });
      this.focusWork(cx);
    } else {
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
      this.focusPanel(id, cx);
    }
  }

  maximize(cx) {
    const root = layout(), panel = find(root, "panel"), chat = find(root, "chat-view");
    if (!panel || !chat) return;
    if (chat.hidden) this.restore(panel);
    else if (panel.hidden) return;
    else this.expand(panel);
    this.focusPanel(find(root, "panel-body")?.active, cx);
  }

  /** The panel across the work area, the chat hidden; its side width kept for the restore. */
  expand(panel) {
    if (panel.size?.px) setShared(MAX, { px: panel.size.px });
    run("layout.hide", { id: "chat-view" });
    run("layout.resize", { id: "panel", weight: 1 });
  }

  restore(panel) {
    run("layout.show", { id: "chat-view" });
    if (!panel.size?.px) run("layout.resize", { id: "panel", px: shared(MAX)?.px || 368 });
  }

  /** The panel's mod takes the keyboard once it is drawn. */
  focusPanel(id, cx) {
    const mod = KEYS[id];
    if (mod) cx.timer.after(SETTLE_MS, () => run(`${mod}.focus`));
  }

  /** The panel went: the keyboard goes back to the chat, or to the focused terminal. */
  focusWork(cx) {
    cx.timer.after(SETTLE_MS, () => {
      const pane = focused()?.pane;
      const chat = find(layout(), "chat-view");
      if (chat?.active === "chat-panel" && !chat.hidden) run("pi-chat.focus");
      else if (pane) run("pane.focus", { pane });
    });
  }

  render(cx) {
    const t = theme();
    const picked = settings().theme;
    if (typeof picked === "string" && picked !== this.recorded) {
      this.recorded = picked;
      recordTheme(picked).catch(() => {}); // tried again on the next pick
    }
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    // Another tab picked in this space (a click, a key) while a panel is maximized: the panel
    // goes back to its side so the tab shows, and the tab gets the keyboard. Another space
    // shows its own panel state (syncPanel).
    const switched = Boolean(space) && this.space !== undefined && space.id !== this.space;
    if (!switched && this.selected && selected && selected !== this.selected && find(layout(), "chat-view")?.hidden) {
      this.restore(find(layout(), "panel"));
      this.focusWork(cx);
    }
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const ticket = spaceTicket();
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, find(root, "chat-view"), [...enabled, ...MINE], cx);
    // Never an empty work area: the chat comes back once the maximized panel closes.
    if (panel?.hidden && find(root, "chat-view")?.hidden) this.restore(panel);
    // Icons only, named by their tooltip: the tabs get the room.
    // `warn`: an amber dot on the corner, and the tooltip says why.
    const panelButton = (id, label, icon, warn = "") => {
      const on = panel && !panel.hidden && body?.active === id;
      return div().id(`panel-${id}`).size(28).flex_none().flex().items_center().justify_center().rounded(7).relative()
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
        .tooltip(warn ? `${label} · ${warn}` : label).accessibility_label(label)
        .on_click((_e, cx) => this.toggle(id, cx)).child(svg(icon).size(15))
        .when(Boolean(warn), el => el.child(div().absolute().top(4).right(4).size(6).rounded(3).bg(t.ansi3)));
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      // In a ticket's space: its id, which opens it in the Tickets panel.
      .when(Boolean(ticket), el => el.child(div().id("space-ticket").h(28).px(8).gap(6).flex_none().flex().items_center().rounded(7)
        .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
        .tooltip(`Open #${ticket} in Tickets (prefix o)`).accessibility_label(`Open ticket ${ticket}`)
        .on_click((_e, cx) => this.openTicket(ticket, cx))
        .child(svg("mods/tickets/tickets.svg").size(15))
        .child(div().font_family(settings().font_family || "JetBrains Mono").text_size(12).child(`#${ticket}`))))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Diff", "mods/changes/changes.svg")))
      .child(panelButton("usage", "Usage", "mods/usage/usage.svg"))
      .child(panelButton("tickets", "Tickets", "mods/tickets/tickets.svg"))
      .when(WORK, el => el.child(panelButton("machines", "Machines", "mods/machines/machines.svg", outdatedMachines())))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
