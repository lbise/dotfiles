# Settle a ticket: close its space, free its folder

Status: done

Spec: ../spec.md (## Lifecycle)

- Work section action "Settle"; offered (not forced) when the panel sets a ticket to Resolved (status chip, board drag).
- Refusal from the probe (uncommitted or unpushed work on a `<id>-` branch in the ticket's live folder), "Settle anyway".
- `space.close {id, confirmed: true}` for the `#id` space(s) on that folder; drop a manual binding to this ticket;
  `settled` time per ticket in shared "tickets.work" (work.js); the Work section shows "Settled <date>".
- Pure parts (refusal, which spaces) in work.js with tests.

## Comments

- `work.js`: `unsaved(w, reports, id)` (the refusal: `changed`, `ahead`, no `upstream` = "never pushed", in checkouts on an
  `<id>-` branch of any of the ticket's folders, as last probed), `ticketSpaces(spaces, id)` (named `#id` or `#id …`, on
  any machine: the name is the ticket's mark), `settle(state, id, at)` (drops every manual binding to the ticket, records
  `settled[id]`; `at` null unsettles). `model()` gives `settled` per ticket and a settled ticket's folders are no longer
  `live`, so cards.js stops naming spaces after it and the folder is free; `busy(m, id)` (folders live for other tickets)
  now keeps Start work's suggestion off them.
- `main.js`: Work heading has "Settle" (accent once Resolved; shown while the ticket has an `#id` space or a live folder),
  else "Settled MM-DD hh:mm". Refused: a rose line above the card with Cancel / "Settle anyway". Setting Resolved from the
  panel (status chip or board drag, both through `send()`) posts a toast whose click (`tickets.settle`) opens the ticket
  and settles it. Closing: `space.close {id, confirmed: true}` per `#id` space.
- Checked: node tests (refusal wording, space names, state, live/busy), `herdr-app check`, dev window (Settle button,
  refusal row with real 31336 data "andromeda/rom (2 uncommitted)", Settled label via a throwaway dev copy).
  Not run: Settle itself, the toast, any `space.close` (no real space closed).
- shortcut: reads the last probe (≤ 3 min old). A running test is not part of the refusal (spec: changes/unpushed only).
