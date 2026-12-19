# Gameplay System Audit (All 43 Games, Blitz 5-in-1 Arcade & Shared Game SDK)

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Integration Replay](Integration.md) · [GA (Attention/Flex)](GA.md) · [GB (Lang/Logic)](GB.md) · [GC (Math/Memory)](GC.md) · [GD (Speed/Spatial)](GD.md)

**Audited Baseline:** `cad27da3`. Every single one of the **43 registered games**, all **5 Blitz mini-games** (`brio/screens/blitz-screen.tsx`, 3,687 LOC), and all **20 non-test Shared Game SDK files** (`apps/mobile/src/sdk/`) were audited directly against source, supplemented by deterministic Node engine/scoring probes and independent adversarial review. Paths below start at `apps/mobile/src/`.

---

## 1. High-Severity Gameplay Findings

### GAME-01 | High | High | Blitz Zen and Pause→Finish allow uncapped infinite XP and coin farming
- **Files:** `brio/screens/blitz-screen.tsx:974-997, 1122-1129, 2853-2869, 2919-2929`.
- **Mechanism:** `finishRun()` awards a hard floor of `xpEarned = Math.max(15, ...)` and `coinsEarned = Math.max(5, ...)` whenever `st.solved > 0` (literally **1 solve**), regardless of mode. `persistRunRewards()` excludes `zen` only from personal-best persistence (`999-1025`), **not** from `db.xpAwards.award` or `db.ledger.append` (`974-997`), and imposes zero daily cap or cooldown.
- **Exploit:** (1) In **Zen Practice** ("No timer · No lives · Unranked"), solving 1 puzzle (~2s) and tapping `"Finish session"` banks `+15 XP / +5 coins` repeatedly (~150 XP / 50 coins/min), outpacing 60–90s Expert main games (max 14 coins). (2) In **Sprint** or **Endless**, solving 1 puzzle and tapping **Pause → `"Finish & Save"`** achieves the identical loop every ~3 seconds.

### GAME-02 | High | High | Double-tap and multi-touch exploits in Echo Pulse, Brevity Trim, and Mirror Mosaic
*(Adversarially verified & refined — High in Echo Pulse & Brevity Trim; Medium in Mirror Mosaic)*

1. **Echo Pulse (`games/memory-nback-pulse/screen.tsx:395, 544-598`, `engine.ts:330-364`):** `feedbackRef.current` updates only during render (line `395`), not synchronously inside `submitDecision`. `submitDecision` mutates `outcomesRef.current` synchronously (`581`) and clears `windowRef.current = null` (`594`). A pre-commit double-tap, simultaneous two-finger tap (`MATCH` + `DIFFERENT`), or rapid keystrokes (`A`+`M`) bypasses the guard, injects `reactionMs = 0` (maximum speed bonus), and appends a **duplicate `EchoPulseBeatOutcome` for the same beat**. Because `summarizeEchoPulseSession` never deduplicates `beatIndex`, double-tapping one easy beat inflates raw score AND **can cover up a miss/timeout on another beat to reach `1.0` accuracy**.
2. **Brevity Trim (`games/language-brevity-trim/screen.tsx:633-727`):** Zero synchronous ref lock on `handleTapWord`. Pre-commit double-tap on a redundant token double-counts `wordsTrimmed` and `score`; on the final redundant token both invocations enter `if (isNowCleared)`, pushing **two `RoundResultSummary` entries** (`roundsCleared > totalRounds`). Multi-touch on two distinct redundant tokens clobbers `trimmedIndices` while double-counting both. Also lacks an expiry check inside `handleTapWord`.
3. **Mirror Mosaic (`games/spatial-mirror-mosaic/screen.tsx:707-790`):** `roundResolvedRef` (lines `714, 737`) properly prevents double-completing a round, **but** `matchedKeys` is React state with no ref lock. Pre-commit double-tapping any non-final target tile double-counts `correctTaps` and `score`, and simultaneous multi-touch on two target tiles drops `k1` from `matchedKeys` while retaining its score/taps, enabling repeated re-tapping.

