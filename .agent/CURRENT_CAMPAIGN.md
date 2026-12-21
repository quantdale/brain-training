# Campaign 081 — Daily Ritual, Trust & First-Impression Rescue

> **PARKED & VALIDATED (2026-12-21).** Campaign 081 is formally closed in terminal `VALIDATED` state and product development is **PARKED**. Do not start Campaign 2 or any successor work without explicit owner authorization. See [`docs/PARKED.md`](../docs/PARKED.md).

**Campaign id:** `081-daily-ritual-trust-rescue`
**Status:** VALIDATED
**Mode:** day
**Starting SHA:** `a0b9250c`
**Change:** `openspec/changes/081-daily-ritual-trust-rescue`

## Objective (Completed)

Rescued Day-1/Day-7 product trust, established real Native Android runtime ground truth for the Brio UI, delivered real Adaptive difficulty & Mastery progression, and pruned the game catalog from 43 to 30 high-integrity games in three sequential swarm phases plus closeout verification:

- **Phase 1A (COMPLETE — verified on Expo Web + Native Android AVD):** Branding PNG/adaptive icon unification (`1A-1`), Web `wa-sqlite.wasm` P0 crash + backup transport (`1A-2`), global Brio CTA contrast + Home above-fold + OS Reduce Motion + silent-switch + Worlds 1-tap & Favorites (`1A-3`), 6 live game viewport/contrast/SVG fixes (`1A-4`), and Expo Web + Native Android AVD baseline (`1A-5`).
- **Phase 1B (COMPLETE — local gates & convergence tests green):** Shared `sdk/adaptive.ts` + Rating v2 in-place fixes (`1B-1`), all 8 Studio games fixed for real adaptive + live `challengeRating` (`1B-2`), free V4 Workout Shuffle + Quick/Classic toggle + Quest Packs + real `computeMastery()` stars + all 4 native Android follow-ups (`1B-3`), and unified Peak-End Results + Compassionate Rhythm + Day-1 Golden Trio (`1B-4`).
- **Phase 1C (COMPLETE — all gates, Expo Web & Native Android AVD verified green):** Executed 3 merges & 10 retirements (`43 → 30`, 20 total retired tombstones) + Attention secondary-tag cleanup + deterministic registry/30 covers (`1C-1`), closed P0 Speed/Memory/Blitz exploits + Stroop CVD + Card Sort + dead Math generators (`1C-2`), expanded `Brevity Trim` (`48→210`) & `Fourfold Links` (`48→168`) with `sdk/seen-items.ts` LRU (`1C-3`), closed the 0-test Studio gap across 8/8 Studio games (`1C-4`), and fixed the live `setRitualLength` async SQLite race caught on Expo Web.
- **Closeout Hardening & Parking (COMPLETE — 2026-12-21):** Removed 13 orphaned retired cover PNGs, wired persistent bootstrap seen-items LRU storage (`src/bootstrap/seen-items-storage.ts`), hardened retired-game fallback preservation across routes/workouts/history, fixed Web IDB sync-throw promise caching (`file-transport.ts`, `expo.web.ts`), expanded Web IDB/SQLite/game-screen/workout/rating test coverage, reconciled QA coverage contracts and human-facing docs to the 30-game baseline, calibrated `jest-skip-allowlist.json` floors honestly, restored `apps/mobile/src/brio/**` ownership guard, and transitioned governance to terminal `VALIDATED` + `PARKED`.

## Remaining Non-Blocking Observations (Proposed Campaign 2+ — Awaiting Owner Approval)

- Android `uiautomator dump` still sees focused-tab ambient background sparkle animations (`~60fps`) when Reduce Motion is OFF.
- `flexibility-color-stroop` live play has full `● ▲ ■ ◆` CVD symbols; its Guided Practice tutorial can mirror those symbols in Campaign 2.
- At `360×640`, the `Language` radar vertex pill on Atlas ellipsizes slightly (`Langua…`).
- Unified 3 AM rollover inside DB-level daily calendar queries (beyond Rhythm UI rollover) remains deferred to Campaign 2.
- Native iOS runtime, TalkBack/VoiceOver, and physical-device audio/haptics remain `NOT VALIDATED`; external ARTEMIS LLM journeys and Codex review remain externally `BLOCKED`.

## Historical checkpoints

Pre-resumption Campaign 080 / 079 / 078 records live in [`.agent/archive/CURRENT_CAMPAIGN-history-2026-12.md`](archive/CURRENT_CAMPAIGN-history-2026-12.md).
