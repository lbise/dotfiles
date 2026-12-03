# Start work from a ticket

Status: done
Blocked by: 02, 03

Spec: ../spec.md

- Button on a ticket in the Tickets panel (a "No home yet" row opens the ticket there): pick machine and folder (suggested as in the spec), env (default: the folder's), branch
  `<id>-dmtx-<slug>` from the subject, editable.
- It refuses a folder with tracked changes or one of my runs in progress, and asks for confirmation (as the Machines mod does).
- Terminal tab: `cd <root> && source sourceme && git pull && c e <env> --force && cd rom && git checkout -b <branch>`,
  then `pi --name "#<id> <subject>"` in `rom`. Bind the folder and set the ticket to In Progress.
- Also allowed when the folder is already on the ticket's branch: then only Pi is opened.

## Comments

- `mods/tickets/main.js`: "Start work" button next to "Bind a folder…" in the Work section (key `W`, in HELP). Form:
  machine (`machines.hosts` with a reported folder, "nick · host"), folder, env (the folder's `envs`, default its
  `env`), branch (editable). Refused folder: the reason in rose, button off. rom already on a `<id>-` branch: "Open Pi"
  (no refusal, no confirm). Else a two-step confirm whose note names the folder and that `c e <env> --force` resets
  its tracked changes. Then a tab on the machine (`tab()`, shared with session reopen: space in the folder, else
  `space.new`), bind the folder, and `statusChange()` to In Progress unless already (its error shows in the ticket).
- `work.js`: `branchName` (leading `[DmTx]`-like tags dropped, accents folded, slug ≤ 50), `onTicket`, `refusal`
  (copied from Machines' model.js), `suggest` (ticket's live folder, else a free one it was worked on, else any free,
  else the first), `startScript` (`python3 swcmp.py`, `git checkout` when the branch exists locally, else `-b`).
  Tests in `work.test.mjs`, including `bash -n` and a quoting round-trip.
- `pi` under `bash -lc` on uboard301: `/home/13lbise/.local/bin/pi` (on the login PATH), so plain `pi` is used.
- Checked: node tests, `herdr-app check`, scripts printed against the real shared reports, the form in the dev window
  (a throwaway dev copy with the form open and the Work section on top; dev clicks fail on a stale window pid).
  Not run: Start work itself (no machine wiped, no Redmine status changed); clicks on the dropdowns, confirm, Cancel.
- shortcut (main.js): the refusal reads the last probe (up to 3 min old); the confirm says what --force resets.
