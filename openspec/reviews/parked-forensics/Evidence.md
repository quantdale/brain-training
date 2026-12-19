# Evidence ledger and adversarial review

[Review index](README.md) · [Register](Register.md) · [Directory coverage](Inventory.md)

## Scope of the verdict

VERIFIED means directly checked for the stated property on cad27da3. PARTIALLY VERIFIED marks a demonstrated component with a missing real-world step. NOT VERIFIED marks a missing observation. BLOCKED records a gate that prevented the next check. NOT APPLICABLE excludes actions outside this review. A verified failure is still a failure. Confidence quantifies how strongly evidence supports the finding, separate from impact.

| Boundary | Verdict | Observation and limits |
|---|---|---|
| Identity and park | VERIFIED | git status, branch, history, ls-remote and GitHub runs. Only the new review branch contains audit work. [SYS-05](Systems.md) explains the active compatibility flag. |
| State and OpenSpec | VERIFIED | node scripts/validate-repo-state.mjs passed, reporting 080. openspec list --json still showed 087 in progress with four of six tasks. openspec validate --all --strict --no-interactive passed 221/221. node scripts/generate-spec-store.mjs --check matched 149 specs to deltas. No behavioral assertion follows. |
| Review-only OpenSpec lifecycle | NOT APPLICABLE | No active change, normative delta, implementation checklist or archive operation. Relative links, finding IDs and file ranges checked independently. |
| Catalog | VERIFIED | Generator --check matched. 43 manifest directories, entry modules and loader references. All 43 named Jest module-shape cases passed. The encompassing registry-membership suite failed 25/175 tests. |
| Individual play | PARTIALLY VERIFIED | All 43 covered in [GA](GA.md), [GB](GB.md), [GC](GC.md), [GD](GD.md). Source, differential examples and selected engine probes. No end-to-end play claim. Blitz assessed separately. |
| Integration | VERIFIED | Two isolated Node SQLite controls in [Integration](Integration.md) reproduced rating divergence and reward reporting. Version packing was compared to the SDK. Native behavior inferred only where code is shared. |
| History and recovery | PARTIALLY VERIFIED | [DB](DB.md) reports 46 passing targeted tests and browser adapter probes. No old installation or private backup was opened. |
| Performance | PARTIALLY VERIFIED | [Systems](Systems.md) measures the six session reads. [Assumptions](Assumptions.md) counts calendar-chain work. No production device or energy profile. |
| Supply chain and privacy | PARTIALLY VERIFIED | Lockfile and installed package spot checks, configuration, picker, disclosure, cache lifecycle and 52 synthetic dependency-validator checks. No comprehensive advisory, credential history, traffic or binary analysis. |
| Type safety | VERIFIED | Local noEmit failed with 38 diagnostics including two test-only missing exports. See [QA-03](QA.md). |
| CI and build | BLOCKED | The four [GitHub runs](QA.md) failed. The Android and iOS steps did not establish compiler results. No release signing or publishing. |
| UX and accessibility | PARTIALLY VERIFIED | Route and semantic inspection. No screenshots, visual regression claims, physical touch, audio playback, real screen reader, user testing or long-term studies. |
| Runtime qualification | NOT VERIFIED | No ARTEMIS trace, installed matching Android binary, iOS Simulator run or web session assessed. No activation, reset, install or device manipulation. |
| Scientific claims | NOT VERIFIED | [External research](Assumptions.md) informs interpretation. No product-specific transfer experiment. |

## Counterchecks that changed the assessment

Eight specialist investigations covered four catalog groups, persistence, UX, release and privacy. The lead traced architecture, progression, history, workouts and shared score persistence. Three separate read-only challenges examined the initial systems findings, game and UX claims, then late integration findings. These are independent source reviews in the same workspace. They are not independent device replications.

- **Historic audits.** Compare repository `docs/audits/production-readiness/FINDINGS.md:13` with `apps/mobile/src/db/schema.ts:12–39` and `db/migrate.ts:111–118,232–233` under src. The legacy fractional-row issue now has normalization before v14. It was not reissued from stale text. Likewise the previous additive-rating and reorder-only critiques in ADR-0009 no longer describe the principal path. The new unit mismatch and neutral fallback are different problems.
- **User impact.** A successful prior read limits SYS-01. A legacy maximum can mask SYS-02. UX-01 and SYS-01 were one failure, counted once. The explicit parked override and consent required for file selection reduced SYS-05 and SP-01 to Low. Neither is evidence of malicious activity.
- **Gameplay.** One game deliberately tests the zero-switch penalty. The fairness problem is the seed-dependent opportunity to switch. Current Match probes contrast fast indiscriminate taps and slow correct play. They do not rank equally fast strategies. Workout weighting was rechecked with a reachable 3.5 weight and the reroll branch was traced separately.
- **Production contracts.** The type errors prompted a direct comparison of locally installed native and web exports, not an assumption of a crash. A separate SQLite replay falsified the possibility that the rating repository normalizes the oversized input back to the intended level. The coin ledger contradicts a lost-currency allegation. Raw semantic strings narrow the version finding to inconsistent integer encoding.
- **Release confidence.** Diagnosis of a stale Tap Rush mock does not classify the other failures in that selection. A stopped workflow says nothing conclusive about later build steps. Current hosted evidence is for cad27da3, distinct from the parking report's parent commit.

## Residual blind spots

The inventory records files at group level and separates static reachability from actual execution. Binary artwork, historical review corpora, command recipes, auxiliary scripts and dormant product seams did not receive line-by-line inspection. Per-game timing and tutorial inspection varies in depth. The separate specialist runs for GA, GB and GC lacked terminal summaries at handoff and are not counted as passes. GD reported 936/941 passing. Overlapping runs must never be summed. No store, cloud deployment or signing account was changed.

## Full Jest run at convergence

**VERIFIED failure.** On Windows under apps/mobile, `node node_modules/jest/bin/jest.js --ci --runInBand --silent --no-cache --testPathPatterns='(rating/|workout/|registry/|progression/|sdk/|data-portability/|brio/)'` exited 1 after 1901.471 seconds. The plural filter was unintended for installed Jest 29.7.0. An independent --listTests check using the same option returned 698 files, agreeing with the full inventory. The command ran the broad suite. No snapshots were updated.

| Unit | Passed | Failed | Skipped | Total |
|---|---:|---:|---:|---:|
| Suites | 629 | 65 | 4 | 698 |
| Tests | 7,574 | 258 | 5 | 7,837 |
| Snapshots | 0 | 4 | 0 | 4 |

The command retained only the terminal summary and tail, including `apps/mobile/src/components/__tests__/app-tabs.a11y.test.ts:13`. This establishes aggregate status, not a complete failure taxonomy. Do not add the separate catalog or specialist test counts to these totals. Four snapshot differences in one suite do not establish four visual regressions. CI's blocked Jest step is a different observation. The complete individual failure list, lint and native runs remain unverified.

Final local checks compared the 37 IDs, titles, severities and confidences with the register, matched every manifest ID to the inventory and an individual game report, checked internal Markdown destinations and heading fragments, and screened explicit source ranges for file and line bounds. Context-dependent shorthand still requires reading the enclosing game entry. Line bounds do not by themselves validate the interpretation.
