# GD · Speed and Spatial | cad27da3

[Review directory](./) · 19 December 2026 · Static reachability VERIFIED, end-to-end play NOT VERIFIED. Paths below resolve from `apps/mobile/src/`. In the game ledger, bare filenames resolve under `games/<row ID>/`.

## Entry and ownership

`app/(tabs)/games.tsx:1` exports Brio. `brio/screens/games-screen.tsx:84,137–144,162–166` reads playable definitions and opens normal direct play or detail. `registry/registry.generated.ts:472–603,664–673` pairs five primary Spatial and five primary Speed definitions with ten lazy imports. Exclude speed-color-match and spatial-transform-match (`registry/retired.ts:50–53,81–87`). Secondary tags do not add games. Preview copy in `brio/game-previews.tsx:74–84` is an abbreviated objective, never evidence of actual gameplay.

`app/game-detail/[id].tsx:579–613` forwards selection. `app/game/[id].tsx:75–90,125–134,252–257` resolves the module and launch inputs. A tempting false positive is that Current Match starts normal and ignores props (`games/speed-symbol-match/screen.tsx:432–440`). Shared `components/game-host/game-host.tsx:308–347` also applies route difficulty through the selection callback and defers start for tutorials. Mirror Mosaic has a second skip effect but uses beginIfIdle (`games/spatial-mirror-mosaic/screen.tsx:580–642`). No established double start.

## Findings

### GD-01 | Medium | High | Mirror Mosaic credits a final stone after time expires

VERIFIED control flow, PARTIALLY VERIFIED timing. In `games/spatial-mirror-mosaic/screen.tsx:85,655–667,707–756,1127–1130`, leave one stone and deliver its press after the active-time limit but before the next 50 ms poll. While status is active the handler locks resolution, clamps remaining time to zero and still awards the round, including a possible flawless bonus. The next poll observes the lock. A poll first would time out. Active-only time handles pause, but only callback order separates these outcomes. The interval is nominal, not an upper bound on scheduling delay. No device incidence estimate.

`games/spatial-mirror-mosaic/engine.ts:409–416,434–444` removes the speed bonus at zero while retaining clear credit, with completion worth 55% of normalization. This affects more than animation. Compare `games/spatial-mental-rotation/reducer.ts:181–182`, which resolves zero remaining as timeout on input. A discriminating check would hold elapsed time constant just beyond expiry and reverse delivery order.

### GD-02 | Medium | High | Current Match gives substantial performance credit without observing a card

VERIFIED reducer experiment. `games/speed-symbol-match/screen.tsx:635–646,659–685,1198–1211` permits repeated discrete No presses. Web key auto-repeat is filtered. `games/speed-symbol-match/engine.ts:292–300,375–386,564–583,607–613` limits same/different runs, accepts answers before expiry and caps throughput once correct count reaches par. Errors break streaks and affect accuracy but never subtract hits. At normal par 34, 45 right and 45 wrong produce 0.515625. Even 12/12 deliberate correct responses yield only about 0.5794. The metric therefore weakly differentiates these two strategies despite radically different discrimination.

In memory, transpiled the checked-in engine, `sdk/rng.ts:108` and sdk/version.ts using TypeScript, substituting only the imported numeric clamp with min/max on finite inputs. For each string seed gd0 through gd999, createInitialState, START_SESSION at 0, BEGIN_SPRINT at 1100, 90 ANSWER events claiming false at 1100 + 490 × n ms (n = 1…90), TICK_CLOCK at 46100, then computeNormalizedResult. Mean Normal 0.558754, Adaptive 0.557711. Normal gd0 ended 53 correct, 37 wrong. No QA override. The screen forwards this metric to persistence (`games/speed-symbol-match/screen.tsx:696–719`). No claim of guaranteed rewards, cheating prevalence or full mastery. Blind responses did not establish superiority to equally fast accurate play. Speed is an explicit objective, so this is a construct-validity concern.

### GD-03 | Low | High | Current Match adaptive decoys follow card count regardless of success

VERIFIED discrepancy. `games/speed-symbol-match/engine.ts:12–14,192–200,321–337,504–507` describes high-streak adaptation but precomputes the first 160 cards with decoys eligible at index 16. Neither streak nor accuracy enters that decision. The Adaptive probe above encountered 14,993 decoys across 1,000 streams. Given the same seed and index, perfect and struggling players face the same stream. Faster responses do advance exposure sooner in real time. This is a fixed ramp, with no evidence the high-streak promise is shown to consumers. Contrast Mirror Mosaic's clearance and remaining-time response in `games/spatial-mirror-mosaic/engine.ts:419–432`.

## Individual game ledger

Each row is PARTIALLY VERIFIED through source. Test anchors identify what the assertions can support. Product interpretations are hypotheses.

