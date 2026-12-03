# Claims decide busy, not the clone's state

Status: done

Spec: ../spec.md (## Claims)

- work.js: `claims` in the state (replaces `bindings`; migrate existing bindings into claims), set by Start/Resume
  work, dropped on Settle and when the ticket is Resolved/closed in the Redmine list (cards.js tick and the panel
  both see the list). Machine states: "on #id" only from a live claim; an unclaimed clone that's refused says
  "free · <reason>" and isn't startable; others' runs shown as info. `suggest` picks the ticket's claimed clone,
  else an unclaimed safe one, else New clone.
- One-time migration (flag in the state): claim clones whose `<id>-` branch is live for a ticket In Progress in
  the Redmine list.
- cards.js: rename a space `#id subject` only when its clone is claimed by that ticket (and stop renaming others).
- model(): folders, sessions, runs, PRs still from branches (history). Settle's refusal unchanged.
- Tests for claims, release on Resolved, migration, states.

## Comments

- `work.js`: state `claims` (`bindings` folded in by `merge()`), `migrated`. A clone's ticket for history is now its
  branches, else its claim, else its last ticket (branches win over a claim). `listed(state, list, reports)` ends claims
  of tickets Resolved/closed in the list and, once (when reports exist), claims clones whose `branchTicket` is In Progress
  there (not settled ones). `pick(id, w, reports, host, claims)`: the ticket's claimed clone, else unclaimed with rom on
  its branch, else an unclaimed safe one; states "on #id" only from a claim, "free · cf6: 1 uncommitted" for a refused
  unclaimed one (New clone then), "free · bob's build running" as info. `settle()` ends the ticket's claims. `bind`,
  `busy` deleted.
- `main.js`: `load()` applies `listed()` after each Redmine list (panel and cards copies); Start/Resume work claims its
  clone; Settle is offered while a claim exists too. `cards.js`: cards (and space renames) only from claims, so
  "No home yet" = In Progress with no claim. DESIGN.md's Start work line updated.
- Real data: the migration claimed exactly uboard301 → #31336 and uboard311 → #31588 (both In Progress; #30441 is not
  in my list, #31511's top branch loses to uboard311's rom on #31588). The main window wrote it after
  `herdr-app-link`; a second `listed()` is a no-op. Machine states for other tickets: laptop "free · cf6: 1
  uncommitted", uboard311 "on #31588", pevb12 "free", uboard301 "on #31336". No home yet: #31511, #28063.
- Checked: node tests, `node --check`, gitea_test, dev `check`, dev window (Resume form on #31511: dropdown rows as
  above, pevb12 suggested; form cancelled). Not run: Start/Resume/New clone/Settle.
- shortcut (main.js): a list already on its way when Resume claims a Resolved ticket's clone ends that claim.
- The laptop space already named "#30441" keeps its name (nothing renames it back).
