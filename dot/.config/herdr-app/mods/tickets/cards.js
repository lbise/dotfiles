// The Tickets mod's props.view "cards" (layouts/leo-tickets.json's sidebar, under leo-sidebar's Work list):
// "No home yet", my Redmine tickets In Progress that claim no clone (work.js). A click opens
// one in the Tickets side panel (shared "tickets.open", then tickets.open: main.js). The block sizes itself
// to its rows, 0px when there are none.
// It also tells when a sanity run ends (a toast that opens the ticket: ended()).
// The block is always in the layout, so it also probes stale machines through shared "machines.reports" as the
// Machines mod does (probe.py from mods/machines; the ticket machines, main.js hosts(): the laptop, which only this
// block probes, and shared "machines.hosts"), merges the reports
// into shared "tickets.work", and names the space in a clone a ticket claims "#id subject" (space.rename; no other),
// which the Work list reads. The ticket's own space on that machine (Start work's) wins: another space is renamed
// only when there is none, else both would carry the name.
// shortcut: Machines and this block can probe the same stale host at once (each knows only its own
// probes); share a "probing since" mark if the double probes matter.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, exec, notify, panes, readTextFile, run, setShared, settings, shared, spaces, theme } from "herdr";
import { keyOf, merge, sanityEnded, ticketSpaces } from "./work.js";

export const OPEN = "tickets.open"; // { key, at }: the ticket a card asked the side panel to show
const SETTLE_MS = 80; // as leo-tabs: a mod shown by a layout change hears commands once drawn

const REPORTS = "machines.reports";
const WORK = "tickets.work";
export const TICK_MS = 20 * 1000; // how often stale reports, the list's age and space names are checked
const POLL_MS = 3 * 60 * 1000; // as Machines: a report this old is probed again
const LIST_MS = 5 * 60 * 1000; // the Redmine list is read again this often
const TIMEOUT_MS = 60000;
const IN_PROGRESS = "In Progress";
const BLOCK = "ticket-cards"; // this block's id in layouts/leo-tickets.json
const HEAD = 36, ROW = 30, PAD = 10, MAX_ROWS = 5; // its header, rows and bottom padding (design px)

const mono = () => settings().font_family || "JetBrains Mono";
const inside = (path, root) => !!path && (path === root || path.startsWith(`${root}/`));

export class CardsView {
  constructor(tickets) {
    this.tickets = tickets; // the mod's view: its sources, results and load()
    this.probing = new Set();
    this.listedAt = 0;
    this.merged = ""; // the reports last merged, as "host@at,..."
  }

  /** Every TICK_MS (and once the sources are read): the list, stale probes, space names. */
  tick(cx) {
    const source = this.source();
    if (source && Date.now() - this.listedAt > LIST_MS) {
      this.listedAt = Date.now();
      this.tickets.load(source, cx);
    }
    cx.spawn(async (cx) => {
      const reports = /** @type {Record<string, any>} */ (shared(REPORTS) || {});
      const due = [...this.tickets.hosts().values()]
        // A report of another machine with that host (the laptop's WSL machine switched) is stale too.
        .filter(({ host, name }) => name && !this.probing.has(host)
          && (Date.now() - (reports[host]?.at || 0) >= POLL_MS || (reports[host]?.on && reports[host].on !== name)));
      if (!due.length) return;
      // Read again each round: a reload keeps this view, and probe.py may have changed.
      this.script = (await readTextFile(`${appHome()}/mods/machines/probe.py`).catch(() => "")) || this.script;
      if (!this.script) return;
      for (const { host, name } of due) this.probe(host, name, cx);
    });
    // Once the list is in, so a space is not named "#id" first, then "#id subject".
    if (source && this.tickets.results[source.name]?.state === "loading") return;
    for (const c of this.cards()) {
      const name = `#${c.id}${c.ticket ? ` ${c.ticket.title}` : ""}`;
      if (c.space && c.space.name !== name) run("space.rename", { id: c.space.id, name });
    }
  }

  /** Probes `host` (Herdr machine `name`) and shares the result, as Machines' probe() does. */
  probe(host, name, cx) {
    this.probing.add(host);
    cx.spawn(async (cx) => {
      let found;
      try {
        const r = await exec("python3", ["-c", this.script], { on: name, timeout: TIMEOUT_MS });
        if (r.code !== 0) throw new Error((r.stderr || `exit ${r.code}`).trim().split("\n").pop());
        found = { at: Date.now(), on: name, report: JSON.parse(r.stdout) };
      } catch (error) {
        // The last report stays, as Machines keeps it.
        found = { at: Date.now(), on: name, error: String(error.message || error).split("\n")[0], report: /** @type {any} */ (shared(REPORTS) || {})[host]?.report };
      }
      this.probing.delete(host);
      setShared(REPORTS, { .../** @type {object} */ (shared(REPORTS) || {}), [host]: found });
      cx.notify();
    });
  }

  /** Merges reports that changed into shared "tickets.work"; written only when it changed. */
  sync() {
    const reports = /** @type {Record<string, any>} */ (shared(REPORTS) || {});
    const sig = Object.entries(reports).map(([host, e]) => `${host}@${e?.at}`).join();
    if (sig === this.merged) return;
    this.merged = sig;
    this.ended(reports);
    const next = merge(shared(WORK), reports);
    if (JSON.stringify(next) !== JSON.stringify(shared(WORK) ?? null)) setShared(WORK, next);
  }

