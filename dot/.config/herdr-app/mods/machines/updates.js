// Updates belong to the Machines mod; the sidebar footer keeps the monitor alive, even with no panel open.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, exec, hc, layout, openOverlay, readTextFile, run, settings, setShared, shared, theme, updates } from "herdr";
import { iconButton, primaryButton, spinner, textButton } from "./ui.js";

const JOBS = "machines.update-jobs", REQUESTS = "machines.update-requests";
const REPORTS = "machines.reports", CHECK = "machines.update-check";
const quote = s => "'" + s.replace(/'/g, "'\\''") + "'";
// The machines the Machines panel handles (its "machines.hosts"); this computer is not one of them.
export const updateHosts = () => shared("machines.hosts") ?? [];
export const updateJobs = () => shared(JOBS) ?? {};
export const pendingUpdates = () => updateHosts().filter(h => shared(REPORTS)?.[h.host]?.report?.outdated?.length);

export function requestUpdate(hosts) {
  setShared(REQUESTS, [...new Set([...(shared(REQUESTS) ?? []), ...hosts])]);
}

const SELECTED = "machines.update-selected", WINDOW = "machines.update-window";
export const selectedUpdate = () => shared(SELECTED) ?? null;

/** Show the window on `selected`'s console (null: none). A window's layout is fixed once open and
 * `layout.select` only reaches the main layout, so switching console rebuilds the window, in place. */
export function openUpdates(selected = null) {
  setShared(SELECTED, selected && updateJobs()[selected]?.address ? selected : null);
  setShared("machines.update-open", true);
}

/** At start (and after a layout switch, which closes windows), no window is open, whatever shared.json says. */
export function forgetUpdatesWindow() { setShared(WINDOW, null); }

// Build the window from the persistent footer, not from a view the rebuild would destroy.
export function presentUpdates(cx) {
  if (!shared("machines.update-open")) return;
  setShared("machines.update-open", null);
  showUpdates();
  // The rebuilt window holds the new consoles; retiring the old ones cannot close it.
  const retired = shared("machines.update-retired") ?? [];
  setShared("machines.update-retired", []);
  if (retired.length) cx.spawn(async () => {
    for (const address of retired) {
      await hc(["kill", address]).catch(() => {});
      await hc(["rm", address]).catch(() => {});
    }
  });
}

// Design px of the window's parts, so its top block fits its rows exactly (no inner scroll to clip a row).
const PAD = 12, HEAD = 28, ROW = 52, TABS = 28;

/** The top block's height: header, the machine list, the console tabs. */
function headerHeight() {
  const rows = Math.max(1, updateHosts().length);
  return PAD + HEAD + PAD + rows * ROW + 2
    + (Object.keys(updateJobs()).length ? PAD + TABS : 0) + PAD;
}

/** One window, one key: opening it again replaces the open one in place, with no closed frame between. */
function showUpdates() {
  const selected = selectedUpdate(), address = selected && updateJobs()[selected]?.address;
  setShared(WINDOW, openOverlay({ kind: "window", key: "machine-updates", width: 860, height: 0.88, // a share of Herdr's window: never taller than it
    layout: { id: "updates", type: "column", children: [
      { id: "updates-header", type: "block", size: { px: headerHeight() }, content: { mod: "machines", props: { updates: true } } },
      address ? { id: `updates-console-${address.replace(/[^\w-]/g, "-")}`, type: "block", content: { terminal: address } }
        : { id: "updates-empty", type: "block", content: { mod: "machines", props: { updatesEmpty: true } } },
    ] } }));
}

export class UpdateMonitor {
  constructor() { this.busy = false; this.probing = new Set(); this.at = 0; }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!shared("machines.update")) setShared("machines.update", {
        machines: '"$HOME/.scripts/dotfiles" update\n"$HOME/.scripts/pi_update.sh"',
      });
      this.forgetUnhandled();
      const requests = shared(REQUESTS) ?? [];
      if (requests.length) setShared(REQUESTS, []);
      await Promise.all(requests.map(host => this.start(host)));
      await Promise.all(Object.entries(updateJobs()).filter(([, j]) => j.state === "running" && j.address).map(async ([host, job]) => {
        const r = await hc(["get", job.address, "--json"]);
        if (r.code !== 0) return; // A disconnected machine is not a failed update.
        const terminal = JSON.parse(r.stdout);
        let code = terminal.state === "finished" ? terminal.exit_code ?? 1 : null;
        if (code === null && job.result) {
          const h = updateHosts().find(h => h.host === host);
          const result = await exec("bash", ["-lc", `cat "$HOME/.local/state/herdr-updates/${job.result}" 2>/dev/null`], { on: h?.name, timeout: 5000 });
          if (result.code === 0 && /^\d+$/.test(result.stdout.trim())) code = Number(result.stdout.trim());
        }
        if (code === null) return;
        this.job(host, { ...job, state: code === 0 ? "done" : "failed", code });
        await this.probe(updateHosts().find(h => h.host === host));
      }));
      const every = !!shared(CHECK);
      if (every) setShared(CHECK, false);
      await Promise.all(updateHosts().filter(h => every || Date.now() - (shared(REPORTS)?.[h.host]?.at ?? 0) > 180000).map(h => this.probe(h)));
    } finally { this.busy = false; }
  }
  /** Drop jobs of machines no longer handled (e.g. the laptop, before it left Updates), and retire their shells
   * once the window no longer shows them. With no machine list yet, keep everything. */
  forgetUnhandled() {
    const hosts = updateHosts(), jobs = updateJobs();
    const gone = Object.keys(jobs).filter((host) => hosts.length && !hosts.some((h) => h.host === host));
    if (!gone.length) return;
    setShared(JOBS, Object.fromEntries(Object.entries(jobs).filter(([host]) => !gone.includes(host))));
    const addresses = gone.map((host) => jobs[host].address).filter(Boolean);
    if (addresses.length) setShared("machines.update-retired", [...(shared("machines.update-retired") ?? []), ...addresses]);
    const selected = selectedUpdate();
    if (shared(WINDOW)) openUpdates(gone.includes(selected) ? null : selected);
  }
  job(host, job) { setShared(JOBS, { ...updateJobs(), [host]: job }); }
  async start(host) {
    if (updateJobs()[host]?.state === "running") return;
    const h = updateHosts().find(h => h.host === host);
    if (!h?.name) {
      this.job(host, { state: "failed", error: "Machine target unavailable; reconnect before updating." });
      return;
    }
    const scripts = shared("machines.update") ?? {};
    const script = scripts.machines;
    if (!script?.trim()) return;
    const previous = updateJobs()[host];
    this.job(host, { state: "running", at: Date.now() });
    try {
      // Keep a shell alive after recording the result: Herdr closes terminal windows when their process exits.
      const command = script;
      const result = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
      // Herdr's shells hold an agent without keys (gpg-agent's, or WSL's own); the keys are behind the link the
      // latest ssh login made (scripts/herdr-socklink.sh), as the probe also finds (probe.py fetch()).
      const agent = 'link="/tmp/socklink-$(id -u)/herdr"; ssh-add -l >/dev/null 2>&1 || { [ -S "$link" ] && export SSH_AUTH_SOCK="$link"; }; ';
      const wrapper = agent + `mkdir -p "$HOME/.local/state/herdr-updates"; bash -e -c ${quote(command)}; code=$?; printf "%s" "$code" > "$HOME/.local/state/herdr-updates/${result}"; echo "Update exited with $code"; exec bash -l`;
      const r = await hc(["run", "--bg", "--no-parent", "--no-notify", "--json", ...(h.name ? ["--on", h.name] : []), "bash", "-lc", wrapper]);
      if (r.code !== 0) throw new Error(r.stderr || r.stdout);
      this.job(host, { state: "running", address: JSON.parse(r.stdout).address, result, at: Date.now() });
      if (previous?.address) setShared("machines.update-retired", [...(shared("machines.update-retired") ?? []), previous.address]);
      openUpdates(host);
    } catch (e) { this.job(host, { state: "failed", address: previous?.address, error: String(e.message ?? e) }); }
  }
  async probe(h) {
    if (!h?.name || this.probing.has(h.host)) return;
    this.probing.add(h.host);
    try {
      const script = await readTextFile(`${appHome()}/mods/machines/probe.py`);
      const r = await exec("python3", ["-c", script], { on: h.name, timeout: 60000 });
      if (r.code !== 0) throw new Error(r.stderr);
      setShared(REPORTS, { ...(shared(REPORTS) ?? {}), [h.host]: { at: Date.now(), report: JSON.parse(r.stdout) } });
    } catch (e) {
      setShared(REPORTS, { ...(shared(REPORTS) ?? {}), [h.host]: { ...shared(REPORTS)?.[h.host], at: Date.now(), error: String(e.message ?? e) } });
    } finally { this.probing.delete(h.host); }
  }
}

