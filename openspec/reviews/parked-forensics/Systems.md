# Architecture, reliability and performance

[Review index](README.md) · [Storage](DB.md) · [Verification](QA.md)

Paths below start at `apps/mobile/src/` unless prefixed by repo. Static verification covers control flow. Event ordering, user prevalence and timings remain PARTIALLY VERIFIED or NOT VERIFIED as specified.

## Boundaries under load

Expo Router's thin tab routes now delegate to Brio. Registry metadata is independent of code loading. Compare `registry/registry.generated.ts:11,627–631` with `app/game/[id].tsx:75–102`. Dynamic module validation can fail after discovery. Rejection bookkeeping in `registry/registry.ts:129,207` is diagnostic. A current manifest proves neither a successful React mount nor a usable first round. Keeping retired identities separate preserves attribution in `progression/sync.ts:74,110,242`. This is a material difference from the historical AT-14 concern.

### SYS-01 | Medium | High | Failed reads look like a new or unchanged player

Confirmed presentation defect, VERIFIED in source. Reject just the balance read on a first successful database open. The ten-way Promise.all in `brio/data.ts:74–109` discards even successful history and XP reads. The hook sets error and then loaded in `hooks/use-db-data.ts:146–174,196–198`. Atlas destructures only data in `brio/screens/stats-screen.tsx:177,189–193,628`. It computes level and shows sessions from the zero fallback (`brio/data.ts:50–66`). On refresh, retained values can instead be stale (149–159). Expected distinction between unreadable and empty is explicit in `hooks/use-db-data.ts:14–26`. This can suggest loss despite intact records. A separate reward collection failure maps directly to an empty inbox at line 109.

The same settled flag becomes evidenceReady in `brio/screens/today-screen.tsx:185–190`. Compare `workout/use-workout.ts:190–234,270–273`. Existing plans take precedence and cold loading is guarded. A failed initial journal plus functioning plan store permits a new plan with neutral evidence. ADR-0009 permits degraded fallback, so this is a consequence of the silent failure, not an independent violation.

### SYS-02 | Medium | High | A degraded read can lower a saved Blitz record

Conditional write defect, PARTIALLY VERIFIED. With a stored Sprint best of 900, start on a fresh mount where an unrelated journal query fails and the local best is zero. Complete a 300-point run before a successful refresh. `brio/screens/blitz-screen.tsx:681–722,1131–1157,1177,2237` takes the comparison baseline from memory. Lines 1001–1025 write both maxima against that baseline. The profile transaction in `db/profile.ts:76–97` serializes merges but replaces matching keys. Thus the stored 900 can become 300 when the write succeeds. No permanent storage outage is required. Endless has an additional hydration read, so the Sprint trace is stronger. A legacy prismFlowBestScore can mask the stored regression in the display (brio/data.ts:119–126). No live record was altered.

Reward persistence has different semantics. Lines 943–997 check ledger identity inside the XP and coin transaction. Profile bests follow outside it. A preference failure need not mean rewards failed. The retry check and `data-portability/apply.ts:96–104` argue against inferring duplicate credit from this split alone.

### SYS-03 | Low | High | Sprint accepts responses between expiry and the next tick

Confirmed guard gap, PARTIALLY VERIFIED for observable impact. `brio/screens/blitz-screen.tsx:1179–1196` checks a wall-clock deadline every 100 ms. Lines 1493–1499 and 1558–1565 check pause, lock and puzzle type but omit the deadline. A correct response dispatched after expiry before the interval callback increments the stats consumed by finishRun (1110–1129,1301 onward). A busy event loop can change the window. No measured advantage or repeatability rate. Pause recomputes remaining time at 1224, and the AppState listener at 1288–1298 covers backgrounding. Whether tab navigation keeps the clock alive needs a separate foreground journey with `components/app-tabs.tsx:142–163`.

### SYS-04 | Medium | High | Every dock destination pays for the whole journal

Architecture and scaling risk, VERIFIED query shape, NOT VERIFIED latency. `brio/screens/` consumers are today-screen.tsx:180, games-screen.tsx:80, stats-screen.tsx:177, you-screen.tsx:162 and blitz-screen.tsx:674. Each mounts the hook and refreshes on focus (`brio/data.ts:149–159`). A player entering Blitz for a best score also requests all game counts, lifetime XP and distinct activity dates. `db/sessions.ts:709,769,814–826` includes a DISTINCT computed date with descending order. The 60-row recent limit does not bound these aggregates. Dates returned grow with active days. In-flight cancellation in the hook prevents obsolete publication, without cancelling the underlying reads. Progression throttling at data.ts:105–108 applies after this cost.

The common projection reduces inconsistent calculations but couples availability, history work and navigation. The relevant performance comparison is cold mount versus repeated focus with identical recent rows and increasing lifetime history. Query plans, heap, native bridge time, dropped frames, battery, audio decode and image residency have no fresh measurements here. Screen line count alone cannot establish frame loss.

### SYS-05 | Low | High | A green state check reports a campaign the owner stopped

