const ui = require("@rune/ui");
const kit = require("@drovx/kit");
const host = require("@drovx/host");

const command = ["bash", "snapshot.sh"];
let selected = null;
let drafts = {};
let sending = null;
let fresh = false;

const run = kit.resource(async () => {
  const data = await kit.runJSON(command, { timeout: 8 });
  if (!data || !Array.isArray(data.tickets)) throw new Error("Update factory-status on the host.");
  // A new question, even on the same ticket, never inherits the previous answer.
  const keep = {};
  for (const t of data.tickets) {
    const q = t.attention;
    if (!q || !q.requestId || q.reply) continue;
    const key = requestKey(data, t);
    if (drafts[key]) keep[key] = drafts[key];
  }
  drafts = keep;
  fresh = true;
  return data;
}, { every: 10000 });

const stages = {
  reserved: "Reserved", pilot: "Assigned", ready: "Review queued", review: "In review",
  reviewed: "Reviewed", integrating: "Verifying", postmerge: "Merged locally", merged: "Merged", abandoned: "Stopped", blocked: "Blocked",
};
const requests = { choice: "Decision", evidence: "Test results", confirmation: "Confirm in chat" };
const receipts = {
  queued: ["Queued", "Waiting for Flight Control to pick up your reply."],
  received: ["Received", "Flight Control received your reply. No outcome yet."],
  resolved: ["Resolved", "Flight Control resolved this request."],
  rejected: ["Rejected", "Ask Flight Control for a new request before replying again."],
};
const requestKey = (d, t) => JSON.stringify([d.runId, t.id, t.attention.requestId]);
const meta = (words, color) => kit.meta(words, { w: "full", wrap: true, noWrap: false, color: color || "muted" });
const body = (words, props) => kit.body(words, Object.assign({ w: "full", wrap: true, selectable: true }, props));
const done = t => t.stage === "merged" || t.stage === "abandoned";
const failed = t => ["pilot", "review"].includes(t.stage) && ["failed", "interrupted", "aborted"].includes(t.detail);

function status(t, reply) {
  const q = t.attention;
  if (done(t)) return ["Finished", stages[t.stage], t.stage === "merged" ? "success" : "neutral"];
  // The response belongs to a question. Its outcome is not the ticket's status.
  if (reply && ["queued", "received"].includes(reply.state))
    return ["Replies", receipts[reply.state][0], "info"];
  if (q && q.kind === "waiting") return ["Waiting", q.relatedTicket ? "Waiting on #" + q.relatedTicket : "Waiting", "neutral"];
  if (q && !reply && q.kind === "choice" && q.instructions) return ["Needs you", "Action", "warning"];
  if (q && !reply && requests[q.kind]) return ["Needs you", requests[q.kind], "warning"];
  if (failed(t)) return ["Check in chat", t.detail === "failed" ? "Failed" : "Interrupted", "danger"];
  if (t.stage === "blocked") return ["Check in chat", "Blocked", "danger"];
  const a = t.activity;
  if (t.stage === "postmerge") return ["Waiting", "Checks pending", "neutral"];
  if (t.stage === "reviewed" && a && a.kind === "verifying") return ["In progress", "Verifying", "info"];
  if (t.stage === "reviewed" && a && a.kind === "waiting") return ["Waiting", "Waiting", "neutral"];
  if (t.stage === "reviewed" && t.policy !== "auto") return ["Check in chat", "Reviewed", "warning"];
  if (t.detail === "holds build lock") return ["In progress", "Build slot held", "info"];
  if (t.detail === "waiting for build lock") return ["Waiting", "Build queued", "neutral"];
  if (a && a.kind === "waiting") return ["Waiting", "Waiting", "neutral"];
  if (t.detail === "completed" || (a && a.kind === "reported")) return ["In progress", "Reported", "info"];
  const activity = { building: "Building", testing: "Testing", reviewing: "In review", verifying: "Verifying" };
  if (a && a.kind === "working" && !a.since) return ["In progress", "Working", "info"];
  return ["In progress", (a && activity[a.kind]) || stages[t.stage] || "Unknown", "info"];
}

