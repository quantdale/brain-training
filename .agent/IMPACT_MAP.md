# Affected-Area Validation Map

Executable rules live in `scripts/validate-affected.mjs` (`RULES`). This table is the human-readable mirror; `node scripts/validate-affected.mjs --check-sync` fails when the backticked path patterns here and `RULES` diverge (counts alone are not sufficient), and CI runs that check.

| Changed area (patterns) | Minimum light validation |
|---|---|
| `scripts/android/**` — Android setup/diagnostics | `node scripts/qa/validate-runtime-qa-contract.mjs`; ARTEMIS runtime-QA contract; no-host-input proof; screenshot/log artifact check |
| `.github/**`, `scripts/**`, `apps/mobile/scripts/**`, `apps/mobile/plugins/**`, `apps/mobile/eslint.config.js`, `apps/mobile/metro.config.js`, `apps/mobile/tests/**`, `.nvmrc` — CI/scripts | run script locally where possible; `npm --prefix apps/mobile test`; `npm --prefix apps/mobile run test:smoke`; `node scripts/validate-comments.mjs --check`; `node scripts/validate-workflows.mjs`; `node scripts/certification/validate-cli-contracts.mjs`; validate workflow behavior through GitHub Actions |
| `scripts/artwork/**`, `scripts/audio/**`, `scripts/assets/**`, `apps/mobile/assets/game-covers/**`, `apps/mobile/assets/world/**`, `apps/mobile/assets/artwork/**`, `apps/mobile/assets/branding/**`, `apps/mobile/assets/fonts/**`, `apps/mobile/assets/sfx/**` — artwork/covers/world/audio assets | `node scripts/artwork/generate-covers.mjs --check`; `node scripts/artwork/generate-emblems.mjs --check`; `node scripts/audio/generate-sfx.mjs --check`; visual/audio spot-check |
| `apps/mobile/src/brio/**` — Brio shell and world surfaces | typecheck; lint; 5-tab Brio shell smoke (Quest / Blitz / Worlds / Atlas / Camp) + daylight/starlight theme check |
| `apps/mobile/src/app/**`, `apps/mobile/src/bootstrap/**`, `apps/mobile/src/routing/**`, `apps/mobile/src/components/game-host/**`, `apps/mobile/src/components/shell/**`, `apps/mobile/src/components/recovery/**`, `apps/mobile/src/components/*.ts`, `apps/mobile/src/components/*.tsx` — app navigation/shell | typecheck; lint; app launch + 5-tab Brio shell navigation smoke (Quest / Blitz / Worlds / Atlas / Camp) |
| `apps/mobile/src/components/discovery/**` — Games discovery and identity surfaces | typecheck; lint; light/dark runtime capture and accessibility audit |
| `apps/mobile/src/workout/**`, `apps/mobile/src/components/workout/**`, `apps/mobile/src/db/workout*.ts` — workout | typecheck; lint; attribution/adversarial review if routing/ownership touched |
| `apps/mobile/src/personalization/**`, `apps/mobile/src/mastery/**`, `apps/mobile/src/spotlight/**`, `apps/mobile/src/components/mastery/**`, `apps/mobile/src/components/spotlight/**` — personalization/mastery/spotlight | typecheck; lint; determinism checks |
| `apps/mobile/src/analytics/**`, `apps/mobile/src/components/progress-charts.tsx` — analytics/progress projections | typecheck; lint; Atlas/Progress numbers unchanged on a seeded snapshot if a projection/envelope is touched |
| `apps/mobile/src/quests/**`, `apps/mobile/src/achievements/**`, `apps/mobile/src/streaks/**` — quests/achievements/streaks progression | typecheck; lint; claim/period-key and persistence reload smoke for affected progression data |
| `apps/mobile/src/theme/**`, `apps/mobile/src/global.css` — theme tokens/registry | typecheck; lint; affected screenshots + contrast check for changed tokens |
| `apps/mobile/src/sync/**`, `apps/mobile/src/data-portability/**` — sync/data-portability | typecheck; lint; export/wipe/import round-trip if envelope changed |
| `apps/mobile/src/content/**`, `apps/mobile/src/registry/**`, `apps/mobile/src/games/**/content/**`, `apps/mobile/src/games/**/registry/**`, `scripts/generate-game-registry.mjs`, `scripts/validate-provenance.mjs` — content/registry/provenance | `node scripts/generate-game-registry.mjs --check`; `node scripts/validate-provenance.mjs --check`; content validation |
| `openspec/**`, `.agent/**`, `AGENTS.md`, `apps/mobile/AGENTS.md`, `README.md`, `ONBOARDING.md`, `docs/**` — OpenSpec/governance | `node scripts/validate-repo-state.mjs`; `node scripts/validate-comments.mjs --check`; `node scripts/validate-task-ownership.cjs`; `node scripts/generate-spec-store.mjs --check`; `npx --yes @fission-ai/openspec@1.9.0 validate --all --strict`; doc/reference consistency |
| `apps/mobile/src/db/**` — SQLite/schema/migrations | typecheck; lint; launch + representative read/write smoke |
| `apps/mobile/src/sdk/**` — Game SDK shared contracts | typecheck; lint; representative canary games + app launch |
| `apps/mobile/src/games/**` — individual game module | typecheck; lint; `node scripts/validate-provenance.mjs --check`; registry `--check` if manifest/index changed; targeted emulator smoke for that game |
| `apps/mobile/src/rating/**` — rating/normalization | typecheck; lint; representative fixed-seed comparisons |
| `apps/mobile/src/progression/**`, `apps/mobile/src/rewards/**`, `apps/mobile/src/cosmetics/**`, `apps/mobile/src/components/rewards/**` — progression/rewards/cosmetics | typecheck; lint; persistence reload smoke for ledger, rewards, and equipped cosmetics |
| `apps/mobile/src/assistant/**`, `apps/mobile/src/entitlements/**`, `apps/mobile/src/notifications/**` — assistant/entitlements/notifications | typecheck; lint; `node scripts/validate-offline.mjs --check` |
| `apps/mobile/src/components/ui/**`, `apps/mobile/src/components/game-ui/**`, `apps/mobile/src/components/themed-*.tsx`, `apps/mobile/src/constants/**` — visual/design-system shared layer | typecheck; lint; affected screenshots + representative canary screens |
| `apps/mobile/src/hooks/**`, `apps/mobile/src/platform/**` — shared hooks/platform | typecheck; lint; app launch + 5-tab Brio shell navigation smoke (Quest / Blitz / Worlds / Atlas / Camp) |
| `apps/mobile/src/components/a11y/**`, `apps/mobile/src/components/a11y.ts`, `apps/mobile/src/components/settings/**`, `apps/mobile/src/components/sensory/**` — accessibility/settings/sensory surfaces | typecheck; lint; accessibility audit + settings/sensory relaunch smoke |
| `apps/mobile/package.json`, `apps/mobile/package-lock.json` — package manifest/lockfile | `npm ci`; `node scripts/validate-repo-state.mjs`; `node scripts/validate-expo-alignment.mjs`; `node scripts/validate-offline.mjs --check`; typecheck |

Full catalog, stress, broad visual regression, failure injection, and deep performance profiling belong to explicit hardening campaigns unless a Critical/High issue requires targeted repair.

`--strict` is an orchestrator tool, not a CI gate: run
`node scripts/validate-affected.mjs --strict <source paths>` on the source
subset of a change to prove every touched source path maps to an area. CI
cannot run it over raw diffs because evidence and configuration paths
legitimately match no area. `node scripts/validate-affected.mjs --self-test`
pins the matching semantics offline.
