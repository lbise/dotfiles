# Should we use Ponytail Task to PR?

**Use it for a GitHub PR workflow, not as the default for drovx or device work.** Source review of [Ponytail v5.4.0](https://github.com/DietrichGebert/ponytail/releases/tag/v5.4.0), not a live run.

- [Intake and delivery](https://github.com/DietrichGebert/ponytail/blob/v5.4.0/skills/ponytail-task-to-pr/SKILL.md#L14-L61): accepts a ticket, chat request or existing PR. It waits for approval of the plan, including publishing. For new work it implements, tests, lints, pushes and opens a PR. There's no local-only mode. drovx reserves pushes for Leo (`AGENTS.md`, `docs/agents/workflow.md`).
- [Review](https://github.com/DietrichGebert/ponytail/blob/v5.4.0/skills/ponytail-task-to-pr/SKILL.md#L63-L105): requests a fresh reviewer each round, with a disclosed self-review fallback. Rejected findings need a new concrete case to reopen. The fallback cannot satisfy a mandatory independent review.
- [Corrections and stopping](https://github.com/DietrichGebert/ponytail/blob/v5.4.0/skills/ponytail-task-to-pr/SKILL.md#L107-L179): it handles comments from all authors, fixes valid findings even at “nice to have” severity and can run ten rounds before asking to continue. It leaves merging to the user. A clean round doesn't establish hosted CI, device measurements or combined-tree verification.

Reuse the installed [Ponytail review checklist](https://github.com/DietrichGebert/ponytail/blob/v5.4.0/skills/ponytail-review/SKILL.md) for code quality. Keep local scoping, target verification, independent verdicts and merge policy separate. If a project allows agent pushes and GitHub discussion, try upstream unchanged on one small ticket before building or maintaining a variant.
