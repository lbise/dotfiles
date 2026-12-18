# Preparing work for Ponytail

**Recommendation:** use a short, optional readiness check before implementation and an acceptance check afterward. Don't install a second delivery workflow. A good existing ticket can serve as the entire spec. Research snapshot: 2026-12-18. Evaluated upstream instructions, not live agent runs. Links pin the versions read.

## Closest matches

| Source | Worth using | Why not adopt unchanged? |
| --- | --- | --- |
| [BerryDev: issue-readiness](https://github.com/berrydev-ai/skills/blob/a560c8d613f601a7851479cb3b74a3a352984c0d/skills/issue-readiness/SKILL.md#L12-L83) | Read the discussion, judge the substance of the goal, checks, scope and context; draft only missing sections. Distinguish blocked from underspecified. | GitHub issue and a bundled fetch script required. No prompt entry point or code investigation. Very little adoption; use the questions, not a new dependency. |
| [Warp: write-product-spec](https://github.com/warpdotdev/common-skills/blob/9b5c6382de5459fcb7aeb9a8de4aa9bb9a821e9d/.agents/skills/write-product-spec/SKILL.md#L49-L100) | Strongest model for the output. State the outcome once, then number the things a consumer must be able to rely on, including cancellation, races and what must not change. Skip trivial fixes. | Its PRODUCT.md delegates verification planning to a companion TECH.md. Keep a check next to each behavior instead. |
| [Warp: check-impl-against-spec](https://github.com/warpdotdev/common-skills/blob/9b5c6382de5459fcb7aeb9a8de4aa9bb9a821e9d/.agents/skills/check-impl-against-spec/SKILL.md#L10-L51) | Compare the actual change with commitments, not the PR author's summary. Distinguish a behavior gap from a harmless implementation difference. | Assumes several files from Warp's review pipeline, including review.json. |
| [Matt Pocock: triage](https://github.com/mattpocock/skills/blob/349eb107553f051004ac8fb48323ba4e0e804193/skills/engineering/triage/SKILL.md#L68-L86) and [agent brief](https://github.com/mattpocock/skills/blob/349eb107553f051004ac8fb48323ba4e0e804193/skills/engineering/triage/AGENT-BRIEF.md#L7-L39) | Closest existing local option. Verify the premise, search for prior work, reproduce a bug before asking questions, specify outcomes rather than edits. | Triage changes tracker state. [to-spec](https://github.com/mattpocock/skills/blob/349eb107553f051004ac8fb48323ba4e0e804193/skills/engineering/to-spec/SKILL.md#L1-L39) synthesizes a prior discussion, publishes a long brief and marks it ready without doing the missing discovery. |
| [GitHub Spec Kit: clarify](https://github.com/github/spec-kit/blob/ef49c03881f773da55019f50bc41156a6334ec43/templates/commands/clarify.md#L125-L153) | Prioritize the unanswered question most likely to change implementation or validation. Explain why it matters. Ask none if nothing material is missing. | Assumes a Spec Kit feature file and workflow. Don't require either to assess a ticket. |
| [Jeff Allan: feature-forge](https://github.com/jeffallan/claude-skills/blob/d1851f38b1b85a054bfb9059f222b503b6004f00/plugin/skills/feature-forge/SKILL.md#L35-L82) and [EARS examples](https://github.com/jeffallan/claude-skills/blob/d1851f38b1b85a054bfb9059f222b503b6004f00/plugin/skills/feature-forge/references/ears-syntax.md#L1-L36) | Useful for firmware: under what condition, on which event, what observable response is required? Make timing and failure behavior explicit where relevant. | Requires an interview, structured syntax and a checklist even when already clear. |

## Other approaches checked

- [Superpowers brainstorming](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md#L17-L60) suits exploring approaches. It can implement clear requests directly, and larger designs feed its own planning process. Our preparation step must stop before coding.
- [Addy Osmani: spec-driven development](https://github.com/addyosmani/agent-skills/blob/57d90c8b288b6d87787e6451f24af6e095ef4488/skills/spec-driven-development/SKILL.md#L19-L45) has a good split test: can a capability ship and be tested independently? Avoid its four approval stages for a single bounded ticket.
- [Anthropic: write-spec](https://github.com/anthropics/knowledge-work-plugins/blob/8c4d3998a134409430a7596fff7167de6260ed16/product-management/skills/write-spec/SKILL.md#L194-L221) includes useful negative cases and Given/When/Then examples. The broader product requirements document is excessive for most bug reports.
- [OpenSpec default schema](https://github.com/Fission-AI/OpenSpec/blob/3a369962f6b0345c59a553a38c7d1fe4ffe85aa0/schemas/spec-driven/schema.yaml#L1-L23) makes sense for versioned, long-lived capability specifications. Its proposal, specification and task files would duplicate the existing tracker for this trial.

## Walkthroughs for evaluating the skills

These are expected decisions, not claims that another agent produced them.

- [#40](https://github.com/lbise/drovx/issues/40) **before** [PR #56](https://github.com/lbise/drovx/pull/56): already actionable. Preserve the draft, don't consume or repeat the outside click, and check the full window. No second spec. Today, check the merged fix before proposing more work.
- [#51](https://github.com/lbise/drovx/issues/51): ready to investigate Windows image paste into WSLg, not to prescribe a BMP decoder. Observe which formats reach the paste handler first. If necessary, ask for access to a WSLg desktop, not a clipboard dump.
- [#13](https://github.com/lbise/drovx/issues/13): distinguish the explicit 250 ms shard-call budget from the scrolling/streaming target. Look up existing budgets and decisions first. If none governs smoothness, propose a criterion for confirmation. A known target that's temporarily unavailable is a verification dependency, not an undefined requirement.
- **Embedded example:** “Increase the watchdog timeout” is a suggested remedy. Establish what resets during which state and which recovery bound must still hold. Don't widen a safety limit to hide a failure.

## Boundary with execution

[Ponytail Task to PR](https://github.com/DietrichGebert/ponytail/blob/v5.4.0/skills/ponytail-task-to-pr/SKILL.md#L22-L41) reads a ticket or conversational request and asks before publishing. Pass the ticket alone only if it contains all agreed decisions. A fresh session cannot infer later chat decisions. A readiness verdict never grants publication permission.

For work, keep this same preparation and acceptance process. The local catalog already has Redmine and Gitea connectors. Project rules should supply the approved Andromeda commands, targets and evidence; keep proprietary details in the work environment. Don't send internal requirements to a GitHub workflow by default.