### GAME-03 | High | High | Severe scoring and construct-validity exploits across six games
All numeric outputs independently reproduced from checked-in TypeScript formulas:

| Game | File & Lines | Confirmed Defect / Exploit | Reproduced Score |
|---|---|---|---|
| **Speed Order Sweep** | `games/speed-order-sweep/scoring.ts:132-142`, `reducer.ts:220-232` | `normalizeOrderSweepResult` (`0.6*clear + 0.4*speed`) **completely omits `wrongTaps`** and applies zero time penalty/lockout on wrong taps. Also additive `0.6/0.4` lets 1 instant tap beat 18/30 steady clears. | Blindly mashing all tiles (50 wrong taps, `meanSpeed = 0.80`): **`0.9200`**; 1 fast tap (`1/30`): **`0.4120`** > 18/30 steady (`0.38`) |
| **Speed Tap Rush** | `games/speed-tap-rush/scoring.ts:115-123` | Additive `0.6*acc + 0.4*speed` where `speed` averages over hits only. | 1 fast hit + 29 timeouts (`1/30`): **`0.4160`** > 15/30 careful hits (`0.32`) |
| **Speed Reaction Time** | `games/speed-reaction-time/reducer.ts:179`, `scoring.ts:146-150` | Failed ("Too slow") GO taps `< timeoutMs` (`2200ms`) still enter `reactions`, setting `completion = 1.0`. | **`0/10` passed, `0` score** (all 2100ms): **`0.5000`** normalized |
| **Echo Pulse** | `games/memory-nback-pulse/engine.ts:187, 364-377` | 60% non-matches scored via raw accuracy without signal-detection (`d'` / balanced accuracy). Compounded by `INT-01` (`expected = 0.0884`). | Blind all-`DIFFERENT` spam (`0%` hits): **`~0.60`** Normal / **`~0.58`** Expert |
| **Beacon Drift** | `games/attention-flanker-arrows/engine.ts:540-546` | Additive `speedScore * 0.18` ungated by accuracy, with wrong RTs pushed into `reactionTimesMs` (also corrupting `flankerEffectMs`). | `0/18` fast wrong spam (`<=400ms`): **`0.1800`** > `4/18` deliberate (`0.1741`) |
| **Mirror Mosaic** | `games/spatial-mirror-mosaic/engine.ts:434-445` | Precision denominator counts taps only; `avgSpeedRatio` divides by `roundsCleared`, not `totalRounds`. | 1 tap + 14 Expert timeouts: **`0.3000`**; 1 fast clear + 13 timeouts: **`0.4818`** |

### GAME-04 | High | High | `memory-grid-recall` 6×6 Expert grid overflows universally on every device
*(Adversarially sharpened with exact Yoga pixel math)*

- **Files:** `games/memory-grid-recall/screen.tsx:844-858, 1028-1035, 1173-1259`; `difficulty.ts:22-24`; `components/a11y/touch-target.ts:16`.
- **Verified geometry:** `lanternStage` (`maxWidth: 356`, `paddingHorizontal: 12`, `borderWidth: 1.5`, `overflow: 'hidden'`) wraps `stoneTray` (`padding: 8`, `borderWidth: 1.5`) → **inner grid width is at most `310dp`** even on 4K desktop. Each tile uses `cellWrap` (`width: 100/side%`, `padding: 4` = `8dp` horizontal) + `slot` (`minWidth: MIN_TOUCH_TARGET` = `48dp` Android / `44dp` iOS-Web).
  - **6×6 Expert (`gridSize: 36`):** Requires **`336dp` on Android** (+26dp overflow) and **`312dp` on iOS/Web/Desktop** (+2dp overflow) → overlaps and clips the 6th column on **every device**.
  - **5×5 Hard (`gridSize: 25`):** Requires `280dp` Android / `260dp` iOS-Web → fits standard `360dp` phones (with 6dp margin), overflowing only on ultra-narrow `< 354dp` Android / `< 334dp` iOS-Web viewports.

