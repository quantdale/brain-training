# Tasks — 085-catalog-wave-2-speed-and-math

- [ ] 1.1 Retire `speed-color-match` into `RETIRED_GAME_METADATA` and regenerate the game registry.
- [ ] 1.2 Polish `speed-order-sweep` (PR-17 press dedupe/onset/`>=` tie, copy bug, SVG trail, auto-advance) and `speed-reaction-time` (identical Go/No-Go wait copy fixing `PR-15`, `onPressIn` + committed onset, parameter Adaptive rating, SVG tension ring, 2-trial tutorial).
- [ ] 1.3 Redesign `speed-quick-compare` (direct-tap Left/Right split-card duel, fix sum-tie & wrong-tap speed `AT-08`, auto-advance, interactive tutorial) and `speed-tap-rush` (embedded radial halo, 44dp physical edge inset, post-layout onset, Go/Decoy twist, focusable a11y grid `PR-19`).
- [ ] 1.4 Polish `math-equation-builder` (direct 2-tile merge + Undo/Split eliminating `PR-18` orphan `(` and silent Submit), `math-fast-math` (per-problem Adaptive speed norm `PR-17`, auto-advance sprint), and `math-value-ordering` (matched-band expressions/fractions/powers fixing `AT-09` + interactive tutorial).
- [ ] 1.5 Upgrade `math-number-line-estimation` (remove `%` spoiler `AT-01`, direct-drag SVG ruler + floating loupe, coarse/fine a11y controls `PR-19`, animated tolerance band, interactive tutorial) and redesign `math-missing-operator` (multi-op balance equations, exclude wrong RT `AT-08`, fix reveal a11y).
- [ ] 1.6 Remove duplicate in-stage Score strips across all 9 Wave 2 games, bump affected `versions.ts`, and pass `typecheck`, `eslint`, `validate-provenance`, and Wave 2 Jest suites.
