# Close resolved also settles

Status: done
Blocked by: 09

Spec: ../spec.md (## Lifecycle)

- The weekly "Close resolved" settles every listed ticket that still has an `#id` space, using 09's refusal: a refused
  one is still closed in Redmine but its space stays, listed in the result ("space kept: unpushed work in ...").

## Comments

- `closeResolved()`: after each ticket's Redmine update (whether or not it went through) `settleTicket(id)` runs: no-op when
  there is nothing to settle; unsaved work keeps the space and is listed as `#id: space kept, not committed and pushed:
  andromeda/rom (…)` ("not settled" when it has no space but a live folder) in the panel's error line and the toast
  (warning). The confirm dialog says each is settled too.
- Every listed ticket with a space or a live folder is settled (not only those with a space), so their folders are freed.
- Checked: node tests, `herdr-app check`. Not run against real tickets (nothing closed, no space closed).
