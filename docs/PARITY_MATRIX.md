# Product Parity Matrix

**Purpose:** durable inventory of product capabilities to eventually match or surpass through original implementation. This is feature/mechanic parity, not direct cloning.

Legend: `DEFERRED`, `PLANNED`, `FOUNDATION`, `IMPLEMENTED`, `HARDENED`, `RETIRED`.

`IMPLEMENTED` denotes a shipping source path, not release acceptance or full
fulfillment of a requirement. See the [production-readiness handoff](audits/production-readiness/README.md)
for evidence limits and remaining work.

| Area | Capability | Status | Notes |
| --- | --- | ---: | --- |
| Core | Offline-first gameplay | IMPLEMENTED | Offline-boundary suite + `scripts/validate-offline.mjs` (985 files clean, re-verified 2026-09-30 at `47fffee`) |
| Core | Optional account | DEFERRED | Local profile first |
| Core | Cross-device sync | DEFERRED | Local-first future Supabase direction |
| Training | Daily Workout | IMPLEMENTED | Deterministic 4-game daily + rerolls; **V3** signal-ranked selection (base set stays pinned-deterministic, ordering re-ranked by weighted signals: weak/undertrained/stale domain, novelty, trend, PB-proximity, difficulty-fit, overexposure) with truthful per-game reasons (metadata v2) |
| Training | Adaptive difficulty | IMPLEMENTED | Named Adaptive mode and per-game parameter adjustment; some effective-difficulty wiring and calibration are incomplete |
| Training | Manual difficulty | IMPLEMENTED | Easy/Normal/Hard/Expert; Adaptive is a separate mode |
| Training | Personalized recommendations | IMPLEMENTED | **V3** explainable weighted signals (weak/undertrained/stale, novelty, trend, PB-proximity, difficulty-fit, overexposure) + recency avoidance + reroll economics (1 free + 25-coin paid, ledger -25) |
| Training | Mastery ladder (per-game capability) | IMPLEMENTED | Versioned ladder unplayed→developing→proficient→advanced→mastered (MASTERY_VERSION=1, one GROUP BY pushdown per load via getMasteryInputs, pure engine with next-milestone text); Game Detail card + Progress distribution/closest-milestones + Home strip |
| Training | Daily Spotlight (deterministic daily featured game) | IMPLEMENTED | Offline deterministic daily rotation (v1) with Home card + completion state, per-date determinism + rotation; `src/spotlight` |
| Games | Memory catalog | IMPLEMENTED | Memory (Phase 2) + Sequence Memory (Phase 4) + Pattern Tap Back (Phase 5) + Grid Recall + Running Order (Wave 02) + Pair Recall (009, associative re-pairing) + Prospective Cue "Cue Keeper" (010, event-based prospective memory) — 7 games |
| Games | Attention catalog | IMPLEMENTED | Visual Search (Phase 2) + Odd One Out (Phase 4) + Target Count (Wave 01) + Symbol Tracker (Wave 02) + Sustained Vigilance "Signal Watch" (010, SART-like go/no-go) — 5 games |
| Games | Speed catalog | IMPLEMENTED | Reaction Time (Phase 2) + Tap Rush (Phase 4) + Color Match (Phase 5) + Quick Compare (Wave 02) + Order Sweep (010, rapid ordering under draining windows) — 5 games |
| Games | Math catalog | IMPLEMENTED | Fast Math (Phase 2; 010: expert two-step tier) + Missing Operator (Phase 4; 010: expanded template bank) + Equation Builder (Phase 5; 010: bank 25→51 incl. 5-number expert pool) + Number Line (009; 010: non-zero expert origin) + Value Order (010, ordinal ranking of disguised quantities) — 5 games |
| Games | Language catalog | IMPLEMENTED | Word Match (Phase 2) + Word Scramble (Phase 4) + Sentence Builder (Phase 5) + Context Fit + Word Chain (Wave 02) + versioned content packs — 5 games |
| Games | Logic & Problem Solving catalog | IMPLEMENTED | Next in Sequence (Phase 2) + Code Cracker (Phase 4) + Rule Grid (Wave 01) + Deduction Table + Order Path (Wave 02) — 5 games |
| Games | Flexibility catalog | IMPLEMENTED | Card Sort (Phase 2) + Color Stroop (Phase 4) + Cue Shift (Wave 01) + Rule Flip + Task Switch (Wave 02) — 5 games |
| Games | Spatial catalog | IMPLEMENTED | Mental Rotation (Phase 2) + Transform Match (Phase 4) + Grid Navigator (Wave 01) + Coordinate Turn + Fold Match (Wave 02) — 5 games |
| Progress | Overall performance score | IMPLEMENTED | Equal-weight composite with baseline values for untrained domains; staleness is reported, not used to reduce a domain's weight |
| Progress | Domain ratings | IMPLEMENTED | Stale-marked, no inactivity decay; domain progression currently adds per-session deltas, not a lifetime/recent hybrid |
| Progress | Per-game analytics/records | IMPLEMENTED | Per-game drill-down (`/progress-game`) with score/accuracy/reaction trends, personal records, recent vs lifetime |
| Progression | XP/global player level | IMPLEMENTED | 50·L·(L−1) curve; sessions + awards compose lifetime XP |
| Progression | Achievements | IMPLEMENTED | Expanded catalog (milestone/volume/streak/perfect + Wave 02: depth/breadth/consistency/accuracy/personal-best/workout-completion families, aggregation snapshot builders) with progress, claim, celebration |
| Progression | Daily/weekly quests | IMPLEMENTED | Deterministic daily/weekly pool (3+3 active) with progress + claim UX, celebration |
| Progression | Earnable currency | IMPLEMENTED | Append-only ledger; spend paths (rerolls, streak items, cosmetics) — atomic/idempotent, no pay-to-win |
| Progression | Streak freeze/recovery | IMPLEMENTED | Costs/limits + inventory + transactional atomic apply/claim + milestones + celebration |
| Progression | Cosmetics/themes | IMPLEMENTED | Expanded registry (avatar frames/accents/celebrations) with earn/unlock/equip + persisted equipped state + `/rewards` hub |
| UX | Favorites | IMPLEMENTED | Library quick access + filters |
| UX | Search/filter | IMPLEMENTED | Required for large catalog |
| UX | Interactive tutorials | IMPLEMENTED | Replayable, QA bypass |
| UX | Audio/haptics | IMPLEMENTED | Real `expo-audio` + `expo-haptics` engine behind the `AudioHapticsService` SDK seam; canonical feedback events (tap/correct/wrong/success/failure/record/reward); sfx + haptics toggles persist into profile settings JSON; global off + per-channel disable; assets preloaded/released. Music remains DEFERRED (no BGM control exposed). Theme selection IS persisted. See `docs/DEFERRED_DECISIONS.md`. |
| Content | Deterministic procedural generation | IMPLEMENTED | Seeded per game, versioned |
| Content | Curated versioned packs | IMPLEMENTED | Language pack + pack registry seam |
| Data | Manual backup/export/import | IMPLEMENTED | Versioned, checksummed envelope; preview/dry-run; merge/replace with dedupe/idempotency; integrity/future-version rejection; atomic + rollback. 010: single-pass serialization + durable file transport (document directory) + share/picker seams. 011: engine round-trips device-proven via pulled-DB evidence; native requires made lazy (stale dev-client guard). 028: production export uses the single-pass bundle path; import cross-validates quest/achievement FKs. SAF share/picker SYSTEM-SHEET flows still deferred (need interactive consent surfaces the runtime controller cannot drive) |
| Data | Password-encrypted backups | DEFERRED | Constitution §7 "eventually"; not implemented — backups are a plaintext checksummed JSON envelope and the checksum is integrity-only, not a MAC. Explicitly recorded in `docs/DEFERRED_DECISIONS.md` (Campaign 028 D1); passphrase/KDF/recovery design must not be invented during unrelated work |
| Platform | Sync readiness seams | IMPLEMENTED | `src/sync` (010): DTO/tombstone conventions, table descriptors, change-log seam, conflict-policy resolvers, no-op engine. No network code; device-instance-id migration documented, not applied |
| Platform | Performance instrumentation | IMPLEMENTED | `sdk/perf` (010): dev-only mark/measure ring buffer (session start / first interaction / persist / snapshot load). No production overhead path verified on device yet |
| Platform | Notification preference model | IMPLEMENTED | `src/notifications` (010): preference + schedule-intent types only; no scheduling decided, no expo-notifications usage |
| AI | Advisory context seam | IMPLEMENTED | `src/assistant` (010): advisory-only context summary DTOs (`advisoryOnly: true` literal); no provider/network |
| Data | Full deletion | IMPLEMENTED | Local deletion workflow with counts + DELETE confirmation; append-only triggers remain valid |
| AI | AI assistant/RAG | DEFERRED | Advisory only by default |
| AI | AI-generated validated challenges | DEFERRED | Never unvalidated scoring content |
| Social | Leaderboards/friends/leagues | DEFERRED | Explicitly out of current scope |
| Commercial | Entitlements abstraction | IMPLEMENTED | `src/entitlements` seam (010): provider interface, feature keys, local all-unlocked default; no billing provider (validation deferred to Campaign 011) |
| Commercial | Paid/free tiers | DEFERRED | Model not finalized |
| Commercial | Ads | DEFERRED | Possible future option |
| Commercial | AI credits | DEFERRED | Separate from normal currency |
| Platform | Android autonomous QA | IMPLEMENTED | External Google ARTEMIS runtime at `D:\Tools\artemis` with Flash/Pro task traces; repository `scripts/android/` is setup/evidence only |
| Platform | iOS compatibility | IMPLEMENTED | Hosted Debug Simulator compile and process liveness; dated Release Simulator UI and unsigned device build evidence in [App Store readiness](release/APP_STORE_READINESS.md). Current bundled runtime, physical device and signing are not qualified. |
| Platform | iOS autonomous QA | DEFERRED | Later |
