# Pick a machine, not a folder; WSL as a machine; new clones

Status: done

Spec: ../spec.md (## Words)

- Words: no "folder" anywhere in the Tickets UI (Work section, Start work form, refusals, Settle text, toasts,
  HELP, header comments that describe the UI). Machine label: nick · short host (laptop for WSL); the clone name only
  when the machine has more than one.
- WSL: the Herdr machine whose target is WSL (see how mods/machines/main.js finds `this.fleet` from `hc machine ls`;
  Windows only; on native Linux this computer itself is the laptop) joins the ticket machines: probed by cards.js
  like the others, offered first in Start work, shown in the Work section. Don't add it to the Machines panel's list.
- Start work form: one Machine dropdown whose rows show the state; the clone is picked (work.js `suggest` reworked
  around machines); env, branch, Pi as now. When the machine has no free clone: "New clone" (`~/andromeda-<n>`) with
  a confirm naming the path and the disk cost; the script clones and extracts first (spec), then the usual steps.
  probe.py already reports every `~/andromeda*` with `.git` and `sourceme`, so the new clone shows up by itself.
- Remove the "Bind a folder…" dropdown and the Unbind buttons (keep `bind()` for Start work's own link).
- Tests (work.js): machine states, clone pick, next clone name, the new-clone script (`bash -n`).

## Comments

- `work.js`: `laptopOf()` (WSL from `hc machine ls --json`, as Machines finds `fleet`), `where()` (label: "laptop" or
  "nick · uboard301", "· andromeda-2" only when the machine has several clones), `pick()` (per machine: the ticket's
  clone, else a free one it was worked on, else any free one; none: a new clone, `~/andromeda` else the lowest free
  `~/andromeda-<n>`, under the report's `home`; its state "on this ticket"/"free"/"<tool> running"/"on #id"/
  "uncommitted changes"/"not answering"/"not probed yet"), `suggest()` reworked over machines, `busy()` now a Map
  (clone -> ticket), `startScript(..., clone)` = `git clone <top.git> <path> && cd && source sourceme && swcmp login &&`
  the usual pull/extract --force/checkout/Pi (the fresh clone's extract is the usual one), `unsaved()` names places by
  machine. `known()` deleted.
- `main.js`: `hosts()` = laptop first + `machines.hosts` (cards.js uses it, so it probes WSL and counts its clones);
  the laptop comes from `hc` at init (Windows only, retried every 20 s). Start work: one Machine dropdown (rows carry
  the state in dim at the right: new `note` on dropdown options), env/branch/Pi as before; no free clone: button "New
  clone", two-step confirm naming `~/andromeda-<n>` and "about 6 GB" (du of the laptop's extracted+built clone). A new
  clone's space starts in the machine's home. Bind dropdown, Unbind, `bindFolder()` and `icons/folder.svg` removed
  (rows use the branch icon); toast, Close-resolved dialog, refusals and summary say machine. DESIGN.md updated.
- shortcut: on native Linux the laptop (this computer) is not offered (home has no andromeda). A second New clone
  asked for before the first is probed gets the same name (its `git clone` fails). Disk cost is a fixed figure.
- Checked: node tests (states, clone pick, next name, laptop, labels, new-clone script `bash -n`), `herdr-app check`,
  dev window: Machine dropdown on real data (laptop "on #30441", uboard311 "on #31588", pevb12 "free", Nestor "on
  #31336", uboard310 "not answering"), laptop -> "New clone" and its "Sure?" note (not confirmed), Work section on
  #31336 (no Bind, "Nestor · uboard301", session on laptop). Scripts printed for real data, `bash -n` clean.
  Not run: Start work / New clone / Settle. The real WSL space in ~/andromeda is named "#30441": cards.js names it
  now that WSL counts (its tx checkout is on a 30441- branch).

