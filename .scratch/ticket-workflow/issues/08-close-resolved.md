# Close all resolved tickets

Status: done

Spec: ../spec.md

- Button in the Tickets mod: set all my Resolved tickets to Closed (`redmine.py call PUT`), with a confirmation listing them.
- Independent of the rest. Can be done first.

## Comments

- Done in `mods/tickets/main.js`: a `Close N resolved` header button (key `C`), shown only for a Redmine
  source with Resolved tickets. It lists them (id + subject) in the shipped `confirm` dialog, whose Confirm
  sends `tickets.close-resolved` back. Each ticket then goes through the board's path (`statusChange`, shared
  with drag: Closed's id from the ticket's allowed statuses, then `call PUT issues/<id>.json`). A ticket the
  workflow refuses, or that the server rejects, is listed with its reason; a toast sums up "Closed X of N".
- Not run against real tickets: nothing was closed while testing.
