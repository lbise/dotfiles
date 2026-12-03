# Work section in the Tickets mod's ticket view

Status: done
Blocked by: 03

Spec: ../spec.md

- Under a Redmine ticket: where it was worked on (machine and folder, dates), its Pi sessions (click reopens with
  `pi --session` in a tab on that machine), and its runs (time, machine, command, result, duration, sanity and
  test-db links, `tail` on demand).
- Bind or unbind a folder by hand here.

## Comments

- `mods/tickets/main.js` `work()`: under a Redmine ticket's description, from `model(tickets.work, machines.reports)`:
  folders (nick else host, folder, ticket branches, first seen – last seen or "now"; "Bind a folder…" dropdown of the
  reported folders of listed machines, "Unbind" on a hand-bound one), Pi sessions (click: `tab.new` in a space of that
  machine in the folder, else `space.new`, `bash -lc "cd <cwd or root/rom> && source <root>/sourceme && pi --session <id>"`),
  tests (journal runs pass/fail/unknown + duration, click shows `tail`; runs going on; sanity state and failed steps,
  click opens the report; buildbot runs) and PRs. Lists show the latest 5, then "Show all N". Empty sessions/tests hide.
- Pure helpers in `work.js` (`bind`, `known`, `prRepos`, `tests`, `shortCmd`, `resume`) with node tests. Unbinding also
  forgets the folder's last ticket when it came from the binding; the folder stays in the history (not live).
- Checked: node tests, `herdr-app check`, dev window on #31336 (Nestor · andromeda · rom 31336-…, "now", PR #5969 open)
  and #31587 (buildbot to4-dmtx_reg_ub3 success #145, PR #5968 merged); sessions/tests rows with fake entries in a
  throwaway dev copy (no journal entries exist yet). Not checked: clicks (dev-window input had no live window pid),
  so reopen, bind/unbind, tail and "Show all" are untested; `pi` on PATH under `bash -lc` on the boards.
