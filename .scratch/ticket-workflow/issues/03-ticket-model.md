# Ticket model: folders, sessions and runs per ticket

Status: done
Blocked by: 01, 02

Spec: ../spec.md

- `mods/tickets/work.js`, a pure module plus node tests, like `machines/model.js`. It lives in the Tickets mod:
  cross-mod imports are not documented, so the cards (04) are a view of the Tickets mod too. Input: probe reports, journal entries and manual bindings.
  Output: per ticket, the folders (machine, root, branches, first and last seen), sessions and runs.
- Ticket from a branch: `^(\d+)-`. A temp branch inherits the folder's last ticket. A manual binding wins.
- Kept in shared storage on this computer, deduped by (host, t).
  shortcut: never pruned; prune closed tickets older than N months if it grows.

## Comments

- `mods/tickets/work.js`: `merge(state, reports)` folds fresh `machines.reports` into the `tickets.work` state
  (`bindings`, `last` ticket per `<host>:<root>`, `seen` folders per ticket with first/last seen and ticket branches,
  `journal` entries tagged with their ticket and deduped by (host, t, kind)); `model(state, reports)` gives per ticket
  folders (`live` + the folder's current probe), sessions and runs (journal runs, my runs going on, the live folder's
  sanity since it is on the ticket), newest first. Times in epoch seconds. Error entries are not merged.
- A journal entry's ticket: binding, else its rom_branch/branch, else the folder's last ticket, fixed when merged
  (a later binding does not move old entries). Entries with no ticket are dropped.
- Tests: `node --test work.test.mjs` (branch rule, temp branch, binding, error entry, dedupe, runs order).
