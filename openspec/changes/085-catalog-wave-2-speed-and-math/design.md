# Design — 085-catalog-wave-2-speed-and-math

## Speed Wave Architecture (5 → 4)
- **Retire `speed-color-match`**: Move to `RETIRED_GAME_METADATA` (preserving historical sessions/ratings/backups); `flexibility-color-stroop` owns Stroop interference cleanly.
- **Direct-Input Timing Contract**: `speed-reaction-time`, `speed-order-sweep`, `speed-quick-compare`, and `speed-tap-rush` trigger graded taps on `onPressIn`, anchor deadlines/RTs to committed `useLayoutEffect` presentation timestamps, deduplicate repeated physical presses, and eliminate manual `"Next"` buttons via short non-blocking feedback pulses.
- **`speed-quick-compare` Redesign**: Replace the separate option-button row with two full-height side-by-side comparison cards (+ optional centered `=` pill on tie rounds). Exclude wrong taps from `speedFactors` and fix `sum-compare` boundary-tie repair.
- **`speed-tap-rush` Redesign**: Draw a shrinking SVG radial ring directly around each target, enforce `max(radiusPx, 22dp) / arenaWidth` edge clearance, gate clock start on `onLayout` + commit, add Go-orb vs X-decoy discrimination at Normal+, and provide a focusable 3×3/4×4 grid fallback when screen reader is active.

## Math Wave Architecture (5)
- **`math-number-line-estimation`**: Remove `Your position: XX.X%` text readout during live play and hide decile ticks on Hard/Expert; bind Gesture Handler horizontal pan to a crisp SVG ruler with floating loupe pin above the thumb; provide coarse `±10%` and fine `±1%` accessible step controls (≤15 actions on `[250, 750]`); animate shaded tolerance zone on reveal.
- **`math-equation-builder`**: Implement direct 2-tile combining (tap Tile A → operator → Tile B → merged intermediate tile with instant Undo/Split), preventing orphan parentheses by construction and showing actionable shake/hint on non-exact division.
- **`math-fast-math`**: Compute speed score from mean per-problem `1 - elapsedMs / problemBudgetMs`, enable 450ms auto-advance (1100ms on miss), and add `onPressIn` keypad haptics.
- **`math-missing-operator`**: Escalate Normal+ to 2-slot precedence (`a ? b ? c = d`) and balanced equations (`a ? b = c ? d`), exclude wrong RTs from `avgResponseMs`, align `<=` deadline boundary, and update reveal `accessibilityLabel`.
- **`math-value-ordering`**: Generate matched numeric bands across all tiers (sums → ×/÷ → fractions/decimals/% → powers/roots) with strict expression-count preservation and flip-to-reveal evaluated answers.

## Verification Strategy
- Fake-clock exact-deadline tests (both callback orders), negative controls proving NO-GO wait copy is identical, Number Line zero-`%`-leak assertion, Quick Compare/Missing Operator wrong-tap speed exclusion tests, Equation Builder exact-division & undo invariants, and Wave 2 Jest + provenance gates.
