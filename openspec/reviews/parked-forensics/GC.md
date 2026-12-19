# GC • Math and memory at cad27da3

## Scope and route

All paths below start at `apps/mobile/src/`. In the catalog table and findings, local files start at `games/<row ID>/`. Test references T mean `__tests__/screen.test.tsx`. Line numbers refer to the pinned checkout.

VERIFIED in source. Brio enumerates getPlayableGames and its quick launch requests normal with skipIntro (`brio/screens/games-screen.tsx:84,162,215,916`, `registry/registry.ts:249-251`). Twelve definitions in `registry/registry.generated.ts:303-470` correspond to twelve lazy imports at 652–663. The route resolves the loader and waits for tutorial state (`app/game/[id].tsx:75-87,159-168,224-257`). Lack of direct skipIntro handling in individual screens does **not** prove a launch bug. The provider and `components/game-host/game-host.tsx:308` mediate launch. Brio captions and scene mappings (`brio/game-previews.tsx:60-72,111-166`) describe previews, separate from playable controls.

## Findings

### GC-01 | Medium | High | Echo Pulse offers Adaptive but fixes the entire session in advance

Confirmed SDK discrepancy, VERIFIED statically. Open game details for `memory-nback-pulse`, select Adaptive and play. `app/game-detail/[id].tsx:579-613`, `components/game-ui/difficulty-selector.tsx:36-51` and `sdk/types/difficulty.ts:49-51,92` expose the option and describe ongoing adjustment. Quick launch alone would miss this.

Local `engine.ts:72-79,93-95,178-189` fixes two-back, 16 scored beats, 2500 ms and lure probability 0.24. `screen.tsx:759,908-909` generates the sequence at start and binds difficulty to selection. Decisions and expiry read that selection again at 569 and 622. Session rating uses the difficulty at 455. A perfect run and an all-miss run with identical seed face identical future demands. The preset differs from Normal, but that difference is constant. External rating changes cannot adapt these remaining beats. Compare Deal Hunter’s performance-sensitive tier state (`games/math-deal-hunter/screen.tsx:157-160,227`). No device observation.

### GC-02 | Medium | Medium | Echo Pulse can credit a late choice if input wins the expiry race

PARTIALLY VERIFIED. In `memory-nback-pulse/screen.tsx:1188-1203,544-576` the buttons check phase, pause, feedback, active session and warmup, then compute elapsed time without rejecting an expired window. The separate timeout at 688–697 normally protects play. If a delayed JS timer runs after the press handler, the latter can still award points. In `engine.ts:270-301` only the speed bonus is bounded by the window. Seed 1 Normal, beat index 2, Different at 2700 ms against 2600 ms returned correct, 100 points, streak 1. Expected timeout under the same budget. **Only the engine result was reproduced.** Native event ordering under load remains open. Deal Hunter independently checks elapsed budget on pick (`games/math-deal-hunter/screen.tsx:642-647`).

### GC-03 | Low | High | Faster wrong answers improve Echo Pulse’s normalized result

VERIFIED engine behavior, scoring concern. `memory-nback-pulse/engine.ts:327-339,364-377` averages every non-null reaction before scaling speed by accuracy. On seed 1 Normal, alternate correct and wrong starting correct, with correct answers always at 2000 ms. Changing only misses from 2000 to 100 ms increases normalized performance from 0.44145 to 0.46355 with identical correct count, best streak and raw points. The claim at 367–368 about fast guessing is too strong. All-wrong runs still earn zero and timeouts are excluded. The result reaches the record and results UI (`screen.tsx:463,1212`). Whether decision speed on errors deserves credit is a product question. No XP delta established.

## Individual review

PARTIALLY VERIFIED. Numbers are preset or code observations. The last column identifies the limit of the cited test or a play question, without asserting a user outcome.

