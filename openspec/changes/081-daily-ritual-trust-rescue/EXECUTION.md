# Execution Plan — Campaign 081 (Day Mode)

1. Unpark repository and bind governance (`GOVERNANCE.json`, `STATE.md`, `CURRENT_CAMPAIGN.md`, `EXECUTION_PROMPT.md`, `task-ownership.json`, `docs/PARKED.md`) to `081-daily-ritual-trust-rescue`.
2. Execute Phase 1A via 4 disjoint parallel coder packets (`1A-1`..`1A-4`), run local gates + Expo Web + Native Android AVD baseline (`1A-5`), then commit & push.
3. Execute Phase 1B via 4 disjoint parallel coder packets (`1B-1`..`1B-4`), verify provenance/tests/live flows, then commit & push.
4. Execute Phase 1C via 4 disjoint parallel coder packets (`1C-1`..`1C-4`), regenerate deterministic registry & covers (`43 → 30`), run full local gates + Android AVD + Web 4-leg workout verification, update durable state, commit & push.
