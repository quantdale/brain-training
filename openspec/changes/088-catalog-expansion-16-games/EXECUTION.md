# Execution Guide — Campaign 088

1. Execute Wave 1 (6 parallel workers: Memory, Attention, Speed), verifying each module's unit and screen tests.
2. Execute Wave 2 (6 parallel workers: Math, Language, Logic), verifying each module's unit and screen tests.
3. Execute Wave 3 (4 parallel workers: Flexibility, Spatial), verifying each module's unit and screen tests.
4. Perform orchestrator convergence across `game-identity.tsx`, `game-previews.tsx`, `scripts/artwork/*.mjs`, deterministic registry & cover generation, and catalog-size pin updates (`30 → 46`).
5. Run all repository static gates, TypeScript typecheck, ESLint, full Jest suite + signal check, coverage floor suite, OpenSpec strict validation, Web production export, and live runtime verification.
6. Transition Campaign 088 to terminal `VALIDATED` state, synchronize docs/state, commit cleanly to `main`, and push.