Deliberate compatibility exception, VERIFIED. Repo `docs/PARKED.md:3–14`, `.agent/STATE.md:1–4` and `.agent/GOAL.md:1–5` stop work. `.agent/GOVERNANCE.json:3–5` and `.agent/CURRENT_CAMPAIGN.md:1–5` identify 080 as active. Line 6 of CURRENT_CAMPAIGN explicitly overrides that label and explains that the validator requires it. Running `node scripts/validate-repo-state.mjs` at cad27da3 printed PASS and active 080. A tool relying on that signal can route into superseded work. The historical four-tab contract in `docs/PROJECT_CONSTITUTION.md:105–111` and 42-game header are also unsafe as current UI or catalog oracles. No evidence this actually restarted a campaign.

## Cross-system checks after independent review

**Result ownership.** `app/results.tsx:187` invokes `workout/use-workout-result-advance.ts:85–151`. A second advance is an obvious concern until compared with `db/sessions.ts:394–417,507–576`. The latter validates game provenance, assigns currency ownership, applies ratings and advances a valid leg within the completion transaction. The former checks session ownership against the stored instance before recovery, separately handling catalog repair. Two call sites alone do not demonstrate two increments. Process termination between persistence and navigation, concurrent results mounts and stale deep links remain NOT VERIFIED on device.

**Rewards and recovery.** `rewards/inbox.ts:190–244,263–279` dispatches individual claim flows and catches failures per item. Partial batch success is possible by design. The once-only keys described at lines 7–13 are stronger evidence of intended retry behavior than a disabled button, but this review did not force concurrent imports and claims. `progression/sync.ts:204–265` combines awards with session XP and covered dates. No inference that level, rating, balance and streak move together is justified.

**Browser cost.** `db/index.ts:257` calls `db/profile.ts:57–61`. Even an ignored INSERT can satisfy the mutating SQL test at `db/adapters/expo.web.ts:145,231–234`. Lines 156–189 and 289 schedule full-image work even when a transaction makes no effective change. This amplifies DB-02 and puts a history-dependent cost outside SYS-04's reads. Coalescing can reduce saves. No browser duration or memory peak measured.

**Open restoration question.** Compare `app/data-management.tsx:594–618` with `brio/screens/blitz-screen.tsx:681–722,1029–1045`. Workout and progression state receive invalidation. Best scores also live in local maxima. If a tab survives a wipe or replacement, can an old maximum remain visible or be written back with a new streak? Component retention across this journey is unverified, so this remains outside the register.

## Rendering cost and platform asymmetry

The 15 JPEGs in apps/mobile/assets/world total 9,136,390 bytes on disk. `brio/artwork.ts:13–33` statically references backdrops, icons and realm art. File bytes do not establish initial download or decoded allocation. Worlds maps the filtered catalog inside a ScrollView (`brio/screens/games-screen.tsx:250,884–907`). Each cartridge mounts a preview stage, but hover or charging gates active animation (`brio/game-cartridge-tile.tsx:285,364–369`). The evidence supports a mount cost proportional to filtered size, not 43 concurrent animation loops. `brio/components.tsx:106–134` explicitly stops the backdrop loop on effect cleanup. Offscreen tab retention, texture reuse and background energy remain unmeasured.

### SYS-06 | Medium | High | Native overlays rely on a style available only in the web implementation

VERIFIED dependency mismatch, PARTIALLY VERIFIED visual consequence. 31 references to StyleSheet.absoluteFillObject in TSX. Under apps/mobile/node_modules, react-native 0.86.3 `index.js:350–351` resolves `Libraries/StyleSheet/StyleSheet.js:29–30` to StyleSheetExports.js. Its lines 21–29,110 expose absoluteFill, with no absoluteFillObject. Compare react-native-web 0.21.2 `dist/exports/StyleSheet/index.js:172–173`, which exports both. Both versions agree with the lock. No app assignment supplying the missing member was found.

In `brio/game-preview-modal.tsx:434–445,871–877` the dimming press target and center host depend on that value for absolute coverage. The native style array or object spread receives no edge pins. This puts dismissal area and placement at risk. `brio/components.tsx:164–186,930–934` also relies on it for the painted layer. Browser observations cannot validate those native layouts. The pause root explicitly sets all four edges (`components/game-ui/pause-overlay.tsx:186–199`), so loss of decorative sizing does not demonstrate a readable paused challenge. No native crash or screenshot asserted.

## SYS-04 measurement supplement

Measured the six session repository reads in `brio/data.ts:90–100` with an in-memory migrated Node SQLite adapter. This is a component measurement only. It excludes the other four reads, progression sync, inbox refresh, disk, the Expo bridge and rendering. No inference of a production frame budget violation.

| Sessions | Distinct dates | Median ms | Observed min–max ms |
|---:|---:|---:|---:|
| 1,000 | 42 | 2.15 | 2.05–3.80 |
| 5,000 | 209 | 7.07 | 6.13–10.82 |
| 20,000 | 834 | 21.08 | 20.42–22.41 |

Windows Node 24.3.0, other tests running concurrently. One warmup then eleven timed Promise.all batches per size with performance.now. Empty JSON objects, 20 XP, 0.6 normalized, three repeating game IDs, one row per hour before 1800000000000 ms, explicit local dates, incremental inserts into the same disposable :memory: database. listRecent(60), getCount, getGameIdCounts, getDailySessionCounts (91 local days), getTotalXp and getDistinctActivityDates all bounded above by the fixed time. This supports history sensitivity despite fixed recent count. Absolute timings are environment-specific.
