# leo-tickets.json layout and ticket cards

Status: done
Blocked by: 03

Spec: ../spec.md

- `layouts/leo-tickets.json`: `leo.json` with the sidebar's spaces block replaced by ticket cards: a block of the
  Tickets mod with `props.view: "cards"` (cards.js). The agents block stays.
- The cards block is always shown, so it probes too, through `shared("machines.reports")` and `shared("machines.hosts")`
  like Machines (only stale hosts; probe.py read from `mods/machines/probe.py`). Check that `scripts/herdr-app-link` links it.
- Card: `#id`, subject and status from Redmine; then machine, folder, branch, its agent's state, a run in progress,
  and the number of runs. Click switches to the folder's space, opening one on the machine if none exists. Most urgent card first, as with agents.
- The spaces that a card points to get renamed `#id subject` (`space.rename`), so the tab bar shows the ticket too.

## Comments

- `layouts/leo-tickets.json` (linked by `scripts/herdr-app-link`'s glob): leo.json with the spaces block replaced by
  `{ mod: "tickets", props: { view: "cards" } }`. The `layout:leo` Alt+N keys (leo-sidebar spaces) don't apply there.
- `mods/tickets/cards.js`, drawn by main.js when `props().view === "cards"`; main.js's own source/list loading feeds it
  (list read again every 5 min); its `close()` skips the drafts save (stale copy). Every 20 s: probes stale hosts
  (shared reports, probe.py from mods/machines), renames the card's space `#id subject` once the list is in.
  Merges reports into `tickets.work` on render when an `at` changed. A space is in a folder by `folder` or any pane cwd.
- Checked: node tests, `herdr-app check` (panel, and a temp copy forced to cards), live `status` no errors, dev window
  on leo-tickets with real data (3 cards: two folders on ticket branches, one In Progress without folder), click
  switched to the space, spaces renamed. Not checked: opening a new space (no card without a space), a run in progress.
- shortcut (in cards.js): Machines and the cards can probe the same stale host at once.

Rework (Leo, after trying it): work without a ticket (e.g. the herdr-app space) did not show. Now, as Orca and
T3 Code do, the place is the unit and the ticket its label: `leo-sidebar` view `work` lists every space in
Herdr's order (drag, space menu, Alt+1-9 kept), ticket spaces as `#id subject` (from the rename), agents
nested as rows. The Tickets block is only "No home yet" (In Progress, no folder), sized to its rows. Cross-mod
imports are refused by the app ("resolves outside the application directory"), hence the split.
