---
name: review
description: "Independently review a change against its goal and evidence."
disable-model-invocation: true
---

# Review independently

Use a fresh conversation for the first independent review. The same independent reviewer can re-review corrections. If you authored the change or participated in its implementation, label the result **self-review only** and direct the user to a fresh session for independent review. Never start another agent automatically.

1. Resolve the ticket, task note, branch, commit, PR or local diff. Read the original goal and constraints, project rules and acceptance criteria. A one-line prompt is enough for a simple change. If intent is missing, ask rather than reconstructing requirements from the implementation.
2. Identify the intended target branch, actual merge base and full tip SHA. Inspect the entire change including new files, not just the last commit. Distinguish uncommitted edits from the committed diff. Uncommitted work can get feedback but not a merge-ready verdict. If the base or scope is ambiguous, resolve it first.
3. Look for a previous review using `handoff.md` beside this skill. On re-review, compare the previous reviewed SHA with the current tip. Check each response against the code and evidence, including disputed findings. Mark each finding verified, withdrawn or still open. Check for regressions from the fixes **and** review the full change against the original goal. Don't pass an unresolved blocker.
4. Trace behavior through callers, error paths, tests and adjacent code. Check the goal, regressions, edge cases, concurrency, safety, trust boundaries, compatibility, realistic performance and avoidable complexity. Consider hardware and timing when relevant. Would the tests detect a broken implementation?
5. Check the verification evidence against the actual revision and required targets. Inspect available results yourself; reproduce suspect behavior safely in isolation where practical. Separate missing evidence from defects. Don't certify a different build or turn a blocked test into a pass.
6. Recheck the reviewed tip before reporting. Apart from the private review note, stay read-only: don't edit the change, commit, change tracker state, approve on the user's behalf or merge.

Lead with concrete findings by severity. Give location, triggering case, consequence and smallest useful fix. Separate blockers from optional improvements. Skip speculative and stylistic noise. If nothing is wrong, say so.

End with a short, reusable verdict: **Pass**, **Changes requested** or **Inconclusive**; include independence, task/goal, target, base and full reviewed SHA, evidence checked and remaining verification or human decisions. A code pass alone is not merge permission. Missing evidence that prevents judging correctness means inconclusive.

For independent reviews of a committed change, save actionable findings locally by default using `handoff.md`. Append the verdict on every re-review, including a pass. No file needed for a first clean pass unless requested. Never save a self-review or dirty diff as an independent verdict.

Show the note path and, for corrections, give the original implementer a copyable command such as `/skill:implement Address review findings for #36`. If a disagreement reached the two-round limit, ask for the decision instead. Any new commit needs fresh review. On a pass the user can run `/skill:integrate` here.