| Game ID | Rules, challenge and actual interaction | Evidence and remaining uncertainty |
|---|---|---|
| math-deal-hunter | Compare totals or unit prices. Higher tiers can pit tip or tax against a flat bill. Normal has 12 rounds at 11 s. Two choice controls disable during reveal, with final price added to the accessible label only after reveal. | engine.ts:87-90,429-482,627-640 and screen.tsx:464,868-879,1093. Spread probe below cannot detect a misleading headline. No local suite. |
| math-equation-builder | Four numbers, target 10–50 and three operators on Normal. Undo and clear let players explore alternatives before submit. Partial credit and time bonus make unsuccessful attempts different from a binary miss. | difficulty.ts:28-32, generator.ts:182, scoring.ts:27-44, screen.tsx:456-470. __tests__/generator.test.ts:31-60 covers arithmetic and invalid division. T:101 checks tutorial flow. Whether players understand expression grouping remains open. |
| math-fast-math | Five Normal problems with 8 s budget and mixed arithmetic. Backspace and submit consume time, so speed measures keypad use too. | generator.ts:149,208, difficulty.ts:43-47, scoring.ts:48-94, screen.tsx:858-869. T:115,328 cover tutorial persistence behavior and final adaptive rating. Neither isolates motor latency. |
| math-missing-operator | Choose a sign for an equation. Reveal disables the row. Precedence and the distinction between missing and revealed signs matter to fairness. | generator.ts:94,112, difficulty.ts:42-46, screen.tsx:347-349,461-462,491-503. Continuation identity checks protect transitions. T:119,324 do not establish uniqueness for every generated equation. |
| math-number-line-estimation | Normal 0–20 with 6% tolerance, harder ranges change anchors. Placement uses local width. Adjustable actions and midpoint support offer a second input path. | difficulty.ts:29-33, generator.ts:35-40, screen.tsx:424, components/number-line.tsx:180-190,217-225,309-349. T:122 covers practice. Spoken position text stays generic after placement, so usefulness of fine adjustments needs device verification. |
| math-value-ordering | Four tiles in 10 s per Normal round. Ascending taps require expression evaluation plus serial input. Duplicate numeric values would make an exact order ambiguous. | difficulty.ts:40-44, generator.ts:12,40-54, screen.tsx:529,547, components/value-grid.tsx:130-147. T:136 exercises perfect locking and advancement, insufficient alone to prove tie exclusion. |
| memory | Four initial tiles on a nine-cell Normal board. Path, timed, reverse and blind modes change the retrieval rule. A single path preview understates this variation. | difficulty.ts:25,49, generator.ts:55,131, screen.tsx:584. T:107,408 cover onboarding and timed failure. Reverse-rule comprehension after a mode change is open. |
| memory-grid-recall | Rebuild a set instead of a sequence. Normal starts at five of sixteen cells studied for 1800 ms. Explicit submit separates editing from commitment. | difficulty.ts:21,91, generator.ts:36,77-101, screen.tsx:614,694,1044. T:609 checks score presentation. Set distance does not measure visual pattern salience. |
| memory-nback-pulse | Match or Different on a 3×3 lantern grid. Tutorial examples use one-back while Normal starts at two-back. The live prompt spells out the lag, mitigating the transition. | screen.tsx:146-184,404,1042,1091-1128,1188-1203 and engine.ts:45-51,186-189. Six matches in sixteen means constant Different can get ten right without recall. No local suite. See GC-01–03. |
| memory-pair-recall | Normal starts at three pairs with 2800 ms study. Carryover changes interference between rounds. Response options carry labels and submit on press. | difficulty.ts:21, generator.ts:39,146,195, components/cue-panel.tsx:110-124, screen.tsx:450,496. T:360 checks final rating. Reuse may reward familiarity depending on distractor composition. |
| memory-prospective-cue | Briefing precedes responses in a 14-item Normal stream with two initial signals. Item timing can contract from 1900 to 1300 ms. | difficulty.ts:36-42, generator.ts:50,132,222, screen.tsx:517,564,609. T:284 tests full-window recovery after forced loss. That path differs from OS interruption. |
| memory-running-order | Recall the tail of six Normal flashes at 800 ms each, initially three symbols. Backspace and submit permit correction. Fixed stream length may allow selective attention to the end. | difficulty.ts:23,43, scoring.ts:38,83-94, screen.tsx:561-577. T:178,475 cover tutorial and adaptive record. Selective rehearsal is a hypothesis, potentially a valid strategy. |

## Reproduction and limits

In-memory Node TypeScript transpilation used the repository RNG (`sdk/rng.ts:108`) and version module with a finite-input clamp equivalent to `components/game-host/studio-persist.ts:43-46`. No React, storage or native mocks participated in these engine probes. For each Easy, Normal, Hard and Expert preset, numeric seeds 0–999 for Echo and string equivalents for Deals, round index seed modulo ten, no previous signature. No scored lantern match flag disagreed with the actual lagged cell. No effective price gap fell below 50 cents. Left wins were 502, 513, 471 and 486 respectively. These samples do not establish session diversity, display accuracy or uniform randomness. GC-03 used zero incoming streak on each evaluation because every correct response followed a miss or session start.

No dedicated test files found by game name or ID search for the two engine-based modules. Shared parameterized coverage remains possible. Catalog contract source checks such as `sdk/__tests__/catalog-contracts.test.ts:401-406` cannot establish performance-sensitive adaptation by checking for a string.

NOT VERIFIED across all twelve: device playability, live screen reader output, fit across displays, background and process-death recovery, durable workout handoff, actual engagement and cognitive transfer. UI review used source and test assertions. Generator, scoring and interruption review was selective outside the two engine probes.

Focused Jest run from apps/mobile with --runInBand --ci --no-cache and pattern src/games/m(ath|emory) was pending at handoff. Suite outcome NOT VERIFIED. Catalog table file paths and line bounds checked against checkout.
