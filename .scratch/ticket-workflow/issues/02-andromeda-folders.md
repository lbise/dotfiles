# Several andromeda folders per machine; probe reports in shared storage

Status: done

Spec: ../spec.md

- Done: `dot/.zsh_work` sources the right folder's sourceme in any `~/andromeda*` folder.
- probe.py: `andromeda` becomes a list, one entry per `~/andromeda*` folder with `.git` and `sourceme`
  (sorted, `~/andromeda` first). Each entry gets its own `sanity` (latest run under `<root>/sanity`) and the
  runs whose cwd is in it (read `/proc/<pid>/cwd`). Keep the top-level `runs`. `--text` and `--unsaved`
  cover every folder. Add `journal`: the last 200 lines of `~/.local/state/andromeda-journal.jsonl`,
  parsed, skipping bad lines.
  shortcut: last N lines, not a cursor; switch to a cursor if entries get lost between probes.
- Probing through shared storage, as described in the spec ("Who probes"): Machines reads and writes
  `shared("machines.reports")`, probes a host only when its entry is stale, and publishes `shared("machines.hosts")`.
- Machines mod and `model.js` (and their tests) handle the list: one block per folder in a machine's row.
  Andromeda actions (update, switch env) act on a chosen folder, with the same refusals per folder.
- `scripts/dotfiles-fleet` uses probe.py too: keep it working.

## Comments

- probe.py: `andromeda` is a list of folders (`name`, `path`, `env`, `envs`, `repos`, `runs`, `sanity`); runs carry `cwd`
  (null for other users' processes, unreadable). Top-level `sanity` is gone (per folder now); `journal` added.
  `--unsaved` names checkouts `andromeda-2/rom` when there are several folders.
- Machines: shared `machines.reports` / `machines.hosts` as specified; staleness checked every minute, probe when older
  than POLL_MS (3 min). An `{ at, error }` entry replaces the last report (the machine shows Unreachable, no details).
  Released machines keep their shared report. Folder picker in the details (and `f`) when there are several.
- Checked: probe.py locally and with a fake HOME (two folders, a fake sanity.py run in `andromeda-2/rom`, bad journal
  lines), node tests, `herdr-app.exe check`, and the app probed the 4 listed machines into `machines.reports`.
  Not checked: a real second folder on a setup, runs started through devcontainer-exec.py (their cwd may not be under the folder).
