---
name: integrate
description: "Check readiness and land an authorized reviewed change locally."
disable-model-invocation: true
---

# Decide whether to integrate

Operate on one named change or the unambiguous review in this conversation. `check only` means assess and report without changing anything. Invoking this skill is **not** blanket approval. Never push, release, close issues, grant eligibility or schedule more work.

## Establish readiness

- Read the target project's trusted instructions and integration policy from the base checkout. Resolve the task, target branch, current base, exact candidate SHA and independent review. Check status, competing worktrees, ownership and dependencies. Don't take over an active run or another agent's checkout.
- Check the matching local review history, if present, using `../review/handoff.md`. Never use an old pass over a newer blocker, an implementer's response as a verdict, or a local note alone as proof of independent review or consent.
- Require an independent pass for this exact commit and scope. Check the original request, actual diff and verification evidence, not a “done” claim. A changed tip invalidates review and approval. If the base moved, inspect interactions; require fresh review for changed scope or conflict resolution, and recheck the combination.
- Require every pre-merge check. Obtain accessible results yourself using the verification procedure in `../verify/SKILL.md` as needed. Separate combined checks and checks that genuinely require landing first. No approval waives a required check.

Return one decision:

- **Not ready** — missing review, failed or blocked prerequisites, conflicts, unsafe checkout or unresolved scope. Name the specific blocker and next action. Don't merge.
- **Human approval required** — the default. Show the goal, target, full reviewed SHA, why judgment is needed, evidence and any post-merge plan. Ask for explicit local approval of that exact change and wait. Silence, a ticket comment, a review verdict and a previous SHA's approval don't count.
- **Auto-eligible** — only with explicit, current operator opt-in under trusted project policy for this change, full automated verification and no manual or deferred checks. Never infer permission from size, a passing review or a label alone. Uncertain authority, scope growth, user-facing decisions, hardware-dependent behavior, critical safety, security, protocol, data or release changes require human review. Obey stricter project rules.

## Land only when authorized

For an approved manual change or authorized auto-eligible change, follow the project's local integration procedure. If it requires a specific tool or owner, don't bypass it. Don't start a factory run or create factory state to integrate a standalone task. If no procedure exists, prepare the combined commit in a disposable worktree from the clean target, without moving the target branch. Stop on conflicts. Run required checks on that exact combination and confirm the candidate didn't change. Never test a different tree and call it verified.

Before landing, recheck authorization, candidate, target branch, unchanged base and clean checkout. Stop on any mismatch or failure. Fast-forward only to the exact tested combination. Verify the resulting target SHA and that it contains the reviewed commit. Never force, discard work or silently retry. Clean up only your own clean temporary checkout.

Report the local result and SHA. For permitted post-merge checks, collect results when available or report **merged locally, verification pending** with the trigger. On a later invocation for that landed change, check the outstanding results instead of merging again. Don't claim completion until required evidence is in.