### GAME-05 | High | High | Unreachable ceilings in `memory` and severe pool collapse in `language-sentence-builder`
- **`games/memory` (Sequence Grid, `scoring.ts:56-80`, `difficulty.ts:24-40`):** `lengthProgress` divides `(longestSequence - initial)` by `(gridSize - initial)` instead of the reachable session max (`initial + rounds - 1`). **No difficulty can reach `1.0`**, and **Hard has a lower perfect ceiling than Easy**:
  - Easy: `0.7500` · Normal: `0.9000` · **Hard: `0.7273`** · Expert: `0.8000` · Adaptive: `0.9000`.
- **`games/language-sentence-builder` (`content/sentence-bank.ts`, `generator.ts:163, 193`, `scoring.ts:146-157`, `components/word-grid.tsx:66-68`, `difficulty.ts:17-54, 120`):**
  1. `hasNoDuplicateWords()` silently filters out **54 of 150 curated sentences (36%)**; Easy (`minWords: 4, maxWords: 5, rounds: 4`) has **0 four-word and literally only 5 five-word sentences** — every Easy run repeats 4 of the exact same 5 sentences!
  2. **Capitalization giveaway:** `142/150 (94.7%)` of sentences capitalize only word #1, and `WordChip` renders casing verbatim, giving away the first word on ~95% of rounds.
  3. **Unreachable ceilings:** `avgWordLengthFactor` maps `[3, 8]` → `[0, 1]`, capping 100% perfect Easy at **`0.7000`** and Normal (`[5, 7]`) at **`0.9000`**.
  4. Missing grammatical alternatives (e.g., `sentence-bank.ts:194` `'My sister is taller than my brother'` rejects `'My brother is taller than my sister'`), and Adaptive never steps down on failure (`difficulty.ts:120`).

---

## 2. Medium-Severity Systemic Gameplay Findings