const mono = () => settings().font_family || "JetBrains Mono";
const ICON = (name, size) => svg(`mods/machines/icons/${name}.svg`).size(size).flex_none();
const shortName = (h) => h.host.replace(/^ch03wx/, "");
const subName = (h) => h.nick ?? "";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}

/** Where a machine stands, for its row: { text, color, dot }. `dot` null while it updates (a spinner instead). */
function status(t, h, job, probed) {
  if (job?.state === "running") return { text: "Updating…", color: t.muted, dot: null };
  if (job?.state === "failed") return { text: job.error ?? `Update failed · exit ${job.code}`, color: t.ansi1, dot: t.ansi1 };
  if (!h.name) return { text: "Not in Herdr", color: t.ansi1, dot: t.dim };
  if (probed?.error) return { text: "Unreachable", color: t.ansi1, dot: t.dim };
  if (!probed?.report) return { text: "Checking…", color: t.muted, dot: t.dim };
  const outdated = probed.report.outdated ?? [];
  if (outdated.length) return { text: outdated.join(" · "), color: t.ansi3, dot: t.ansi3 };
  return { text: job?.state === "done" ? "Updated · up to date" : "Up to date", color: t.muted, dot: t.foreground };
}

/** The sidebar footer: Settings (with Herdr's own update dot), and Updates, amber with a count while any machine is behind. */
export function footerView() {
  const t = theme(), count = pendingUpdates().length;
  const running = Object.values(updateJobs()).some((j) => j.state === "running");
  const rail = (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160; // as workspace-chrome decides
  const item = (id, tip) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(8).relative().cursor_pointer()
    .when(rail, (el) => el.w(32).px(0).justify_center()).tooltip(tip).accessibility_label(tip);
  const ready = div().size(6).rounded_full().bg(t.accent);
  const settingsItem = item("settings", "Settings").text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(() => run("app.settings"))
    .child(svg("mods/workspace-chrome/settings.svg").size(14).flex_none())
    .when(!rail, (el) => el.child("Settings"))
    .when(Boolean(updates().app.ready), (el) => el.child(rail ? ready.absolute().top(5).right(6) : ready));
  const tip = count ? `${count} machine${count > 1 ? "s" : ""} to update` : running ? "Updates running" : "Machine updates";
  const updatesItem = item("global-updates", tip).gap(7).on_click(() => openUpdates())
    .when(count > 0, (el) => el.bg(t.ansi3 + "26").text_color(t.ansi3).hover((s) => s.bg(t.ansi3 + "40")))
    .when(!count, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .child(running ? spinner(t) : ICON("arrow-up", 14))
    .when(!rail, (el) => el.child("Updates"))
    .when(count > 0 && !rail, (el) => el.child(div().font_family(mono()).text_size(12).child(String(count))))
    .when(count > 0 && rail, (el) => el.child(div().absolute().top(5).right(6).size(6).rounded_full().bg(t.ansi3)));
  return h_flex().size_full().px(8).gap(4).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
    .when(rail, (el) => el.flex_col().px(0).py(4).justify_center())
    .child(settingsItem).when(!rail, (el) => el.child(div().flex_1())).child(updatesItem);
}

export function updatesView(empty = false) {
  const t = theme(), selected = selectedUpdate();
  if (empty) return v_flex().size_full().items_center().justify_center().gap(4).bg(t.background).border_t(1).border_color(t.border)
    .child(div().text_color(t.muted).text_size(13).child(Object.keys(updateJobs()).length ? "Pick a tab to see its output" : "No updates yet"))
    .child(div().text_color(t.dim).text_size(12).child("Each machine's update runs in its own shell, shown here."));
  const jobs = updateJobs(), hosts = updateHosts(), reports = shared(REPORTS) ?? {};
  const usable = (h) => h.name && !reports[h.host]?.error;
  const actionable = pendingUpdates().filter((h) => usable(h) && jobs[h.host]?.state !== "running");
  const runningCount = Object.values(jobs).filter((j) => j.state === "running").length;
  const summary = runningCount ? `${runningCount} running` : actionable.length ? `${actionable.length} of ${hosts.length} to update` : "All up to date";

  const header = h_flex().h(HEAD).flex_none().items_center().gap(8)
    .child(div().font_semibold().child("Updates"))
    .child(div().text_size(12).text_color(t.muted).child(summary))
    .child(div().flex_1())
    .when(actionable.length > 0, (el) => el.child(primaryButton(t, "update-all", `Update all (${actionable.length})`,
      () => requestUpdate(actionable.map((h) => h.host)))))
    .child(iconButton(t, "updates-check", "refresh", "Check every machine again", () => setShared(CHECK, true)))
    .child(iconButton(t, "updates-close", "close", "Close", () => { closeOverlay(shared(WINDOW)); setShared(WINDOW, null); }));

  const rows = hosts.map((h, i) => {
    const job = jobs[h.host], s = status(t, h, job, reports[h.host]);
    const behind = !!reports[h.host]?.report?.outdated?.length;
    const action = job?.state === "running" ? null
      : job?.state === "failed" ? textButton(t, `update-${h.host}`, "Retry", () => requestUpdate([h.host]), { icon: "refresh", enabled: !!usable(h) })
      : textButton(t, `update-${h.host}`, "Update", () => requestUpdate([h.host]), { icon: "home", enabled: !!usable(h) })
        .when(behind && !!usable(h), (el) => el.text_color(t.foreground));
    return h_flex().id(`update-row-${h.host}`).h(ROW).flex_none().px(12).gap(10).items_center()
      .when(i > 0, (el) => el.border_t(1).border_color(t.border))
      .when(selected === h.host, (el) => el.bg(t.selected))
      .child(s.dot ? div().size(7).rounded(4).flex_none().bg(s.dot) : spinner(t))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_none().font_semibold().child(shortName(h)))
          .when(!!subName(h), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(subName(h)))))
        .child(div().min_w(0).truncate().text_size(12).text_color(s.color).tooltip(s.text).child(s.text)))
      .when(!!job?.address, (el) => el.child(iconButton(t, `output-${h.host}`, "terminal", "Show its output",
        () => openUpdates(h.host), { on: selected === h.host })))
      .when(!!action, (el) => el.child(action));
  });

  const tabs = Object.entries(jobs).map(([host, j]) => {
    const h = hosts.find((x) => x.host === host) ?? { host };
    const color = j.state === "done" ? t.ansi2 : j.state === "failed" ? t.ansi1 : null;
    const on = selected === host;
    const word = j.state === "done" ? "Passed" : j.state === "failed" ? "Failed" : "Running";
    return h_flex().id(`console-${host}`).h(TABS).px(10).gap(6).flex_none().items_center().rounded(7).border(1).text_size(12)
      .border_color(on ? (color ?? t.input) : color ? color + "59" : t.border)
      .bg(color ? color + (on ? "33" : "1a") : on ? t.selected : "#00000000")
      .text_color(color ?? (on ? t.foreground : t.muted))
      .when(!!j.address, (el) => el.cursor_pointer().hover((s) => s.bg(color ? color + "40" : t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); openUpdates(host); }))
      .child(j.state === "running" ? spinner(t) : div().size(6).rounded(3).bg(color))
      .child(div().font_medium().child(shortName(h)))
      .child(div().opacity(0.85).child(word));
  });

  return v_flex().size_full().p(PAD).gap(PAD).bg(t.background).text_color(t.foreground).text_size(13).overflow_hidden()
    .child(header)
    .child(v_flex().flex_none().rounded(10).border(1).border_color(t.border).overflow_hidden()
      .when(!hosts.length, (el) => el.child(h_flex().h(ROW).px(12).text_color(t.muted).child("Looking for machines…")))
      .children(rows))
    .when(tabs.length > 0, (el) => el.child(h_flex().h(TABS).flex_none().gap(6).items_center().children(tabs)));
}
