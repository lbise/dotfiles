# Resume work: Start work on a ticket with history

Status: done
Blocked by: 09

Spec: ../spec.md (## Lifecycle)

- Start work always `space.new` named `#id subject` (machine, folder, argv) instead of reusing an open space.
- Button reads "Resume work" when the ticket has history; the three cases of the spec, with the suggested folder,
  branch (`-2`, `-3`... when every PR is merged) and Pi start (`--session`, `--fork` by default, fresh option).
- Back to In Progress via `statusChange()`.
- Pure parts (case pick, next branch suffix, script with `--session`/`--fork`) in work.js with tests.

## Comments

- `work.js`: `plan(id, subject, w, prs, a)` → `{ case, branch }` (3 when every PR is merged: `<id>-dmtx-<slug>-N`, next
  N from 2 not used by any folder branch or PR head; 1 when rom is still on a `<id>-` branch; 2 with the last rom branch
  from the folders, else the rom PR's head; 0 a new branch), `piModes()` (resume only in the session's own folder, fork on
  its machine, fresh always; default resume in case 1, else fork), `piStart()` (`--session` in the session's cwd, as
  `resume()`, to avoid Pi's "fork into this directory?" prompt; `--fork <file, else id> --name`), `startScript()` now takes
  the case (case 2: `git fetch -q origin <b> && git checkout <b>` when not local; checkout runs as `git -C rom`).
  `suggest()` also prefers a folder still on the ticket's branch (a settled one is not live) and skips `busy()` folders.
- `main.js`: header button and form button read "Resume work" with history; form adds a Pi dropdown (hidden when only
  "New session"), notes the case and a session on another machine; waits for the PRs ("Looking for PRs…") and re-plans
  when they arrive. Start work always `space.new {name: "#id subject", machine, folder, argv}`, unsettles the ticket,
  keeps the binding rule, and sets In Progress through `statusChange()`.
- Checked: node tests (cases, suffix, modes, scripts with `bash -n`), scripts printed for real data: 31336 (case 1 on
  Nestor, PR #5969 open; case 2 on pevb12) and 31587 (PR #5968 merged → case 3, `31587-dmtx-beacon-arq-sync-reset-2`),
  dev window (Resume form, case 2 note, Pi dropdown with a fake session in a throwaway dev copy).
  Not run: Start/Resume itself, `pi --fork`/`--session` on a board (no journal sessions exist yet), the status change.
- A second Resume while the `#id` space is still open makes a second one (Settle closes them).