  /** A toast for each sanity run that ended since the last report of its machine (whoever probed it): its result,
   *  where, and the ticket of its clone (claimed, else last on), which a click opens (leo-tabs.open-ticket-<id>). Runs
   *  that ended before this window saw them running are not told. */
  ended(reports) {
    const first = !this.reports;
    this.reports ||= {};
    for (const [host, e] of Object.entries(reports)) {
      if (!e?.report || e.error) continue;
      const before = this.reports[host];
      this.reports[host] = e.report;
      if (first || !before) continue;
      const work = /** @type {any} */ (shared(WORK)) || {}, source = this.source();
      for (const { path, sanity } of sanityEnded(before, e.report)) {
        const key = keyOf(host, path), id = work.claims?.[key] ?? work.last?.[key] ?? null;
        const title = id && (source && this.tickets.results[source.name]?.value || []).find((x) => String(x.ref) === id)?.title;
        const failed = sanity.failed?.length || 0, done = sanity.state === "done";
        notify({
          title: `Sanity ${failed ? `${failed} failed` : done ? "passed" : "stopped"}: ${sanity.name}`,
          body: [this.tickets.where(host, path), id && `#${id}${title ? ` ${title}` : ""}`].filter(Boolean).join(" · "),
          level: failed ? "error" : done ? "success" : "warning",
          ...(id && { action: { name: `leo-tabs.open-ticket-${id}` } }),
        });
      }
    }
  }

  /** The Redmine source this window can run. */
  source() {
    return this.tickets.shown().find((s) => s.kind === "redmine");
  }

  /** Every claimed clone (its ticket, folder, machine and space there), then the tickets In Progress with no claim. */
  cards() {
    const source = this.source();
    const list = (source && this.tickets.results[source.name]?.value) || [];
    const byId = new Map(list.map((x) => [String(x.ref), x]));
    const hosts = this.tickets.hosts();
    const all = spaces(), every = panes();
    // A space is in a folder when it starts there or one of its terminals is there now.
    const isIn = (s, root) => {
      const tabs = new Set(s.tabs.map((tab) => tab.id));
      return inside(s.folder, root) || every.some((p) => tabs.has(p.tab) && inside(p.cwd, root));
    };
    const out = [];
    for (const [key, id] of Object.entries(/** @type {any} */ (shared(WORK))?.claims || {})) {
      const at = key.indexOf(":"), folder = { host: key.slice(0, at), root: key.slice(at + 1) }, machine = hosts.get(folder.host);
      if (!machine) continue; // released machines keep their claims: only listed ones count
      const on = machine.name ? all.filter((s) => s.machine === machine.name) : [];
      const space = ticketSpaces(on, id)[0] || on.find((s) => isIn(s, folder.root)) || null;
      out.push({ id, ticket: byId.get(id), folder, machine, space });
    }
    for (const x of list) {
      if (x.status === IN_PROGRESS && !x.closed && !out.some((c) => c.id === String(x.ref))) out.push({ id: String(x.ref), ticket: x });
    }
    return out;
  }

  /** Shows the ticket in the Tickets side panel. */
  open(c, cx) {
    if (!c.ticket) return;
    setShared(OPEN, { key: c.ticket.key, at: Date.now() });
    run("layout.select", { stack: "panel-body", child: "tickets" });
    run("layout.show", { id: "panel" });
    // The panel's copy may only start now: it also reads the request when it starts.
    cx.timer.after(SETTLE_MS, () => run("tickets.open"));
  }

  render() {
    const t = theme();
    this.sync();
    const rows = this.cards().filter((c) => !c.folder);
    const source = this.source();
    const error = source && this.tickets.results[source.name]?.error;
    this.fit(rows.length + (error ? 1 : 0));
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13).border_t(1).border_color(t.border)
      .child(h_flex().h(HEAD).flex_none().pt(4).pl(16).pr(10).gap(8).items_center().text_size(11.5).text_color(t.dim)
        .child("No home yet")
        .child(div().font_family(mono()).text_size(11).child(String(rows.length))))
      .when(!!error, (el) => el.child(div().h(ROW).px(16).text_size(12).text_color(t.ansi1).truncate().child(error)))
      .child(v_flex().id("ticket-rows").flex_1().min_h(0).px(10).pb(PAD).gap(1).overflow_y_scrollbar()
        .children(rows.map((c) => h_flex().id(`tc-${c.id}`).h(ROW).px(8).gap(8).items_center().rounded(6).min_w(0).cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip("Open in the Tickets panel")
          .on_click((_e, cx) => this.open(c, cx))
          .child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.muted).child(`#${c.id}`))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(c.ticket?.title || "")))));
  }

  /** Sizes this block to its rows, none at all when empty (0px, not hidden: a hidden block never starts). */
  fit(rows) {
    const px = rows ? HEAD + Math.min(rows, MAX_ROWS) * (ROW + 1) + PAD : 0;
    if (px === this.px) return;
    this.px = px;
    run("layout.resize", { id: BLOCK, px });
  }
}
