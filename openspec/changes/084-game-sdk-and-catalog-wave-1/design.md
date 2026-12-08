# Design — 084-game-sdk-and-catalog-wave-1

## Shared SDK & Host Seams
- **`components/game-host/timers.ts`**: Attach `{ registrationId, cueEpoch }` tokens to `useGameDeadlineTimeout` / `useGameTimeout`; discard stale callbacks, reschedule early wakes deterministically against active monotonic clocks, and freeze cleanly on pause.
- **`components/game-host/use-game-session.ts`**: Provide `beginIfIdle()` so double-taps on Start never throw `DuplicateSessionStartError`.
- **`components/game-ui/tutorial-frame.tsx`**: Support Brilliant-style inline interactive micro-puzzles with instant emerald/amber feedback drawer (`Start Playing` / `Try again`), instant QA bypass, and full accessibility.

## Wave 1 Game Architecture
- **Memory (7 → 5):** Move `memory-pattern-tap-back` and `memory-sequence-memory` to `RETIRED_GAME_METADATA` with `supersededByGameId: 'memory'` and regenerate the game registry; fold Path/Blind/Timed modes cleanly into `memory` with bumped `gameVersion`/`generatorVersion`/`scoringVersion`. Fix committed-onset timing (`useLayoutEffect`), lit-tile a11y labels, Grid Recall 3-state verdict (`found`/`missed`/`extra`), Pair Recall CVD-safe SVG tokens + interactive tutorial, Cue Keeper interactive 4-item stream tutorial, and Running Order 150ms ISI + guaranteed distractor drops (`streamLen >= recallLength + 2..4`).
- **Attention (5):** Replace Odd One Out's 11 Unicode items with a deterministic 50+ SVG geometric anomaly generator (zero red-green color-only pairs); replace Signal Watch's 250ms polling ticker with exact per-phase `setTimeout` deadlines + 5-trial interactive tutorial; rebuild Symbol Tracker as true animated Pylyshyn MOT using seeded deterministic trajectories rendered via Reanimated/SVG; fix Target Count's `buildCountOptions` with seeded asymmetric shifted windows + real Adaptive scaling + interactive tutorial; rebuild Visual Search as Treisman Conjunction Search (target cue card + conjunction distractors + 350ms auto-advance).

## Verification Strategy
- Per-game deterministic seed/generator property tests (including Target Count slot-uniformity chi-square check, Running Order drop-count invariant, Signal Watch exact-deadline fake-clock test, Odd One Out zero-CVD-pair check).
- Shared `timers.ts` stale-callback / pause / early-wake regression suite and `beginIfIdle()` double-tap tests.
- `generate-game-registry.mjs --check`, `validate-provenance.mjs --check`, `typecheck`, `eslint`, and Wave 1 Jest suites.