// Only the backend can bind a request to an owner, stage and clean revision.
function canAnswer(d, t) {
  const q = t.attention;
  return d.version === 2 && d.runId && q && q.requestId && !q.reply && !done(t) &&
    (q.kind === "choice" && Array.isArray(q.options) && q.options.length >= 2 ||
     q.kind === "evidence" && q.instructions ||
     q.kind === "confirmation" && t.stage === "reviewed" && t.policy === "manual" &&
       /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(t.revision || ""));
}

function validNote(note) {
  if (!note || !note.trim() || note.length > 4096) return false;
  return encodeURIComponent(note).replace(/%../g, "x").length <= 4096;
}

async function send(d, t, draft) {
  const q = t.attention;
  const key = requestKey(d, t);
  if (sending || !fresh || run.error || d !== run.data || !canAnswer(d, t) || draft.receipt) return;
  const payload = { runId: d.runId, ticket: t.id, requestId: q.requestId };
  if (q.kind === "choice") {
    if (!q.options.some(o => o.id === draft.option)) return;
    payload.option = draft.option;
  } else if (q.kind === "evidence") {
    if (!validNote(draft.note)) return;
    payload.note = draft.note;
  } else {
    payload.requestConfirmation = true;
  }
  sending = key;
  draft.error = null;
  try {
    const result = await host.run(command.concat(["respond", JSON.stringify(payload)]), { timeout: 10 });
    if (result.code !== 0) throw new Error();
    const receipt = JSON.parse(result.stdout);
    if (receipt.requestId !== q.requestId || !receipts[receipt.state]) throw new Error();
    draft.receipt = { state: receipt.state, option: draft.option };
    delete draft.note;
  } catch (_) {
    // Host errors can include argv (and the report). Never render them.
    draft.error = "Delivery uncertain. Check the refreshed status before retrying.";
    fresh = false;
  } finally {
    sending = null;
    await run.reload();
  }
}

function response(d, t, draft, reply) {
  const q = t.attention;
  if (!q || (done(t) && !reply)) return null;
  if (q.kind === "waiting") {
    const other = d.tickets.find(x => x.id === q.relatedTicket);
    return other && kit.button("View #" + other.id, () => { selected = other.id; }, { key: "related" });
  }
  if (reply) {
    const picked = q.options && q.options.find(o => o.id === reply.option);
    return ui.col({ w: "full", gap: 6 }, [
      kit.label("Reply · " + (receipts[reply.state] || ["Recorded"])[0]),
      !!picked && body(picked.label),
      body(reply.message || (receipts[reply.state] || [null, "Reply recorded."])[1]),
      reply.state === "queued" && meta("If it stays queued, ask Flight Control to check pending replies."),
    ]);
  }
  if (!canAnswer(d, t)) return meta("This request is read-only. Check it in Flight Control.");
  const key = requestKey(d, t);
  const busy = sending === key;
  const note = draft.note || "";
  const valid = q.kind === "choice" ? !!draft.option : q.kind !== "evidence" || validNote(note);
  const action = q.kind === "choice" ? (q.instructions ? "Send update" : "Send decision") : q.kind === "evidence" ? "Send results" : "Request confirmation in chat";
  return ui.col({ key: "reply:" + key, w: "full", gap: 10 }, [
    ...(q.options || []).map(o => {
      const on = draft.option === o.id;
      return ui.row({ key: "option:" + o.id, w: "full", gap: 8, px: 10, py: 8, align: "center",
        radius: 6, border: on ? "accent" : "border", borderWidth: 1, fill: on ? "accent-bg" : "card",
        hover: "surface", cursor: "pointer", disabled: busy, onPress: () => { draft.option = o.id; } }, [
        kit.icon(on ? "radio-button" : "circle", { color: on ? "accent" : "muted" }),
        ui.row({ grow: 1, minW: 0, gap: 6, align: "center", wrap: true }, [
          kit.body(o.label, { wrap: true, minW: 0, shrink: true }),
          q.recommended === o.id && kit.chip("Recommended", "neutral"),
        ]),
      ]);
    }),
    q.kind === "evidence" && ui.col({ key: "report", w: "full", gap: 8 }, [
      ui.box({ key: "editor", w: "full", minH: 76, px: 10, py: 8, fill: "surface", radius: 6, border: "border", borderWidth: 1 }, [
        ui.input({ key: "mission-control:" + q.requestId, value: note, label: "Test results for #" + t.id,
          placeholder: "Paste results or a report reference", newlineOnEnter: true, disabled: busy,
          onChange: e => { draft.note = e.value; } }),
      ]),
      !!note.trim() && !valid ? meta("Shorten the report to 4,096 UTF-8 bytes or send a reference.", "warning")
        : meta("Use a reference for sensitive results. Do not paste credentials."),
    ]),
    q.kind === "confirmation" && body("Only you can approve this commit in Flight Control. This request does not approve or merge it."),
    !!draft.error && meta(draft.error, "danger"),
    ui.row({ w: "full", align: "center" }, [
      kit.button(action, () => send(d, t, draft), { key: "send:" + t.id, tone: "primary",
        disabled: !valid || !fresh || !!run.error || !!sending, busy: busy && "Sending…" }),
    ]),
  ]);
}

