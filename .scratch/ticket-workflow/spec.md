# Ticket workflow in the Herdr app

Status: done (2026-11-27), all tickets in `issues/`; on trial in `layouts/leo-tickets.json`. See ## Comments.

## Problem

All of Leo's work starts from a Redmine ticket and ends with sanity runs, a Gitea PR, a merge and
the ticket set to resolved (then closed once a week). The app has the pieces (Tickets, Machines,
Review, the sidebar's spaces and agents) but nothing links them to a ticket. The checkout is the only
link: `~/andromeda` on each machine, with the ticket number at the start of the branch name.

- **Setting up a ticket is manual:** `cd ~/andromeda; git pull; c e to4 --force; cd rom;
  git checkout -b <id>-dmtx-<slug>`, then start Pi in `rom`.
- **Only one ticket per machine:** `~/andromeda` is the only checkout. Coding on one ticket while a
  HIL test runs for another can't be done on the same setup.
- **Which ticket am I on?** Spaces aren't renamed, so the branch is the only clue, and it's gone
  after a branch switch.
- **Where was it done?** Pi sessions are stored by folder, and every ticket uses the same folder.
  Coming back to an earlier ticket means hunting for its session on the right machine.
- **What was tested?** Sanity runs go to test-db and the `sanity` folder. Single `build.py` runs
  leave only device traces in the component's `_obj` (no Python output, no pass/fail). Buildbot runs
  started from the PR only show up as PR comments.

Goal: make the ticket the unit of work. A ticket shows where it was worked on (machine, folder,
branches), its Pi sessions and everything that was tested. Starting a ticket takes one action.

## Decisions

- **New layout first: `layouts/leo-tickets.json`.** `leo.json` stays unchanged until this one is settled.
  Its sidebar is one Work list (`leo-sidebar` view `work`): a card per space, as Orca and T3 Code put the
  place first and the ticket as its label, so work without a ticket shows too. A ticket space is named
  `#id subject` by the Tickets mod; agents are nested rows in their space's card. Under it the Tickets
  mod's "No home yet": tickets In Progress with no folder. A ticket's history (folders, sessions, tests,
  PRs) and Start work are in the Tickets panel's Work section. Mods can't import from each other.
- **The ticket comes from the branch.** A branch starting with `<digits>-` belongs to that ticket.
  This applies to every andromeda repo (`rom` first, then `apps` and the others). Nothing enforces
  the convention, so a folder on a temp branch keeps the ticket last bound to it, and a ticket can be
  bound to a folder by hand.
- **A log on each machine records what happened:** `~/.local/state/andromeda-journal.jsonl`, one
  JSON object per line, appended only. Two writers, and `build.py` is neither wrapped nor replaced:
  - a zsh `preexec`/`precmd` hook (`dot/.zshrc`, next to `update_tmux_env`) for `build.py` and
    `sanity` commands typed in a shell;
  - a Pi extension (`dot/.pi/agent/extensions/`) for the same commands run by the agent's bash tool,
    and for each session start.

  Entry shape: `{ "t", "kind": "run"|"session", "host", "root", "cwd", "branch", "rom_branch",
  "cmd", "code", "secs", "tail", "session" }`. `root` is the andromeda folder the command ran in
  (`$ANDROMEDA_ROOT`). `tail` holds the last lines of output, from Pi only. `session` holds the Pi
  session ID.
- **Andromeda folders are fixed and reused, with no clone per ticket:** `~/andromeda`, then
  `~/andromeda-2` if a second is needed. Every shell and Pi in a folder runs `source sourceme`
  there (sourceme sets `ANDROMEDA_ROOT` to its own folder, and its aliases hold that path).
  Interactive zsh: `dot/.zsh_work` sources the folder's sourceme on entering any `~/andromeda*`
  folder (done). `dot/.exports` keeps `~/andromeda` as the default for shells outside one.
  Non-interactive commands the app starts (Pi, Start work) must `source sourceme` themselves.
- **probe.py reports every andromeda folder,** that is, `~/andromeda*` folders with `.git` and
  `sourceme`: branches, changes, runs and latest sanity run for each. It also reports the journal's
  last lines. The app keeps what it has seen (shared storage), so a ticket's history outlives a
  released or reused machine.
- **Sessions reopen with `pi --session <id>`,** in a tab on the session's machine:
  `cd <root>/rom && source ../sourceme && pi --session <id>` (`tab.new` with `argv`, as Machines
  does). New sessions get `pi --name "#<id> <subject>"`.
- **Buildbot results come from the PR description** (buildbot keeps them between `<!-- buildbot-builds -->`
  markers there; checked on ~400 rom and apps PRs). A PR belongs to a ticket when its head branch
  starts with `<id>-`. This is checked in every repo that has a branch for the ticket. Result lines (✅ success, ❌ failure, ⏹️ cancelled) look like:

      ✅ 2026-11-25 18:30 · to4-dmtx_reg_ub3 · success · #145

  (icon, date and time, builder, result, build number). Example: andromeda/rom PR 5968.
- **Start work** (from a ticket) asks for a machine and a folder. It suggests a folder already bound
  to the ticket, else a free one. Free means: no tracked changes, and no `build.py` or `sanity` run of mine
  in progress. These are the Machines mod's existing checks, needed because `--force` destroys tracked changes.
  It then runs Leo's steps in a terminal tab (`git pull`, `c e <env> --force`,
  `cd rom`, `git checkout -b <id>-dmtx-<slug>`), starts Pi there, binds the folder and sets the ticket
  to In Progress.

