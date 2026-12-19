# Brain Training · independent parked-state review

**19 December 2026 · Review only · [cad27da31b7fea66f137c30ab07a5200f45deee5](https://github.com/quantdale/brain-training/commit/cad27da31b7fea66f137c30ab07a5200f45deee5)**

## Executive summary

**Release readiness is unproven.** The most consequential confirmed product defect is a disagreement over the units used for difficulty. All eight games introduced in 1aaf0e8e send oversized values into shared rating calibration. In a controlled SQLite replay a Normal result of 40% lifted Math from 1000 to 1010. With the SDK baseline the same result lowered it to 997. The difference also reached secondary domains. The write was atomic and returned success. The same writer obscured five earned coins in its response and produced inconsistent version metadata. [Replay and caller map](Integration.md)

The second High finding is a qualification failure. All four hosted checks failed before they could supply the intended evidence. Independent typechecking found 38 diagnostics. Local Jest reported 258 failed tests across 65 failing suites, with four snapshot failures. Native compilation and runtime remain unproven. A browser preview cannot resolve the native style mismatch identified in 31 locations. [Workflow evidence](QA.md) · [Native layout](Systems.md)

**37 findings — 0 Critical, 2 High, 22 Medium, 11 Low, 2 Opportunity.** Severity reflects current exposure, including the restricted web preview. No confirmed compromise, catastrophic native data loss or universal launch failure surfaced. There is no security clearance or release endorsement here. [Ranked register](Register.md)

## Reading guide

| Review question | Evidence |
|---|---|
| What is here, which services connect to routes, and what did reviewers miss? | [Inventory, dependency graph and coverage matrix](Inventory.md) |
| How do state, navigation, recovery, rendering and history costs interact? | [Architecture, reliability and performance](Systems.md) |
| Which session results can be wrong despite a successful commit? | [Rating, currency and provenance replay](Integration.md) |
| What survives upgrade, import, retry and browser reload? | [Persistence and data integrity](DB.md) |
| Where do data and permissions cross trust boundaries? | [Security, privacy and dependencies](SP.md) |
| Which games can be reached and how do they play? | [43-game index](Inventory.md) · [Attention and flexibility](GA.md) · [Language and logic](GB.md) · [Math and memory](GC.md) · [Speed and spatial](GD.md) |
| How does the consumer journey behave? | [Product, feedback and accessibility](UX.md) · [Blitz](Systems.md) |
| What do scores, streaks and workouts actually measure? | [Research, assumptions and workout experiments](Assumptions.md) |
| What do tests and delivery workflows establish? | [Testing, CI, Android, iOS and web](QA.md) |
| How strong is each conclusion? | [Register](Register.md) · [Verification and independent challenges](Evidence.md) |

## OpenSpec review charter

This is a non-normative sibling of changes and specs. It creates no behavioral requirement, activation, task list or completion state. The generated store remains untouched. The structure follows the investigation behind a change, separating purpose here, current behavior in the specialist papers, scenarios in the evidence records and unresolved questions below. The CLI validates existing changes and specifications. It has no review-paper validator. This directory is checked separately.

**Baseline.** Initial local main, tracking main and live origin HEAD agreed. No initial tracked edits or untracked files were reported. Live branch enumeration returned only main. GitHub open PR and issue queries returned empty lists, which say nothing about parked debt. The audit branch is audit/parked-forensics-20261219. The history runs from the earlier 081 integrity work at 9f2efa8a through the game-world overhaul 743c75ae, browser persistence c668ba76, expansion 1aaf0e8e, tile interface 33bbd387 and parking 40af8eaa followed by the evidence correction cad27da3. The project remains indefinitely parked under [the owner record](../../../docs/PARKED.md). Campaign 080 and the unfinished 087 checklist were not resumed.

## Final synthesis

1. **The strongest integrity boundary protects atomic writes better than semantic meaning.** Session identity, ledger ownership and transactional workout movement are substantive controls. A rating with the wrong units can still pass them all. Calibration affects domain history, which influences later recommendations. This gives INT-01 wider consequences than an isolated label defect.
2. **Catalog breadth exceeds the consistency of the evidence players receive.** Task Switch can omit switches, Word Scramble changes the perfect-score ceiling with the draw, and indiscriminate No responses in Current Match averaged about 0.559 in a controlled sample. Echo Pulse offers Adaptive without a responsive schedule. These games test different capabilities. A common numeric range alone does not make their outcomes interchangeable.
3. **The main trust risk is ambiguous state.** An unavailable history can look empty, a browser save can succeed in memory but fail at storage, and earned coins can disappear from feedback while remaining in the ledger. A consumer seeing any of these cannot infer which records are safe. The three mechanisms require different evidence.
4. **The strongest positive evidence remains narrow.** Static catalog parity, passing module shapes and selected migration tests have value. They coexist with stale tests, red CI, missing native observations and contradictory session outputs. The central product uncertainty is whether a returning player can trust progress and comfortably complete the next session.

## Open questions by consequence

- How many real histories contain incompatible challenge values, and how often did those values alter later domain selection? The synthetic counterexample establishes possibility and direction for one case. No personal histories were examined.
- Can a fresh native install complete tutorial, play, interruption, result, reboot and workout continuation under both appearance modes? Are preview dismissal and pause usable under large text, TalkBack and VoiceOver? These need observations tied to a binary.
- During browser quota failure, competing tabs or interrupted hydration, which exact snapshot survives the next launch? The in-memory adapter probes isolate failure paths without measuring field frequency.
- Can an old Blitz maximum outlive a wipe through a retained tab? Can a stale screen reintroduce it? Persistence and component lifetime are separate here.
- Do players understand the difference between activity streaks, covered dates, XP, best scores and ability estimates? Does priority weighting support confidence or repeatedly crowd out preferred games? No longitudinal or transfer study was available.
- Which remaining failing assertions describe consumer regressions versus historical interfaces? Test volume cannot allocate blame. See [verification limits](Evidence.md).

No application implementation, specification deltas, campaign files, dependencies, tests or release artifacts are part of this review.