function history(t) {
  if (!t.recent || !t.recent.length) return null;
  const events = [];
  for (const e of t.recent) {
    const previous = events[events.length - 1];
    if (previous && previous.at.slice(0, 19) === e.at.slice(0, 19) && previous.label === e.label) previous.count++;
    else events.push({ at: e.at, label: e.label, count: 1 });
  }
  return ui.col({ key: "history", w: "full", gap: 8 }, [
    kit.rule(), kit.label("Recent activity · UTC"),
    ...events.map(e => ui.row({ w: "full", align: "center", gap: 12, help: e.at }, [
      kit.meta(e.at.slice(11, 19), { mono: true }),
      kit.body(e.label + (e.count > 1 ? " × " + e.count : ""), { grow: 1, minW: 0, wrap: true }),
      kit.meta(kit.ago(Date.parse(e.at))),
    ])),
  ]);
}

function details(d, row) {
  const { t, label, tone, draft, reply } = row;
  const q = t.attention;
  const a = t.activity;
  const running = !done(t) && !q && !["blocked", "reviewed", "postmerge"].includes(t.stage);
  const at = t.last || (a && a.observedAt) || t.ended || t.started;
  const info = [t.policy === "auto" ? "Auto merge" : "Manual merge"];
  if (t.model) info.push(t.model.split("/").pop());
  if (t.started && t.ended) info.push(Math.max(1, Math.round((Date.parse(t.ended) - Date.parse(t.started)) / 60000)) + " min");
  const activity = running && (a && a.kind !== "unknown" ? a.label : t.detail);
  const revision = t.revision || t.sha;
  const text = t.summary || (!q && !running && t.stage !== "postmerge" && t.detail);
  return ui.col({ key: "detail:" + t.id, minW: 276, grow: 2, gap: 12 }, [
    ui.row({ w: "full", align: "center", gap: 8 }, [
      kit.meta("#" + t.id, { mono: true }), kit.chip(label, tone), ui.spacer(),
      d.project === "drovx" && /^\d+$/.test(t.id) && kit.iconButton("arrow-up-right",
        () => host.open("https://github.com/lbise/drovx/issues/" + t.id), { key: "issue", help: "Open on GitHub" }),
    ]),
    kit.title(t.title, { w: "full", noWrap: false, wrap: true, selectable: true }),
    meta([stages[t.stage] !== label && stages[t.stage], ...info].filter(Boolean).join("  ·  ")),
    !!revision && body(revision, { mono: true, size: kit.size.xs, color: "muted" }),
    !!activity && activity !== label && body(activity, { weight: "medium" }),
    running && !!at && meta((t.tool ? "Last tool: " + t.tool : "Last activity") + " · " + kit.ago(Date.parse(at))),
    !!text && body(text),
    !!t.followup && ui.col({ w: "full", gap: 4 }, [
      kit.label(t.stage === "postmerge" ? "Still to verify" : "After the local merge"),
      body(t.followup),
    ]),
    !!q && kit.rule(),
    !!q && body(q.reason, { weight: "medium" }),
    !!q && !reply && !!q.instructions && body(q.instructions),
    !!q && !reply && meta("Next: " + q.next),
    response(d, t, draft, reply),
    !q && row.group === "Check in chat" && meta(d.runId
      ? "No request is open here. Ask Flight Control to publish the next step."
      : "Read-only run. Ask Flight Control to publish its open questions using the updated factory skill."),
    history(t),
  ]);
}

