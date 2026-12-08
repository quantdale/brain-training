# Proposal — 085-catalog-wave-2-speed-and-math

## Why

Our Phase A audit confirmed severe fairness, spoiler, and interaction flaws across Speed and Math: `speed-color-match` literally prints the graded swatch color on screen (`PR-15`) and duplicates `flexibility-color-stroop`; `speed-reaction-time` leaks upcoming NO-GO trials in wait copy (`PR-15`) and measures finger-lift `onPress` lag (`PR-17`); `speed-quick-compare` forces indirect option-button hunting and inflates speed on wrong taps (`AT-08`); `speed-tap-rush` clips 44dp edge targets and blocks TalkBack (`PR-17`, `PR-19`); `math-number-line-estimation` prints exact `Your position: XX.X%` live (`AT-01`) and requires >200 swipes in 6s on Expert (`PR-19`); `math-equation-builder` `Group`+`Undo` leaves orphan `(` and Submit silently no-ops (`PR-18`); `math-fast-math` normalizes Adaptive speed against the wrong starting budget (`PR-17`); `math-missing-operator` is solved by magnitude shortcuts and counts wrong RTs (`AT-08`); and `math-value-ordering` suffers Expert scale separation (`AT-09`) and passive tutorials.

## What Changes

- **Speed Wave (`5 → 4` active games):** Retire `speed-color-match` via `RETIRED_GAME_METADATA`; polish `speed-order-sweep` (fix press dedupe, onset, `>=` tie, copy bug + SVG sweep trail + auto-advance) and `speed-reaction-time` (identical wait copy, `onPressIn`, committed onset, parameter-based Adaptive rating, SVG tension ring, 2-trial Go/No-Go tutorial); redesign `speed-quick-compare` (direct-tap Left/Right split-card duel, fix sum-tie & wrong-answer speed, auto-advance, interactive tutorial) and `speed-tap-rush` (embedded radial halo, physical 44dp edge inset, post-layout onset, `onPressIn`, Go/Decoy twist, discrete focusable a11y grid mode).
- **Math Wave (`5` flagship games):** Polish `math-equation-builder` (direct-manipulation 2-tile merge with single-step Undo/Split eliminating PR-18 paren bugs + live validation hint), `math-fast-math` (per-problem Adaptive budget normalization + 8–12 rapid auto-advancing sprint), `math-number-line-estimation` (remove `%` spoiler, direct-drag SVG ruler with floating loupe, coarse `±10%` + fine `±1%` accessible controls, animated tolerance band, interactive tutorial), `math-value-ordering` (matched-band expressions/fractions/powers on all tiers + flip-to-reveal + interactive tutorial); redesign `math-missing-operator` (2-slot precedence & balanced equations defeating magnitude shortcuts, exclude wrong RT, fix reveal a11y).

## Capabilities

### New Capabilities

- `catalog-wave-2-speed-math`: Fair, high-flow Speed (4) and Math (5) games featuring direct manipulation, spoiler-free spatial estimation, accurate timing/scoring, interactive tutorials, and `speed-color-match` retirement via tombstone.
