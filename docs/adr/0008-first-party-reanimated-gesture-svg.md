# ADR-0008: First-Party Adoption of Installed Reanimated 4, Gesture Handler 2, and SVG for Interactive Gameplay & Motion

- **Status:** Accepted (approved at Gate A, 2026-12-08)
- **Date:** 2026-12-08
- **Amends:** `docs/adr/0001-preferred-application-stack.md` and `docs/PROJECT_CONSTITUTION.md` §3

## Context

ADR-0001 (amended 2026-09-30 / Change 071) restricted first-party motion to React Native `Animated` via `usePressFeedback`, noting that `react-native-reanimated` remained installed solely as an `expo-router` peer dependency. Meanwhile, our Phase A audit of all 42 games revealed **0 imports** of `react-native-svg`, `react-native-reanimated`, or `react-native-gesture-handler` across the entire catalog, resulting in static `View`-box boards, tap-only Number Line nudging, teleporting Multiple-Object Tracking, and flat Unicode-glyph puzzles.

Crucially, `apps/mobile/package.json` already ships and aligns with Expo SDK 57 (`validate-expo-alignment.mjs` PASS):
- `react-native-reanimated@4.5.1`
- `react-native-worklets@0.10.1`
- `react-native-gesture-handler@~2.32.0`
- `react-native-svg@15.15.4`

## Decision

1. Authorize first-party use of `react-native-reanimated`, `react-native-gesture-handler`, and `react-native-svg` across `GameHost`, continuous workout transitions, and game boards requiring direct manipulation or crisp vector geometry (Number Line ruler scrubbing, Symbol Tracker continuous MOT orbs, Fold Match 3D fold reveal, Mental Rotation spin-back, Sentence Builder/Word Scramble tile snaps, Order Path DAG, Card Sort swipe-to-pile, SVG anomaly/compass/arc rendering).
2. Add **zero new native dependencies** (do not add `@shopify/react-native-skia` unless a measured profiling bottleneck later proves SVG + Reanimated insufficient).
3. Keep simple press feedback on `usePressFeedback` where adequate.
4. Enforce two non-negotiable safety invariants:
   - **Monotonic Clock Decoupling:** Gameplay clocks, deadlines, and reaction times MUST use monotonic `Date.now()` / committed-onset stamps — never frame counts or Reanimated completion callbacks.
   - **Reduced-Motion Parity:** Every Reanimated animation MUST honor the persisted `reduceAnimations` preference (defaulting to OS Reduce Motion), collapsing to instant or `<= 100ms` crossfade without altering gameplay fairness or timing.

## Consequences

- Unlocks Brilliant.org-caliber direct manipulation and 60/120fps UI-thread motion on Android, iOS, and Web preview with zero new native build complexity.
- Requires keeping Jest Reanimated/GestureHandler mocks deterministic and verifying Android/iOS native builds in CI.
