# Review in the Herdr app

`dot/.config/herdr-app/mods/review/` replaces Herdr's Changes panel: the `changes` block of
`layouts/leo.json` runs it, so the tab bar's Changes button opens it. Spec and decisions:
`.scratch/herdr-code-review/spec.md`.

- **Changes** compares the worktree with `HEAD`. **Branch** compares it with where the branch left
  its base (`git merge-base <base> HEAD`), so it shows the whole piece of work. The base defaults to
  the nearest of origin's `main`/`master`/`<line>/master` (fewest commits since the branch left it,
  so a to4 branch gets `origin/to4/master`) and can be picked from the header. The picker leaves out
  local branches level with or behind their upstream, and a saved one gives way to its upstream: a
  stale local base pulls others' commits into the diff. Untracked files count as added in both
  modes. Under the header, the repo and its checked-out branch.
- The repo: by default the focused pane's (its folder, else the focused Pi's, else the space's), so
  it follows focus. A click on the repo line (or `R`) picks another for this space, among the git
  repos in the space's folder and beside the focused one (`~/andromeda/apps` next to
  `~/andromeda/rom`), one level down; it shows "· picked" and stays until **Follow focus** is
  picked. Kept in `shared("review:pins")` by space.
- The diff is unified or side by side (the split button, `s`; side by side needs 600 px). The side
  panel shows one line-number column, maximized shows old and new. The diff scrolls itself, because a
  GPUI virtual list keeps the wheel and cannot scroll sideways. Sideways: a sideways wheel,
  Shift+wheel, the bar under the text, or `h`/`l`; the numbers stay put. Syntax colours come from Prism, tokenizing the whole old and new file (`diff/`), and
  changed words are marked. Folds between hunks open 20 lines per click; **Full file** opens all
  of them.
- The maximize button (`m`) opens the same mod as a dialog. Both copies keep what they show in
  `shared("review:<machine>:<repo>")`: mode, base, open file, split, viewed marks, comments.
- Comments: click a line (shift-click for a range), write, then **Add comment**. **Put in Pi's
  input** writes them into the tab's Pi as a draft, through the herdr-chat extension's inbox (a
  `draft` command). You read and send it there. Another agent gets them through `hc send`, which
  presses Enter.
- Keys, while the panel has focus (it takes it when shown or maximized; its edge lights up). They
  go to the file list or the diff: `tab` swaps, `ctrl-h`/`ctrl-k` the list, `ctrl-l`/`ctrl-j` the
  diff, a click on a file the list; the list's current file is outlined while it has them. List:
  `j`/`k`/arrows file, space/`v` viewed, `g`/`G` first/last file, Enter/`l` the diff. Diff: a cursor line
  (tinted with the accent): `j`/`k`/arrows move it and the view follows, Enter does what a click
  there does (comment box, a hunk header's whole hunk, a fold opens), `v`/`V` select lines from
  there to the cursor as in Neovim (Enter or `c` comments on them, Esc drops them), space/`g`/`G`
  scroll and it stays on screen. Both, scrolling the diff as in Neovim: `ctrl-d`/`ctrl-u` half a
  page, `ctrl-f`/`ctrl-b` a page, `ctrl-e`/`ctrl-y` a line. Both: `/` (or the file header's magnifier) searches the open file's diff as in Neovim (typing jumps to the first match from the
  cursor, smart case, plain text; Enter hands the keys back to the diff, `n`/`N` next/previous match,
  Esc closes it; folded lines are not searched, `f` opens them), `n`/`p` hunk while no search, `u` next unviewed
  file, `s` split, `f` full file, `h`/`l` sideways, `b` Changes/Branch, `B` base (j/k,
  Enter), `R` repo, `c` comment on the hunk (or the selection), `C` on the file, `S` submit, `a` ask, `i` commit message, `m`
  maximize, `q` close, `r` refresh, `y` copy the file's path, `o` open it in Neovim, `?` the key
  list, Esc to leave a box or clear the selection. Usage, Tickets and Machines work the same way
  (`?` lists their keys).
- The file header's copy button copies the repo-relative path; the Neovim button (`nvim.js`) opens
  the file (`:drop`) in a Neovim running in the focused space on the repo's machine (the focused
  tab's first), through its server socket, and focuses it. With none, it opens Neovim in a new tab.
- **Commit** (Changes mode) runs `git add -A && git commit` in your interactive shell (`$SHELL -ic`).
  herdr-core starts programs without your shell's setup, so the SSH agent (`SSH_AUTH_SOCK`, from
  oh-my-zsh's ssh-agent plugin) is missing there, and SSH-signed commits fail.
- `diff/highlight.js`, `diff/words.js` and `diff/prism.js` are the source for pi-chat's copies.
  After editing them, run `scripts/herdr-app-sync-diff`. `diff/sync.test.js` fails while the
  copies differ.
- Tests: `node --test` in the mod folder, and `herdr-app check` on the linked mod.
