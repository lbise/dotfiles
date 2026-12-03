# PRs and buildbot runs per ticket

Status: done
Blocked by: 03

Spec: ../spec.md

- Split: first `mods/tickets/gitea.py` (stdlib only, sent with `python3 -c` like redmine.py; `prs <ticket id> <repos json>`
  prints the PRs and their parsed buildbot runs as JSON) with tests; the UI comes with 05.
- For each repo with a branch for the ticket: find open and merged PRs whose head branch starts with `<id>-`
  (Gitea API, as in `scripts/gitea_cli.py`; check where its token comes from on the machine that runs it).
- Parse buildbot lines from the PR description (format in the spec) into runs. Show them with the others in
  the Work section (no count on the sidebar: the Work list stays lean, see 04's Comments).
- Test: the line parser, using the PR 5968 example plus a failed one.

## Comments

- Backend done: `mods/tickets/gitea.py` (`prs <id> <repos json>`) with `gitea_test.py`
  (`python3 -m unittest gitea_test` in that folder). Checked read-only against the server: ticket
  31587 gives PR 5968 (merged) with run #145. The UI (Work section, count on the card) remains.
  - Buildbot's lines are in the PR **description** (between `<!-- buildbot-builds -->` markers),
    not in comments, so no comment requests are made. Icons: ✅ success, ❌ failure, ⏹️ cancelled
    (`ok: null`). Older lines have a `` `sha` `` before the build.
  - After a merge, `head.ref` is `refs/pull/N/head`; the branch is read from `head.label`.
  - Only the 200 most recently updated PRs per repo are scanned (~2 months of rom; about 2.5 s
    per repo when nothing matches).
  - Token: `GITEA_TOKEN` env, else the `GITEA_TOKEN` field in Vault `user_secrets/<user>/agent/credentials`.
  - Branches like `31429` or `31346_ap_...` (apps) don't match `<id>-`, as the spec says.
- UI done with 05: PRs (repo, number, title, state, link) and buildbot runs in the Tests list. gitea.py runs on the
  Redmine source's machine when a ticket's view opens, once per ticket until Refresh, with a spinner and the script's
  error. Repos: `andromeda/<repo>` for rom and each repo where a folder had a `<id>-` branch. No count on the cards.
