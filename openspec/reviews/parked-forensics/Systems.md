# Systems Summary (Companion Index to Architecture, Correctness & Performance Audits)

[Audit Index](README.md) · [Architecture Audit](ARCHITECTURE_AUDIT.md) · [Correctness & Reliability](CORRECTNESS_RELIABILITY_AUDIT.md) · [Performance Audit](PERFORMANCE_AUDIT.md) · [Register](Register.md)

This file retains the `b2e9341d` anchor structure (`SYS-01`–`SYS-06`) and cross-links the expanded forensic analyses in [ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md), [CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md), and [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md).

---

### SYS-01 | Medium | High | Failed reads look like a new or unchanged player
Extended across all four Brio tabs (`today`, `games`, `stats`, `you`). Full analysis: [CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-01--medium--high--failed-reads-look-like-a-new-or-unchanged-player-across-all-four-brio-tabs).

### SYS-02 | Medium | High | A degraded read can lower a saved Blitz record
Extended and adversarially refined to include post-wipe personal-best retention, silent drop of new post-wipe records, SQLite resurrection via the OR guard (`blitz-screen.tsx:1003,1015`), and missing `invalidateProgressionFocusSync()`. Full analysis: [CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-02--medium--high--blitz-retains-stale-or-wiped-records-and-can-lower-or-resurrect-saved-bests).

### SYS-03 | Low | High | Sprint accepts responses between expiry and the next tick
Confirmed at `apps/mobile/src/brio/screens/blitz-screen.tsx:1179-1196, 1493-1499, 1558-1565`: the 100ms wall-clock check leaves a small window where post-expiry answers increment stats before `finishRun`. Clarification on tab switching: `blitz-screen.tsx:2245-2250` mounts active play in a `fullScreen` `<Modal>`, preventing dock taps on native (though Blitz still lacks `useFocusEffect` blur pause on deep links/web and hardware back resumes when paused at lines `1444-1454`).

### SYS-04 | Medium | High | Every dock destination pays for the whole journal
Extended with the newly discovered **2× initial-mount SQLite fetch storm across 7 routes** (`useFocusEffect` + `useDbData` firing 20+ queries per tab mount) and non-virtualized 43-tile Worlds `ScrollView`. Full analysis & Node SQLite timings: [PERFORMANCE_AUDIT.md](PERFORMANCE_AUDIT.md#sys-04--medium--high--duplicate-mount-sqlite-storms-unshared-journal-reads-and-non-virtualized-worlds-grid).

### SYS-05 | Low | High | A green state check reports a campaign the owner stopped
Confirmed: `node scripts/validate-repo-state.mjs` exits `0` reporting `Active campaign: 080-native-product-quality` because the validator schema accepts only `ACTIVE` or terminal `VALIDATED`, even though `docs/PARKED.md`, `.agent/STATE.md`, `.agent/GOAL.md`, and `.agent/CURRENT_CAMPAIGN.md:6` explicitly park the repository indefinitely.

### SYS-06 | Critical | High | Native overlays rely on a style available only in the web implementation
**Escalated from Medium → Critical** after full Yoga flexbox verification and independent adversarial review. Full site-by-site native breakdown (Today workout map, Worlds Realm Portals, Blitz anti-peek Pause Overlay, GameCartridgeTile, GamePreviewModal, GameResults, Prism Sort, Current Match, WorldBackdrop): [CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-06--critical--high--removed-stylesheetabsolutefillobject-breaks-native-layout-and-blitz-pause-anti-peek).
