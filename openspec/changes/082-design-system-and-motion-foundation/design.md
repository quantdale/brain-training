# Design — 082-design-system-and-motion-foundation

## Architecture & Token Overhaul
- **`apps/mobile/src/theme/tokens.ts`**: Introduce Atelier Light (`#FAFBF9` background, `#FFFFFF` surface, `#111827` text, `#14181F` primary CTA) and Dark (`#0E1117` background, `#161B22` surface, `#1F2630` surfaceRaised, `#F3F5F8` text, `#F4F6FA` primary CTA). Make `stage` theme-native (`#FFFFFF` light / `#161B22` dark) so light-mode gameplay never traps a white card inside a dark box. Fix `currency` to warm amber-gold in both modes, set `Radii.medium = 12`, and delete dead `ArcadePalette`.
- **`apps/mobile/src/theme/contrast.ts` & `contrast.test.ts`**: Extend automated contrast verification to check all `*Text` tokens against `surface`, `background`, `surfaceRaised`, and `backgroundElement` (`≥4.5:1`), plus a static lint/test guard catching base-token text misuse across screens.
- **Shared Motion & Sensory Primitives (`src/components/ui/motion.ts`, `src/components/sensory/`)**: Add Reanimated spring/transition helpers (`useSpringPress`, `useLegTransition`, `useReducedMotionSetting`) backed by a persisted `reduceAnimations` setting (defaulting to OS Reduce Motion) that collapses animations to instant/≤100ms crossfade without affecting monotonic game timers.
- **Root Layout & Single Celebration Host (`src/app/_layout.tsx`)**: Hold OS splash via `SplashScreen.preventAutoHideAsync()` until bootstrap settles; mount `RewardCelebrationHost` once alongside `ToastHost`; export `ErrorBoundary`; add `src/app/+not-found.tsx`; relocate `bootstrap-recovery.tsx` and `storage-unavailable.tsx` to `src/components/recovery/`.
- **Asset & Dead-Code Cleanup**: Generate/optimize the 9 flat-2D geometric Atelier emblems (`assets/artwork/`), upgrade `scripts/artwork/generate-covers.mjs` to emit flat-2D Atelier covers without glossy bars or the 3D `speed-reaction-time.png` outlier, synthesize tactile marimba/wood-block WAVs (`assets/sfx/`), and remove `src/app/prototype.tsx`, `src/prototypes/`, `expo-symbols`, `ArcadePanel`, `Spark`, and duplicated `domainKeyFor`/`domainSlug`/`sparsePointLabels`/`DEVICE_BACKUP_NOTE` helpers.

## Verification Strategy
- Extended `theme/__tests__/contrast.test.ts` (Light + Dark across all surface tiers).
- Jest UI kit, root layout, splash/error-boundary, reduced-motion, and single-celebration-host regression tests.
- `validate-expo-alignment.mjs`, `generate-covers.mjs --check`, `tsc --noEmit`, whole-package `eslint . --max-warnings=0`, and Android/iOS build smoke.
