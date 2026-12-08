# secondary-surfaces-and-qualification Specification

## ADDED Requirements

### Requirement: Simplified Atelier Games, Progress, Profile, Rewards, and Data Management Surfaces
Secondary tabs and leaf routes SHALL follow the Atelier Light & Dark visual system without helper-text clutter, exposing direct Play in Games Library, a calm window-scoped Progress overview with 12-week heatmap and flat-2D domain emblems, unified Profile settings with `Reduce Animations`, single-feedback Rewards navigation using `useSafeBack`, and truthful Data Management with collapsed advanced JSON controls.

#### Scenario: Rewards back button returns to caller route
- **WHEN** a user opens `/rewards` from Home or Profile and taps Back
- **THEN** navigation returns to the actual caller route via `useSafeBack` rather than hardcoding `router.replace("/(tabs)/profile")`

### Requirement: Evidence-Backed Personal-Use Qualification and Reviewed Delivery
Before final integration, the candidate SHALL pass all hermetic source/OpenSpec/lint/type/test/security gates, execute native Android/ARTEMIS runtime journeys covering the continuous workout, all 35 active games, both themes, offline persistence, and backup/restore on a disposable target without host input interference, record honest hardware exclusions, and complete Codex-reviewed GitHub PR integration without publishing public binary artifacts.

#### Scenario: Final qualification records honest platform tiers and passes all source gates
- **WHEN** final personal-use qualification completes on the exact candidate SHA
- **THEN** every source/CI gate passes, Android native evidence is bound to the exact commit and APK digest, unavailable hardware tiers are explicitly labeled `NOT VALIDATED` or `BLOCKED_EXTERNAL`, and zero public APK or web-bundle artifacts are uploaded