| ID | Actual interaction, rules and fairness | Countercheck and remaining uncertainty |
|---|---|---|
| speed-order-sweep | Ascending token taps on one board (screen.tsx:615). generator.ts:16–18 avoids a trivially sorted scan. reducer.ts:168–186 rejects late or cleared tokens. scoring.ts:13–16 rewards pace and error-free clears. | __tests__/order-sweep.adversarial.test.ts:123–162 tests structure and seed replay. Unique orders do not equal comparable finger travel. |
| speed-quick-compare | Value or sum judgment with a third equality input. components/comparison.tsx:142–143,186–187,224–225 supplies down and accessible fallback paths. reducer.ts:104,179 handles deadline and pause budget. scoring.ts:56–66 ties speed to window. | __tests__/generator.test.ts:32 samples unambiguity across tiers. Arithmetic fluency and switch access delay confound processing speed. |
| speed-reaction-time | GO, wait and inhibition explicitly labeled (screen.tsx:273–317,963–998). generator.ts:67–77 and difficulty.ts:32–73 independently draw NO-GO at 0–35%. reducer.ts:142–144 protects the deadline. | scoring.ts:44–57,144–151 awards withholding 100 versus fast GO 150 but counts withholding in completion. Raw ceilings vary by seed. __tests__/screen.test.tsx:171–216 covers first play and tutorial false starts, not photon-to-touch latency. |
| speed-symbol-match | Prime then one-back YES/NO. Tutorial contrasts spiral and star (screen.tsx:344–345), live label names shape (1153). engine.ts:306–337 preserves tint on true repeats and borrows it on decoys. Normal permits color cues. | GD-02/03. screen.tsx:607–627 uses active time for sprint. No local test directory. Probe covers neither spoken cadence nor animation. |
| speed-tap-rush | Serial targets and decoy avoidance (reducer.ts:190–239). components/playfield.tsx:253,320–326 distinguishes the marker from the hit surface. scoring.ts:49–67 weights relative speed and perfect rounds. | __tests__/input-timing.test.tsx:94–114 covers repeated input and expiry. A labeled marker alone cannot establish nonvisual aiming or edge hit accuracy. |
| spatial-coordinate-turn | Heading or endpoint from compass and commands, optional early reveal (screen.tsx:456–502). difficulty.ts:34–78 allows 12–20 seconds of reading. Only choice time enters the response (screen.tsx:156–157,329–330). scoring.ts:65–66 weights speed up to 30%. | __tests__/screen.test.tsx:168,199 exercises tutorial retry and normal persistence. Solving during brief may reward waiting over immediate reveal. Adaptive changes follow outcomes (reducer.ts:183–204). |
| spatial-grid-nav | Follow moves then tap endpoint. screen.tsx:297–298,457–470 supplies timed input, path reveal and board description. scoring.ts:30–41 rewards faster correct taps. Adaptive branch at reducer.ts:218. | __tests__/generator.test.ts:54 checks turn direction. Shares endpoint reasoning with Coordinate Turn, but direct localization differs from answer selection. Spoken path load unmeasured. |
| spatial-fold-match | Source and crease stay visible with choices (screen.tsx:449–469). components/grid-view.tsx:132–140 and components/option-grid.tsx:69–80 describe cells and alternatives. reducer.ts:191–211 adapts density and option count. scoring.ts:10–11 rewards speed. | __tests__/folds.property.test.ts:52–67 checks OR geometry and composition. Correct mathematics leaves open whether spoken descriptions fit the bonus window. |
| spatial-mental-rotation | Target comparison (screen.tsx:629), shape description and rounded time announcement (components/block-shape.tsx:236, components/timer-bar.tsx:46). reducer.ts:44–62,155–182 adapts and resolves expiry. scoring.ts:31 gives zero for wrong or late. | __tests__/geometry.property.test.ts:46–56 verifies rotation identities. Rendered silhouette ambiguity and speech timing need observation. |
| spatial-mirror-mosaic | Reflected stone tutorial (screen.tsx:238–275), row/column labels (1059,1127), mirrored tones (engine.ts:377–384). Correctness is location membership, no color choice (screen.tsx:720–737). Wrong taps lose points (779–780). | GD-01. No local test directory. The two-tone presentation may imply an extra task. Whether players infer one is unknown. |

## Evidence limits

No literal ID matches for the two studio games in mobile *.test.* searches. Indirect registry coverage remains possible. SDK launch, timing and completion inspected selectively. Tutorial accuracy sampled, no complete tutorial walkthroughs. No ARTEMIS, screen reader, physical latency, process death, workout replay, battery or live database verification. No independent cognitive transfer claim. Similarity between speed challenges cannot establish boredom without observed use.


## Local test evidence

From apps/mobile, Node Jest --runInBand --no-cache with pattern `games/(speed-|spatial-)|mirror-mosaic|symbol-match` exited 1 in 216.903 seconds. 74/76 suites passed, 936/941 tests passed. Only the output tail was retained. Four failures and the other suite remain unattributed. This is a red selection, not evidence that all failures share the cause below.

### GD-04 | Low | High | Tap Rush restart ownership test stops before checking replay

VERIFIED. Isolated callback-ownership run reproduced one failed and two passing tests. `games/speed-tap-rush/__tests__/callback-ownership.test.tsx:12–21,82–89` captures GameButton handlers, force-wins and calls a missing map entry twice. Jest throws “restart is not a function” at line 85 before the stale callback assertion. `games/speed-tap-rush/screen.tsx:588–599` supplies onRestart to GameResults and `components/game-host/results.tsx:668–674` binds it to TactileButton with the expected ID. The mock misses that control. This proves lost regression coverage, not a broken consumer replay button.
