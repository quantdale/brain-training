# Proposal — 082-design-system-and-motion-foundation

## Why

Visual inspection of baseline native screenshots (`docs/bugfixes/ui-scaling/screenshots/`) and the asset/UI audit uncovered systemic visual, contrast, bundle, and architectural defects: light-mode gameplay embeds white cards inside a hardcoded dark charcoal stage (`theme.stage = '#172132'`), 17+ production sites misuse low-contrast base tokens as text color, `currency` flips from gold (light) to teal (dark), `Radii.small` and `Radii.medium` are identical (`8`), 8 of 9 statically bundled 3D domain PNGs (923 KB = 36% of app media) are never rendered while `speed-reaction-time.png` clashes with 41 flat covers, `RewardCelebrationHost` is mounted 3× causing duplicate overlays/SR announcements, `src/app/prototype.tsx` + `src/prototypes/` (~75 KB) leak into production bundles, and `_layout.tsx` lacks `+not-found.tsx`, a root `ErrorBoundary`, and `SplashScreen` hold.

## What Changes

- **Proposed ADR-0008 (First-Party Motion & Vector Stack):** Authorize first-party use of already-installed `react-native-reanimated@4.5.1`, `react-native-gesture-handler@~2.32.0`, and `react-native-svg@15.15.4` (zero new dependencies) with strict monotonic gameplay-clock decoupling and persisted `reduceAnimations` parity.
- **Atelier Light & Dark Token System (`AT-10`):** Replace Play Lab colors with warm alabaster Light (`#FAFBF9`) and deep obsidian Dark (`#0E1117`), remove dark `theme.stage` in light mode, unify `currency` as warm amber-gold in both themes, establish 8 non-colliding domain palettes (eliminating Logic/Spatial green collision), fix `Radii.medium = 12`, remove phantom `'500'` font weights, fix all 17+ base-token text contrast violations, and extend `contrast.ts` to audit `surfaceRaised` and `backgroundElement`.
- **Unified Flat-2D Asset & Tactile SFX Pipeline (`AT-11`):** Replace the 923 KB unused 3D domain PNGs with 9 crisp flat-2D geometric Atelier emblems (actually rendered across Home, Games, and Progress), remove the 41-vs-1 cover clash via a clean deterministic flat-2D SVG-to-PNG cover generator, and upgrade `assets/sfx/*.wav` to warm synthesized marimba/wood-block tactile chimes.
- **Shell Hygiene & Dead-Code Pruning (`AT-12`, `AT-13`, `PR-19`):** Add `src/app/+not-found.tsx`, export root `ErrorBoundary` in `_layout.tsx`, wire `SplashScreen.preventAutoHideAsync()`/`hideAsync()`, mount `RewardCelebrationHost` once at root, move `bootstrap-recovery` & `storage-unavailable` out of `src/app/`, add persisted `reduceAnimations` sensory preference, and delete `src/app/prototype.tsx`, `src/prototypes/`, unused `expo-symbols`, `ArcadePalette`, `ArcadePanel`, `Spark`, `game-ui/use-reduced-motion.ts`, `shell/progress-track.tsx`, and duplicated helper functions.

## Capabilities

### New Capabilities

- `atelier-design-system`: Cohesive Light and Dark Atelier design tokens with extended WCAG AA verification, non-colliding 8-domain flat-2D visual identities, first-party Reanimated/GestureHandler/SVG motion primitives with persisted reduced-motion control, upgraded tactile SFX, root shell safety/splash hygiene, and dead-code removal.