function board(d) {
  if (!d.tickets.length) {
    const source = [d.project, d.host].filter(Boolean).join(" on ");
    return ui.col({ w: "full", align: "center", gap: 6, py: 24 }, [
      kit.title(d.runId ? "No tickets assigned yet" : "No run found"),
      kit.meta(source, { mono: true }),
      body(d.runId ? "Waiting for Flight Control." : "Check ~/.config/drovx/mission-control-host or start a factory run here.",
        { maxW: 340, textAlign: "center", color: "muted" }),
    ]);
  }
  const rows = d.tickets.map(t => {
    const key = t.attention && t.attention.requestId && requestKey(d, t);
    const draft = key ? (drafts[key] || (drafts[key] = {})) : {};
    const reply = t.attention && (t.attention.reply || draft.receipt);
    const [group, label, tone] = status(t, reply);
    return { t, draft, reply, group, label, tone };
  });
  const groups = ["Needs you", "Check in chat", "In progress", "Waiting", "Replies", "Finished"];
  const ordered = groups.map(name => rows.filter(r => r.group === name));
  const current = rows.find(r => r.t.id === selected) || ordered.find(g => g.length)[0];
  selected = current.t.id;
  const used = rows.filter(r => !done(r.t)).length;
  const merged = rows.filter(r => ["merged", "postmerge"].includes(r.t.stage)).length;
  const reported = d.tickets.filter(t => t.tokens != null && t.cost != null);
  const tokens = reported.reduce((sum, t) => sum + t.tokens, 0);
  const cost = reported.reduce((sum, t) => sum + t.cost, 0);
  return ui.col({ key: "board", w: "full", align: "center" }, [
    ui.col({ w: "full", maxW: 1120, gap: 12 }, [
      ui.row({ w: "full", gap: 8, align: "center", wrap: true }, [
        kit.icon("git-branch"), kit.body(d.project, { weight: "medium" }),
        !!d.host && kit.meta(d.host, { mono: true }), ui.spacer(),
        kit.meta(used + "/" + d.slots + " slots   ·   " + rows.length + "/" + d.total + " started   ·   " + merged + " merged"),
      ]),
      kit.rule(),
      ui.row({ key: "split", w: "full", wrap: true, gap: 24, align: "start" }, [
        ui.col({ key: "tickets", minW: 260, grow: 1, gap: 12 }, [
          ...ordered.map((group, i) => group.length ? ui.col({ key: groups[i], w: "full", gap: 4 }, [
            kit.label(groups[i] + "   " + group.length),
            ...group.map(({ t, label, tone }) => {
              const on = t.id === selected;
              return ui.row({ key: "ticket:" + t.id, w: "full", gap: 8, px: 8, py: 10, align: "center", radius: 6,
                fill: on ? "surface" : "canvas", hover: on ? "surface" : "hover", cursor: "pointer",
                onPress: () => { selected = t.id; } }, [
                kit.meta("#" + t.id, { mono: true, color: on ? "accent" : "muted" }),
                ui.col({ grow: 1, minW: 0, gap: 4 }, [
                  kit.body(t.title, { w: "full", weight: on ? "semibold" : "regular", wrap: true, maxLines: 2 }),
                  !!t.activity && /^cargo /.test(t.activity.label) && meta(t.activity.label),
                ]),
                kit.chip(label, tone),
              ]);
            }),
          ]) : null),
        ]),
        details(d, current),
      ]),
      reported.length > 0 && kit.rule(),
      reported.length > 0 && meta("Pilot usage · " + reported.length + " of " + rows.length + " reported · " +
        (tokens >= 1000000 ? (tokens / 1000000).toFixed(2) + "M" : tokens >= 1000 ? (tokens / 1000).toFixed(1) + "k" : tokens) +
        " tokens · $" + cost.toFixed(2)),
    ]),
  ]);
}

module.exports = {
  render() {
    const stale = !!run.error && !!run.data;
    return kit.panel({ title: "Mission Control", resource: run,
      status: stale ? { text: "Last known state", tone: "warning" } : kit.status(run) }, [
      stale && kit.failure("Refresh failed · replies paused", run.error, () => run.reload(), run.loading),
      kit.states(run, board, { failed: "Factory unavailable" }),
    ]);
  },
  saveHotState() { return { run: run.save(), selected, drafts }; },
  loadHotState(s) {
    if (!s) return;
    run.restore(s.run || s);
    selected = s.selected || null;
    drafts = s.drafts || {};
  },
};
