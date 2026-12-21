# Audit Map — Campaign 081

Maps Campaign 081 work packets to observed findings from the 2026-12-21 Product Rediscovery campaign:

| Work Packet | Source Findings Addressed |
| :--- | :--- |
| `1A-1` | `PERF-01` misnamed JPEG `app-icon.png`; mismatched 3D plastic Android adaptive/monochrome/splash assets |
| `1A-2` | Live P0 `wa-sqlite.wasm` session-#3 OOB crash; fail-open IDB wipe (`DB-01..06`); broken Web backup & dev-CLI error leak; stale `← Profile` copy |
| `1A-3` | Global black-on-coral CTA contrast bug; dark disabled `1.69:1`; Light dock `4.19:1`/`46dp`; first-launch Home CTA below dock; 3-way broken OS Reduce Motion; `playsInSilentMode: true`; inaccessible 950ms hold gate (`UX-03`); write-only Favorites (`UX-10`) |
| `1A-4` | Live `logic-deduction-table` `390×844` off-screen answer clip; `spatial-mental-rotation` `200px` canvas clip; `memory-grid-recall` Android 5×5/6×6 overflow (`GAME-04`); `math-value-ordering` Android 3-col truncation; `flexibility-must-sort` `360×640` overflow; `attention-visual-search` dead `isDark` Light palette & invalid `<Svg>` web prop |
| `1B-1..1B-4` | `GC-01` 7 fake Adaptive modes; 8 Studio static `0.5` `challengeRating`; 50% 1u/1d staircases; V4→V1/V2 Shuffle downgrade (`W-04`); Attention 69.8% tag skew; dual Brain Index conflict; fake `min(5, sessions)` stars (`UX-09`); Quest Pack 1-game bug (`UX-07`); Peak-End double XP/0% confetti/missing `streakDays`; revocable `Lantern Keeper`; midnight 0-reset; First-Session Russian Roulette |
| `1C-1..1C-4` | 43→30 calibrated catalog prune (3 merges + 10 retirements); `GAME-01/02/03/05/09` Speed/Memory/Blitz exploits & dead Math procedural generators; `flexibility-color-stroop` Red/Green CVD & `onPress` lag; `flexibility-card-sort` 350ms wipe & `switchEvery=1`; 48-item verbal starvation (`Brevity Trim`, `Fourfold Links`); 0 colocated tests across all 8 Studio games |