## Lifecycle: Start work, Settle, Resume work (2026-11-27)

The ticket is the archive (Work section: folders, sessions, tests, PRs); a space is a disposable home.
Nothing is archived in Herdr: `space.close` ends a space's terminals, Pi sessions stay on disk.

- **Start work always makes the ticket's own space**, `space.new` named `#id subject` in the folder on its
  machine (it no longer reuses whatever space is open in that folder).
- **Settle** (Work section; offered when the ticket is set to Resolved from the panel, by status chip or board
  drag; and for every Resolved ticket in the weekly "Close resolved"): refuses while the ticket's live folder
  has uncommitted changes or unpushed commits in a checkout on a `<id>-` branch (probe: `changed`, `ahead`,
  `upstream`), or a `build.py`/`sanity.py` run of mine going there (closing the space would end it), with an explicit "Settle anyway". Then it closes the `#id` space(s) on that folder
  (`space.close {id, confirmed: true}`), drops a manual binding of the folder to this ticket, and records
  `settled: <time>` for the ticket (shared "tickets.work"). It does not change the Redmine status itself.
  A settled ticket's folder counts as free for Start work; it leaves "No home yet" (it's Resolved).
- **Resume work**: the Start work button reads "Resume work" once the ticket has history. Cases:
  1. PR not merged and a folder still on the ticket's branch: recreate the `#id` space there and
     `pi --session <last session id>` (no pull, no extract).
  2. PR not merged, folder moved on: suggest that folder (or a free one); script checks the existing branch out
     (local, else `git checkout <branch>` tracks origin's); Pi resumes the last session if it's on this machine,
     else forks it.
  3. PR merged (every PR of the ticket merged): suggest a new branch `<id>-dmtx-<slug>-2` (next free suffix)
     from up-to-date master, full pull/extract path.
  **Fork by default** (Leo's choice): in cases 2 and 3 Pi starts with `pi --fork <last session>` when the session
  is on that machine (fork copies it into the new cwd), with a "fresh session" option. A session on another
  machine can't be forked there: fresh session then, saying so in the form.
  It sets the ticket back to In Progress if it isn't (workflow errors shown).

## Words: ticket, machine, space, clone (2026-11-27)

Leo found "folder" confusing and the Bind dropdown unclear. The UI uses only these words:
- **Ticket**: the Redmine ticket.
- **Machine**: where work happens: the laptop (WSL, Herdr's WSL machine, shown as "laptop") or a HIL setup from
  the Machines panel. Laptop tickets are half the work, so WSL is always a machine for tickets (probed too).
- **Space**: Herdr's home for a ticket in progress (`#id subject`), or a free-form one (herdr-app).
- **Clone**: an andromeda clone on a machine (`~/andromeda`, `~/andromeda-2`, ...). Picked automatically; named in
  the UI only when a machine has more than one (`uboard301 · andromeda-2`). The code may keep "folder" internally.

- **Start work picks a machine.** Each machine row says its state: "free", "on #31336", "sanity running", "not
  answering". The clone is chosen for you: the one already on this ticket, else a free one (no live unsettled
  ticket, nothing refused). When none is free, Start work offers **"New clone"**: `~/andromeda-<n>` (lowest
  free n), cloned and extracted once, then reused like any other (Settle frees it). Any number per machine.
  It asks first (a clone is several GB) and runs the dotfiles-fleet recipe in the terminal before the usual
  steps: `git clone git@ch03git.phonak.com:andromeda/top.git ~/andromeda-<n>`, `source sourceme`,
  `python3 swcmp.py login`, `python3 swcmp.py extract <env>`.
- **No manual binding UI.** Start work still records a link when the branch doesn't start with `<id>-`.

## Claims: busy is what Leo decided (2026-11-27)

"Busy" was guessed from the clone (its branch, changes, runs): the laptop showed "on #30441" from a stray `tx`
branch. Now:
- **A claim** (shared "tickets.work" `claims`: `{ "<host>:<root>": ticketId }`) is the only thing that makes a clone
  busy. **Start work / Resume work** claim the clone they use. A claim ends when its ticket is Resolved or closed in
  the Redmine list (however it got there), or on Settle. One-time migration: tickets In Progress in Redmine whose
  `<id>-` branch is live in a clone get claimed (not the others, e.g. #30441).
- **Safe to reuse** stays a probe check on an unclaimed clone (tracked changes, a run of mine): the clone is "free"
  but refused, with the reason ("laptop · free · cf6: 1 uncommitted"). A colleague's run is information only.
- **A claimed clone is never offered to another ticket**: only "New clone" on that machine (no take-over).
- **Branches are history only:** runs, sessions and PRs still join a ticket through `<id>-` branches (Work section).
  The sidebar renames a space `#id subject` only when its clone is claimed by that ticket. The old "binding"
  (manual link) becomes the claim.

## Out of scope

- Writing anything to test-db or changing andromeda's own logging.
- Enforcing the branch convention.
- Starting buildbot runs from the app (a PR comment does that already).

## Answered questions

- **build.py's exit code** is the number of failed projects (`phc_build/cmdline.py`: `sys.exit(failed_project_num)`),
  so 0 = pass. sanity.py: same rule assumed (it writes per-step return codes in `progress.txt`).
- **Aliases**: sourceme defines `b`, `peb`, `ubb`, `eb`, `pcb`, `pfb`, `s`, `sanity`, `b310`, `s310`, ...
  as `python3 $ANDROMEDA_ROOT/build.py ...` or `.../sanity.py ...` (some through `devcontainer-exec.py`).
  The zsh hook matches on the alias-expanded command (preexec's `$3`) containing `build.py` or `sanity.py`.
  Agents run `python3 build.py ...` directly, with no aliases.
- **Who probes**: a mod starts the first time its block shows, then keeps running (timers too) while
  hidden. So Machines probes only once its panel has been opened. Probing therefore goes through
  shared storage: `shared("machines.reports")` = `{ <host>: { at, herdr, report | error } }`. Any copy
  (Machines, or the Tickets mod's sidebar block) probes a host only when its entry is
  older than the poll interval, and writes the result there. probe.py is read from
  `mods/machines/probe.py`. `shared("machines.hosts")` publishes Machines' list (host, Herdr name, nick, gen).
- **Pi extension**: `session_start` gives `ctx.sessionManager.getSessionId()` and `getSessionFile()`.
  `tool_result` for `toolName === "bash"` gives `event.input.command`, and on completion
  `event.structuredContent` `{ output, exit_code, wall_time_seconds }` (absent on timeout or abort, where
  `isError` is true: log `code: null`).

## Comments

- 2026-11-27: done. The first ticket cards (04) hid work without a ticket; reworked into the Work list
  above. Start work binds a folder by hand only when the branch doesn't start with `<id>-`, so switching
  branches in a shell still moves the folder to the new ticket. Untested by clicks (the dev window takes
  no input): agent rows' hover and click, the Work section's actions, Start work itself.
- 2026-11-27: lifecycle (09-11) done. Settle also waits for a run of mine in the live folder; a second
  Resume while the `#id` space is open adds a tab there instead of a duplicate space.
