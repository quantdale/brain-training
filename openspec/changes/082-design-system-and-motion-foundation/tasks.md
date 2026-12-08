# Tasks — 082-design-system-and-motion-foundation

- [x] 1.1 Promote Proposed ADR-0008 to `docs/adr/0008-first-party-reanimated-gesture-svg.md` upon Gate A approval and update `docs/PROJECT_CONSTITUTION.md` §3.
- [x] 1.2 Overhaul `apps/mobile/src/theme/tokens.ts` to Atelier Light & Dark tokens (theme-native `stage`, amber-gold `currency` in both modes, 8 non-colliding domain palettes, `Radii.medium = 12`, remove `ArcadePalette`) and extend `contrast.ts` + `contrast.test.ts`.
- [x] 1.3 Migrate all 17+ base-token text color usages (`warning`, `danger`, `success`, `xp`, `accent`) to `*Text` tokens and remove phantom `'500'` font weights.
- [x] 1.4 Implement Reanimated + Gesture Handler shared motion helpers (`src/components/ui/motion.ts`) and persisted `reduceAnimations` sensory preference (`src/components/sensory/`).
- [x] 1.5 Replace the 9 unused 3D domain/workout PNGs with crisp flat-2D Atelier emblems (`assets/artwork/`), upgrade `scripts/artwork/generate-covers.mjs` to unified flat-2D Atelier style (removing the `speed-reaction-time.png` 3D clash), and upgrade `assets/sfx/*.wav` to warm tactile marimba/wood-block chimes.
- [x] 1.6 Add `src/app/+not-found.tsx`, export root `ErrorBoundary`, wire `SplashScreen.preventAutoHideAsync()`/`hideAsync()`, mount `RewardCelebrationHost` once at `_layout.tsx` (removing duplicate mounts from Home/Profile/Rewards), and move `bootstrap-recovery`/`storage-unavailable` to `src/components/recovery/`.
- [x] 1.7 Delete `src/app/prototype.tsx`, `src/prototypes/`, unused `expo-symbols` dependency, `ArcadePanel`, `Spark`, `game-ui/use-reduced-motion.ts`, `shell/progress-track.tsx`, and deduplicate `domainKeyFor`/`domainSlug`/`sparsePointLabels`/`DEVICE_BACKUP_NOTE`.
- [x] 1.8 Run `typecheck`, whole-package `eslint --max-warnings=0`, `validate-expo-alignment`, `generate-covers --check`, and Jest theme/UI/layout suites.
