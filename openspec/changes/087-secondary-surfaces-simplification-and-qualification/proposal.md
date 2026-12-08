# Proposal — 087-secondary-surfaces-simplification-and-qualification

## Why

Completing the core data, design system, continuous workout, and 35-game catalog waves leaves secondary user surfaces (Games Library, Progress, Profile, Rewards, Data Management, Onboarding) needing final Atelier polish and simplification — cutting helper-text bloat, consolidating `/progress-detail` overlap, removing statistical jargon (`±1σ`, `pp/day`, 10+ `explainMetric` walls), fixing `rewards.tsx`'s hardcoded `router.replace("/(tabs)/profile")` back stack and dual toast+banner spam, collapsing raw JSON backup paste behind an Advanced toggle, and wiring unified flat-2D covers across all 35 active games. Finally, the complete personal-use application must pass adversarial whole-app qualification (native Android/ARTEMIS E2E journeys, before/after contact sheets, performance/memory comparison, full source/CI gates, Codex-reviewed PR integration, and lawful Campaign 080 reconciliation).

## What Changes

- **Atelier Games Library (`(tabs)/games.tsx`):** Clean search (`Search 35 games`), edge-faded horizontal domain pills with color dots, ONE featured card with direct `Play` CTA, and unified flat-2D cover grid with mastery dots; zero helper text.
- **Atelier Progress (`(tabs)/progress.tsx` + drill-downs):** Consolidate `/progress-detail` overlap into Progress + `progress-domain` + `progress-game` (keeping a clean redirect shim if deep-linked), adopt Atoms/Brilliant 12-week emerald activity heatmap and flat-2D domain emblems, scope visible cards to the top `7d/30d/90d/All` selector, remove textbook jargon and duplicate weekday lists.
- **Atelier Profile, Rewards & Data Management:** Clean Profile identity card, `SegmentedControl` Appearance picker, spacious 48dp Sensory switches (`Sound Effects`, `Haptics`, `Reduce Animations`) with zero helper subtitles, `router.push` navigation, unified Rewards + Streak Protection shop using `BackLink` + `useSafeBack` without dual toast+banner spam, and clean Data Management collapsing raw JSON text behind `"Advanced"`.
- **Whole-App Personal-Use Qualification & Delivery (`PR-25..PR-28`):** Execute all repo/CI gates, verify canonical spec store (`generate-spec-store.mjs --check`), run native Android emulator + external ARTEMIS E2E journeys (fresh start & returning profile, continuous 4-leg workout, all 35 games, offline airplane mode, backup/restore/wipe, light/dark/compact/reduced-motion/muted), capture before/after screenshot contact sheets & performance/memory measurements, document controlled local install steps, complete independent adversarial review + GitHub `@codex review` PR workflow, and lawfully reconcile Campaign 080.

## Capabilities

### New Capabilities

- `secondary-surfaces-and-qualification`: Cohesive Atelier Games Library, Progress, Profile, Rewards, and Data Management surfaces with progressive disclosure, followed by full personal-use device/source qualification, Codex-reviewed PR delivery, and clean Campaign 080 closure.
