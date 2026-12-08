# atelier-design-system Specification

## ADDED Requirements

### Requirement: Cohesive Atelier Light and Dark Theme Parity
All app chrome and game stages SHALL render on theme-native Atelier Light (`#FAFBF9`/`#FFFFFF`) and Dark (`#0E1117`/`#161B22`) surfaces with verified WCAG AA contrast (`≥4.5:1` for text across `surface`, `background`, `surfaceRaised`, and `backgroundElement`), consistent amber-gold `currency` hue across both modes, and 8 non-colliding domain color identities.

#### Scenario: Light-mode gameplay renders on light surface
- **WHEN** a user plays any game in Light mode
- **THEN** the `GameHost` stage and `SessionHeader` render on cohesive light Atelier surfaces without a dark charcoal wrapper

#### Scenario: Contrast audit enforces text token discipline
- **WHEN** `theme/__tests__/contrast.test.ts` runs in CI
- **THEN** every semantic and domain `*Text` and `*SoftText` token passes `≥4.5:1` in both Light and Dark modes and zero screens use low-contrast base tokens for body text

### Requirement: Persisted Reduced-Motion and Tactile Sensory Control
The application SHALL provide a persisted `reduceAnimations` preference defaulting to OS Reduce Motion, honored by all Reanimated and `Animated` transitions, alongside upgraded tactile SFX and semantic haptics with full muted-play equivalence.

#### Scenario: Enabling Reduce Animations collapses decorative motion
- **WHEN** a user enables `Reduce Animations` in Profile → Sensory
- **THEN** screen transitions, tile springs, and celebrations collapse to instant or minimal fades while gameplay clocks and scoring remain identical

### Requirement: Root Shell Safety, Single Celebration Host, and Dead-Code Removal
The root layout SHALL hold the splash screen until bootstrap resolves, expose a root `ErrorBoundary` and `+not-found.tsx`, mount `RewardCelebrationHost` exactly once, and exclude dead prototype/unused assets and dependencies (`prototype.tsx`, `src/prototypes/`, `expo-symbols`, unused 3D domain PNGs) from production builds.

#### Scenario: Reward celebration fires once across mounted tabs
- **WHEN** a reward is claimed while Home and Profile tabs are mounted
- **THEN** exactly one celebration overlay and one accessibility announcement are emitted