### GC-01 | Medium | High | Seven games offer Adaptive mode without performance-responsive adaptation
*(Extended from `b2e9341d`'s `GC-01` & `GD-03` across the entire 43-game catalog)*

Despite `sdk/types/difficulty.ts:49-51, 92` and `DifficultySelector` presenting Adaptive as performance-responsive difficulty adjustment, **7 games (6 of the 8 new studio games + 1 pre-existing game)** run fixed/predetermined sessions completely blind to player accuracy or streak:
1. **`memory-nback-pulse` (`engine.ts:72-80, 178-189`):** Fixed 2-back, 16 beats, 2500ms, 0.24 lure rate.
2. **`flexibility-must-sort` (`engine.ts:165-175, 214-306`):** Fixed 20-card deck, 1650ms speed target.
3. **`logic-word-connections` (`engine.ts:412-429`):** Literally **100% identical to Normal** (`4` groups, `4` mistakes, `[0,1,2,3]`).
4. **`language-brevity-trim` (`engine.ts:439-473`):** Static slice `[3×T1, 4×T2, 3×T3]` at fixed `14_000ms`.
5. **`attention-flanker-arrows` (`engine.ts:240-250, 361-460`):** Predetermined round-index ramp (`1 - progress*0.16`, inverse after round 9).
6. **`speed-symbol-match` (`engine.ts:12-14, 192-200, 321-337`):** Unlocks decoys at static card index `16` regardless of streak/accuracy (`GD-03`).
7. **`flexibility-task-switch` (`difficulty.ts:69-82, 171-190`, `screen.tsx:248-253`):** Byte-for-byte identical to Normal (`switchRate: 0.5`), always persisting `challengeRating = 0.40`.

*(Only 2 of the 8 new games — `math-deal-hunter` and `spatial-mirror-mosaic` — dynamically adapt mid-session, and even Mirror Mosaic's `progressionFloor` at `engine.ts:232-233` forces a failing tier-0 player onto a 6×6 tier-3 board at round 7+, while `studio-persist.ts` overwrites their reached tier with `620` anyway.)*

### GAME-07 | Medium | High | Systemic faster-wrong-answer scoring defect across 13 pre-existing games
*(Adversarially spot-checked 6/6 and refined from High → Medium because accuracy multiplies the formula so 0% accuracy remains 0.0)*

In **13 of 35 pre-existing games (37%)**, wrong answers unconditionally accumulate elapsed/response/remaining time into the session speed term — so among equal-accuracy runs, **slamming wrong guesses instantaneously scores strictly higher than trying thoughtfully and missing**:
`attention-target-count` (`reducer.ts:128`), `flexibility-card-sort` (`169`), `flexibility-task-switch` (`132`), `language-context-fit` (`144`), `language-word-chain` (`276`), `logic-deduction-table` (`141`), `logic-next-sequence` (`101`, **plus records wrong RT as `fastestMs`!**), `logic-order-path` (`148`), `logic-rule-grid` (`100`), `spatial-coordinate-turn` (`136`), `spatial-fold-match` (`168`), `spatial-grid-nav` (`108, 163`), and flagship `spatial-mental-rotation` (`215` — 5/6 correct + 1 instant blind miss scores `+0.068` higher than 5/6 + 1 thoughtful miss).

### GAME-08 | Medium | High | Blitz mini-game timer, pause-peek, and false-start defects
- **Files:** `brio/screens/blitz-screen.tsx:391-449, 1100, 1183-1270, 1444-1554`.
- **Confirmed defects across the 5 Blitz mini-games:**
  1. **Pattern Grid (`tile-flash`, `1265-1270`):** Pausing during the `950ms` watch phase and resuming resets a **brand-new full `950ms` preview**, allowing infinite observation via pause-toggling (compounding Critical `SYS-06` where native pause doesn't obscure tiles!).
  2. **Inter-puzzle cooldown skip (`1250-1261`):** Pausing during the 210–300ms post-answer delay and resuming calls `advanceNextPuzzle` immediately, saving Sprint clock time.
  3. **Reaction (`hyper-tap`, `443-448, 1505-1554`):** Early false starts during `'arming'` **never deduct a life in Endless** and **never increment `attempts`** (fake 100% accuracy); reads stale React state `reflexStage` instead of `reflexStageRef.current` without locking `inputLockedRef`; burns `1.8–4.2s` of pure RNG wait dead-time per 2-puzzle cycle while the 60s Sprint clock drains.
  4. **Wall-clock `Date.now()` & `Math.random()` (`391-408, 1100, 1183, 1509`):** Breaks monotonic-clock and deterministic-seed SDK guarantees (clock step-back extends Sprint or clamps Reaction RT to `85ms`).

### GAME-09 | Medium | High | Fairness, dead-generator, and interaction defects across eight games
1. **`math-equation-builder` (`generator.ts:212-245` vs `248-332`):** `if (compatibleTemplates.length > 0)` unconditionally returns from `PUZZLE_TEMPLATES`, making the entire **procedural generator (lines 248–332) 100% dead code** and capping Easy to **14 static puzzles**.
2. **`flexibility-must-sort` (`engine.ts:96-105, 197-198`, `screen.tsx:196`):** Under `SORT BY SHAPE`, labels sharp 10-vertex **Star as `"Curved (Circle / Star)"`**, has **no per-card timeout** (unlimited time guarantees `0.75` on Expert), and its 1-step tutorial never teaches rule flips or the shape rule.
3. **`language-brevity-trim` (`engine.ts:125-419`):** Tiny **48-sentence pool** (16/tier; Expert consumes 75% in 1 run; pleonasms repeat across templates); `bt-t3-04` (`"spotted [each] [and] every vessel"`) is genuinely ambiguous (`"spotted each vessel"` is penalized as wrong); `bt-t3-11` produces awkward `"yielded records"`.
4. **`logic-word-connections` (`screen.tsx:244, 889, 1081-1099, 1153, 1217`):** **Dead Pause button + swallowed hardware Back** in `'revealed'` phase (`canPause = false` while `interceptBack = true`); double-tapping Submit overwrites `"One away!"` with `"Already tried"`; drops `scoreLabel` to `undefined` in workout results; `select-difficulty` omits `phase !== 'intro'` guard.
5. **`math-deal-hunter` (`engine.ts:284-287`, `screen.tsx:246, 486-515`):** `tryBuildDiscountShowdown` forgets `baseA === baseB && pctA !== pctB` — **27/484 (5.6%)** of Expert Discount Showdowns are trivial same-base pairs (`$50 20% OFF` vs `$50 25% OFF`); `totalSavedCents` sums total-bill and per-unit savings together; interval + deadline timeout can double-fire wrong SFX.
6. **`flexibility-color-stroop` (`screen.tsx:88, 177-191, 489-493`):** `FEEDBACK_AUTO_ADVANCE_MS = 350` auto-advances feedback before players can read `"Wrong! It was <color>"` or tap `"Next trial"`, with no `accessibilityLiveRegion`.
7. **`memory-grid-recall` (`reducer.ts:162`) & `attention-symbol-tracker` (`reducer.ts:78`):** `bestRecall` updates on **failed** rounds, letting select-all tapping inflate `recallProgress` to `1.0`.
8. **`logic-code-cracker` (`screen.tsx:923, 995`):** `FoundryKeycapPicker` omits `disabled={currentGuess.length >= codeLength}`; `handleSubmitGuess` plays positive `'memory-tile-correct'` SFX unconditionally before evaluating; `math-fast-math` (`screen.tsx:696, 745`) `equationRow` `accessible` swallows `answer-input` label; `logic-rule-grid` (`difficulty.ts:155`) & `logic-code-cracker` (`difficulty.ts:133`) floor Adaptive `challengeRating` at `0.50`; 6 of 8 new tutorials label CTA `"Start Playing"` yet return to Intro when `skipIntro` is unset; `attention-flanker-arrows` web `keydown` omits `event.repeat`.

---

## 3. Shared Game SDK & Cross-Catalog Cohesion Assessment

- **Shared SDK (`apps/mobile/src/sdk/`):** Core primitives (`rng.ts`, `timing.ts`, `version-pack.ts`, `audio-haptics-real.ts`, `tutorial.ts`, `qa.ts`) are clean and well-tested; zero gameplay `Date.now()` leaks exist across all 35 pre-existing games. Key gaps are `useGameSession` returning an unmemoized object (`SYS-11`), `studio-persist.ts` breaking persistence contracts (`INT-01`–`03`), and `sdk/lifecycle.ts:99-105` backwards test-clock edge (`ARCH-12`).
- **3-Tier Fragmentation & Redundancy (`OPP-02`):**

### OPP-02 | Opportunity | High | Catalog rationalization and three-era visual unification
Expanding from 35 → 43 games created **three incompatible visual/code eras** (6 Monument-Valley inline Flagships + 8 monolithic Studio games with 0 local tests + 29 flat Atelier boards) and noticeable **mechanical redundancy**:
- *Spatial Navigation:* `spatial-coordinate-turn` vs `spatial-grid-nav` (direct grid tap is tighter; Coordinate Turn is weaker/redundant).
- *Spatial Reflection:* `spatial-fold-match` (static MCQ) vs `spatial-mirror-mosaic` (interactive tactile reflection).
- *Flexibility Rule-Switch:* `flexibility-task-switch` (static Adaptive, zero-switch seeds, wrong-answer speed boost) overlaps `flexibility-color-stroop` and `flexibility-must-sort`.
- *Speed Ascending Order:* `speed-order-sweep` (wrong-tap-free mashing exploit) overlaps richer `math-value-ordering`.
- *Attention Grids:* `attention-odd-one-out` vs `attention-visual-search` (closely related scan tasks).

Curating the catalog down to a tighter, uniformly tested set on one shared surface kit would materially raise perceived craft and reduce maintenance debt compared to carrying 43 uneven games.

---

*Per-game forensic tables for all 43 games:* [GA.md (Attention & Flexibility)](GA.md) · [GB.md (Language & Logic)](GB.md) · [GC.md (Math & Memory)](GC.md) · [GD.md (Speed & Spatial)](GD.md).
