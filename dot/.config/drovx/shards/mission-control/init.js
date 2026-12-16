const ui = require("@rune/ui");
const kit = require("@drovx/kit");
const host = require("@drovx/host");

const run = kit.resource(async () => {
  const data = await kit.runJSON(["bash", "snapshot.sh"], { timeout: 8 });
  if (!data || !Array.isArray(data.tickets)) throw new Error("Unexpected factory status. Update factory-status on the host.");
  return data;
}, { every: 10000 });

const stages = {
  reserved: ["Reserved", "neutral"], pilot: ["Assigned", "info"],
  ready: ["Review queued", "info"], review: ["In review", "info"],
  reviewed: ["Reviewed", "success"], integrating: ["Verifying", "info"],
  merged: ["Merged", "success"], abandoned: ["Stopped", "neutral"],
  blocked: ["Blocked", "danger"],
};

function describe(t) {
  let [label, tone] = stages[t.stage] || ["Unknown", "warning"];
  let note = "";
  if (t.stage === "blocked") {
    note = t.detail || "Check the blocker in Flight Control.";
    if (/factory-reviewer/i.test(note) && /not approved/i.test(note)) {
      note = "Ask Flight Control to retry the review and authorize the reviewer when prompted.";
    }
  }
  if (t.stage === "reviewed" && t.policy !== "auto") {
    label = "Approval needed";
    tone = "warning";
    if (t.detail && t.detail !== "needs operator approval") {
      label = "Check required";
      note = t.detail;
    } else {
      note = "Validate the reviewed change in Flight Control.";
    }
  }
  if (t.stage === "pilot" || t.stage === "review") {
    if (["failed", "aborted", "interrupted"].includes(t.detail)) {
      label = t.detail === "failed" ? "Failed" : "Interrupted";
      tone = "danger";
      note = "Check the task in Flight Control before resuming.";
    } else if (t.detail === "completed") {
      label = "Reported";
      note = "Waiting for Flight Control to process the result.";
    } else if (t.detail === "holds build lock") {
      label = "Building";
    } else if (t.detail === "waiting for build lock") {
      label = "Build queued";
    } else if (t.last) {
      note = "Last " + (t.tool ? t.tool + " action" : "activity") + " · " + kit.ago(Date.parse(t.last));
    } else {
      note = t.started ? "Started " + kit.ago(Date.parse(t.started)) + " · No completion recorded" : "Activity unavailable";
    }
  }
  const group = ["danger", "warning"].includes(tone) ? "Needs you" :
    ["merged", "abandoned"].includes(t.stage) ? "Finished" : "In flight";
  return { t, label, tone, note, group };
}

function ticket({ t, label, tone, note }) {
  const url = "https://github.com/lbise/drovx/issues/" + encodeURIComponent(t.id);
  const info = [t.policy === "auto" ? "Auto merge" : "Manual merge"];
  if (t.model) info.push(t.model.split("/").pop());
  if (t.started && t.ended) info.push(Math.max(1, Math.round((Date.parse(t.ended) - Date.parse(t.started)) / 60000)) + " min");
  return kit.card({ key: "issue-" + t.id, gap: 6, help: "Open #" + t.id + " on GitHub",
    onPress: () => host.open(url) }, [
    ui.row({ w: "full", align: "center", gap: 8 }, [
      kit.meta("#" + t.id, { mono: true, color: "text" }),
      kit.chip(label, tone),
      ui.spacer(),
      !!t.sha && kit.meta(t.sha, { mono: true }),
      kit.icon("arrow-up-right"),
    ]),
    kit.body(t.title, { w: "full", weight: "medium", maxLines: 2 }),
    !!note && kit.meta(note.replace(/\b[a-f0-9]{40}\b/g, s => s.slice(0, 8)),
      { w: "full", noWrap: false, wrap: true, maxLines: 9, help: t.stage === "blocked" ? t.detail : note }),
    kit.meta(info.join("  ·  "), { w: "full", truncate: true }),
  ]);
}

function metric(name, value) {
  return ui.col({ grow: 1, gap: 3 }, [
    kit.label(name), kit.body(String(value), { weight: "semibold", tabular: true }),
  ]);
}

function board(d) {
  const rows = d.tickets.map(describe);
  const used = rows.filter(row => row.group !== "Finished").length;
  const merged = d.tickets.filter(t => t.stage === "merged").length;
  const reported = d.tickets.filter(t => t.tokens != null && t.cost != null);
  const tokens = reported.reduce((sum, t) => sum + t.tokens, 0);
  const cost = reported.reduce((sum, t) => sum + t.cost, 0);
  return ui.col({ w: "full", gap: 16 }, [
    ui.row({ w: "full", gap: 8, align: "center" }, [
      kit.icon("git-branch"), kit.body(d.project, { weight: "medium", grow: 1, minW: 0, truncate: true }),
      !!d.host && kit.meta(d.host, { mono: true }),
    ]),
    ui.row({ w: "full", gap: 12 }, [
      metric("Slots used", used + " / " + d.slots),
      metric("Started", rows.length + " / " + d.total),
      metric("Merged", merged),
    ]),
    kit.rule(),
    ...["Needs you", "In flight", "Finished"].map(name => {
      const group = rows.filter(row => row.group === name);
      return group.length ? kit.section(name, group.length, group.map(ticket)) : null;
    }),
    reported.length > 0 && ui.col({ w: "full", gap: 6 }, [
      kit.rule(),
      kit.meta("Reported pilot usage · " + reported.length + " of " + rows.length),
      kit.body((tokens >= 1000000 ? (tokens / 1000000).toFixed(2) + "M" : tokens >= 1000 ? (tokens / 1000).toFixed(1) + "k" : tokens) +
        " tokens   ·   $" + cost.toFixed(2), { tabular: true }),
    ]),
  ]);
}

module.exports = {
  render() {
    const stale = run.error && run.data;
    return kit.panel({ title: "Mission Control", resource: run,
      status: stale ? { text: "Last known state", tone: "warning" } : kit.status(run) }, [
      !!stale && kit.failure("Refresh failed", run.error, () => run.reload(), run.loading),
      kit.states(run, board, { failed: "Factory unavailable", empty: "No tickets in flight",
        hint: "Start a run with /skill:factory in the drovx checkout.", isEmpty: d => !d.tickets.length }),
    ]);
  },
  saveHotState() { return run.save(); },
  loadHotState(state) { run.restore(state); },
};
