# Eight games, two different result contracts

[Review index](README.md) · [Scoring assumptions](Assumptions.md) · [Release](QA.md)

Paths start at apps/mobile/src. These defects emerged from checking local TypeScript failures against execution. QA-01 identifies a provenance gate affecting this same cohort. A missing metadata file does not itself cause either result below.

### INT-01 | High | High | All five challenge levels collapse to the maximum rating input in eight games

Confirmed, VERIFIED through in-memory SQLite. `sdk/types/difficulty.ts:23–25,42–53` defines a continuous 0–1 scale with Normal 0.5. `components/game-host/studio-persist.ts:48–62,88–100` supplies 350, 550, 750, 920 or 620 and records that value unchanged. `rating/pipeline.ts:108–131,149–161,304–315,333–342` clamps each to 1 and extrapolates the same 1466.67 anchor, even above the 1400 Expert baseline. At rating 1000 the expected score falls from 0.5 for baseline Normal to about 0.0884. Better-than-expected performance yields positive movement. The Easy ceiling still prevents positive Easy movement. XP and currency use separate formulas.

| Game folder under games/ | Challenge input in screen.tsx | Coin result in screen.tsx |
|---|---:|---:|
| attention-flanker-arrows | 949 via engine.ts:205–249 | 988 |
| flexibility-must-sort | 822 | 853 |
| language-brevity-trim | 763 | 792 |
| logic-word-connections | 980 | 1011 |
| math-deal-hunter | 561 | 586 |
| memory-nback-pulse | 455 | 492 |
| spatial-mirror-mosaic | 832 | 879 |
| speed-symbol-match | 716 | 745 |

The active pipeline takes primary and secondary domains from the registered definition (`app/_layout.tsx:197–212`). Pending calibration preserves the value at `rating/pipeline.ts:445–470`. Transactional recalculation in `db/rating.ts:156–188` uses authoritative history but the same incompatible scale. `db/sessions.ts:477,552` persists the difficulty JSON and applies the deltas. This is an incorrect durable rating, not a transient results rounding issue. Weak-domain selection below 1000 (`personalization/signals.ts:36`, `workout/v3.ts:74–78`) can change on opposite sides of this one result. Whether the next workout actually changes depends on other signals and any persisted plan.

### INT-02 | Medium | High | Studio results drop earned coins even when the ledger credits them

Confirmed, VERIFIED at the return boundary. `db/sessions.ts:507–529,585–598` writes the currency entry and returns completionOutcome.currency. `components/game-host/studio-persist.ts:116–125` reads currencyDelta and falls back to zero. See coin consumers above. For example `games/math-deal-hunter/screen.tsx:439,586,918` passes that result to the reward UI. `components/game-host/results.tsx:152–155,434–472,546–551` suppresses nonpositive coin feedback. A fresh win can show XP alone and later a higher balance. No missing ledger credit demonstrated. A duplicate without a fresh outcome would not be a valid test of this claim.

## Controlled replay

Transpiled the checked-in TypeScript modules in memory using the installed compiler and loaded local aliases in one disposable Node process per case. Used `db/adapters/node.ts:29` with :memory:, runMigrations, SessionRepository with a fixed 2000 ms clock, createRatingPipeline with domains from Deal Hunter game.json, and the real persistStudioGameSession. Bound getDb to this session repository and used SDK leaf modules for version, seed and diagnostic metadata. No production database, UI, file writes or native backend. Synthetic fresh ID audit-1, seed "1", Normal, normalized score 0.40, start 1000 ms, end 1100 ms, active 100 ms, paused 0, empty parameters and raw metrics. The control changed only the supplied challenge value.

| Input | Stored challenge | Math | Speed | Logic & Problem Solving | XP | Ledger | Helper coins |
|---|---:|---:|---:|---:|---:|---:|---:|
| Studio Normal | 550 | 1010 | 1005 | 1005 | 26 | 5 | 0 |
| SDK Normal baseline | 0.5 | 997 | 998 | 998 | 26 | 5 | 0 |

Both returned success. A separate pure pipeline probe across five levels returned the same anchor for every helper value. Only the Deal Hunter synthetic result was taken through SQLite. The other seven paths share the conversion as verified in source. This does not estimate affected player counts or assert that every generator emits precisely 0.40. Stored historical interpretation and downstream comparisons remain open.

## Historical propagation and counterevidence

Git history places the helper at 1aaf0e8e. The previous cohort does not import this mapping, although shared domain state can carry the effect into later play. The OpenSpec invariant in repo `openspec/specs/database-integrity/spec.md:13` covers normalized performance. In the replay 0.40 satisfies that requirement. The separate challenge estimate slips through. Rating changes can coincide with correct deltas under capping, Easy or rounding, so a row with the incompatible scale need not have a numerically different award.

`data-portability/serialize.ts:59,160`, `data-portability/deserialize.ts:164,226–236` and `data-portability/apply.ts:407,425–446,1035` carry the original difficulty and historical movements through the backup contract. No range-based recomputation is evident. Backups can faithfully preserve semantically wrong data. This is not evidence of a broken file format or failed restore. A third reviewer independently traced this path and the distinct ledger return field.

### INT-03 | Medium | High | Version columns disagree with the recorded semantic versions

Confirmed, VERIFIED in the same disposable SQLite replay. Deal Hunter supplies its definition and scoring constants (`games/math-deal-hunter/screen.tsx:557–559`, `engine.ts:11`). `components/game-host/studio-persist.ts:69–72,88–106` keeps the strings in rawResult, but emits literal 1 for game and scoring versions and 1 or 0 based on generator presence. The persisted row had game_version, generator_version and scoring_version all equal to 1 and rawResult.gameVersion equal to 1.0.0. Calling the actual `sdk/version-pack.ts:71–100` packVersion with 1.0.0 returned 1000000. Compare `games/math-fast-math/session.ts:143–145` and the repository validator `scripts/validate-provenance.mjs:161–171`.

This breaks the common integer convention for the same eight callers. A query grouping only by these columns cannot distinguish future revisions through this writer. The raw strings provide contrary evidence to any claim of irretrievable provenance loss. No actual multi-version collision observed. QA-01 is the independent gate failure. Adding a passing metadata assertion alone would not establish correct session serialization.
