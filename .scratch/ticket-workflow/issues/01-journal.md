# Machine journal: zsh hook and Pi extension

Status: done

Spec: ../spec.md

- `~/.local/state/andromeda-journal.jsonl`, entry shape as in the spec. Append only, one line per write.
- zsh: `preexec` notes the command and start time when it runs `build.py` or `sanity`. `precmd` writes the entry with
  its exit code and duration. Branch = `git -C <cwd> symbolic-ref --short -q HEAD`, rom_branch from `$ANDROMEDA_ROOT/rom`.
- Pi extension: the same for bash tool calls matching `build.py` or `sanity`, plus the last ~20 output lines. It writes a
  `session` entry on session start (ID, cwd, branches).
- Test: the command matcher (python3 build.py…, ./build.py, sanity <env> <suite>, not `vim build.py`).

## Comments

- zsh: `is_andromeda_run`, `journal_preexec`/`journal_precmd` in `dot/.zsh_work` (not `.zshrc`: andromeda is work-only). The
  entry is written by a disowned `python3 -c` (JSON via `json.dumps`, branches read at the end), so the prompt never waits.
- Pi: `dot/.pi/agent/extensions/journal/index.ts`. `session` entries only when the cwd is inside an andromeda folder
  (the extension is global, home machines too); they also carry `file` (session file path). Tail lines are cut to 300 chars.
- Matcher rule (both sides): `build.py`/`sanity.py` in command position (`./build.py`, after `;&|(`/newline) or after a
  `python*` word plus options. Typed aliases (`b`, `sanity`) match through preexec's expanded `$3`.
- Tests: `node --test` in `journal/` checks both matchers on the same cases, root lookup and tail. Checked by hand: a fake
  `~/andromeda-test` in an interactive `zsh -f` (alias expansion, quotes, `vim`/`cat` ignored), and the extension loaded
  with jiti (Pi's loader) and fed fake events.
- Not checked: a real Pi session and a real work machine (devcontainer-exec, real sourceme). The shell's `code` is the
  status of the whole line (`python3 build.py; true` logs 0).
