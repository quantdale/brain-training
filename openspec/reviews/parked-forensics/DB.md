# SQLite, portability and history integrity

Parked forensic review · cad27da3 · 2026-12-19. Paths below start at `apps/mobile/src/` except where explicitly rooted. Severity accounts for the protected personal web preview described in repository `docs/PARKED.md:23–24`. These browser findings do not establish Android or iOS data loss.

## Reachability

`app/_layout.tsx:195–216,389` initializes storage and registers data management. `db/index.ts:12,117,217–259` opens brain-training.db via platform resolution, initializes the connection, migrates, checks guards, removes empty workouts, reconciles workout positions and ensures a profile. `app/(tabs)/profile.tsx:1` exports the Brio You screen. `brio/screens/you-screen.tsx:289,959–962` links directly to data management. Its import path calls applyImport and announces completion (`app/data-management.tsx:540–565`). This establishes a consumer route independent of test fixtures and legacy game hosts. `brio/data.ts:90–101` reads recent sessions separately from aggregate activity and XP. Reverting the database snapshot can revert both the visible journal and durable reward state together.

### DB-01 | Medium | High | Browser commit can report success after snapshot storage aborts

Confirmed error propagation defect. VERIFIED with injected abort, browser quota behavior NOT VERIFIED. `db/adapters/expo.web.ts:34–56,84–98,156–181,280–295,308–316` commits in memory, clears dirty before serialization and awaits a save whose abort, error and completion handlers all resolve. The transaction result therefore cannot attest to persistence. A later successful mutation can rescue the memory image. Closing or reloading first can leave only the pre-import snapshot, including data the user believed replaced. Serialization failure likewise bypasses saving.

In-memory Node probe transpiled the actual adapter with local TypeScript, stubbed module imports including fence registration, supplied a fake SQLite handle logging exec and returning a nonempty byte array from serialize, and made the fake IndexedDB put queue its transaction's onabort in a microtask. A callback returning 42 produced BEGIN, COMMIT, resolved 42 and exactly one put including close. No retry occurred. This checked adapter control flow only. Expected a distinguishable durability failure when storage explicitly rejects the write.

### DB-02 | Medium | High | A stale browser tab can supersede newer history

Confirmed overwrite policy, PARTIALLY VERIFIED consequence. `db/adapters/expo.web.ts:19–21,84–95,113–130,147–181,280–291` opens a private memory database, hydrates once and later puts the entire serialized main database under the same name. The queue and promise chain belong to one adapter. No revision comparison occurs at put. Consider two tabs in the same storage partition opening image S. A commits a new session and finishes saving. B then commits unrelated profile data based on S. The last image lacks A's session. Both writes can succeed. Even a perfectly ordered IndexedDB queue cannot merge the images. A stale tab can similarly restore records removed by replace. Unlike DB-01 this requires no storage failure. No two-tab browser replay performed. Actual concurrent preview use is unknown.

### DB-03 | Medium | Medium | Failed snapshot hydration can lead to replacement of recoverable data

Probable recovery defect, PARTIALLY VERIFIED. `db/adapters/expo.web.ts:59–81,118–130` maps a failed get to absence and continues after deserialize throws. If the resulting memory database is empty and writable, startup runs fresh migrations (`db/index.ts:239–258`, `db/migrate.ts:235–240`). Their transaction commits save to the original key before the player can inspect the old image. A transient read error followed by a successful write can therefore replace prior history even with one tab. The expected distinction is between missing and unreadable history. A permanently unavailable IndexedDB handle also prevents the overwrite. A deserialize failure leaving an unusable connection may halt startup instead. No corrupt user data or real browser storage was exercised.

### DB-04 | Low | High | Failed web BEGIN leaves later standalone writes outside snapshot flushing

Confirmed state defect, VERIFIED under synthetic failure. `db/adapters/expo.web.ts:145–154,166–193,217–220,280–296,308–316` sets inTransaction before BEGIN outside try. Rejection leaves the flag true. Both scheduling and explicit close flushing consult it. Repeating the DB-01 harness with exec rejecting only BEGIN, then awaiting standalone UPDATE and close, yielded zero serialize calls. Expected a standalone write after a failed start to be flushed on close. A subsequent successful transaction resets the flag and snapshots the database. Frequency and a real WASM failure followed by continued use are NOT VERIFIED. Startup failure that discards the adapter limits exposure. Unlike native, web also suppresses rollback errors here. No independent incident inferred from that difference.

## Migration and native durability assessment

VERIFIED in source and selected Node tests. `db/schema.ts:12,751–955` declares v16 and successive versions 1–16. `db/migrate.ts:168–204,235–263,431–449` checks version ordering and rejects newer and negative headers. Each hop couples DDL with user_version, so a failure after earlier committed hops can legitimately leave an intermediate version. Guard recovery by object name cannot by itself attest to equivalent trigger bodies. `db/__tests__/migration-matrix.test.ts:188–229,297–326` iterates populated starts dynamically despite older version language. Counts, object names and FK checks would miss some same-count value substitutions. Fixtures constructed by today's migration definitions do not independently reproduce every shipped database.

`db/adapters/expo.ts:123–156,216–238` keeps foreign key setup and transactions on the main connection. `db/transaction-scope.ts:326–346` releases scope in finally and poisons the connection on rollback failure. This counters the historical concern about moving transactions onto another connection without FK enforcement. Device crash consistency, disk-full handling, native file replacement and power loss remain NOT VERIFIED.

## Backup and history assessment

`app/data-management.tsx:236–243,428–454,487–540` ties preview to text, mode and lossy acknowledgment. `data-portability/apply.ts:381–422,561–589,981–1019,1070–1086` deduplicates by table-specific identities, clears inside replace, checks economy and uses a single transaction. Post-replace progression refresh has separate failure messaging (`app/data-management.tsx:544–565`). SQL rollback evidence does not cover that refresh or durable browser acknowledgment. Merge skips an existing session ID without comparing every field. This agrees with `data-portability/preview.ts:158–166`. No evidence established accidental collisions in normal Brio use.

`db/sessions.ts:465–502,514–557` rechecks the winner on ignored insertion before duplicate rewards. History pages include an ID tie-breaker at lines 692–702 and 910–914. Some limited queries at lines 656–666 and 800 order only by completion time. Equal timestamps warrant investigation before treating those subsets as equivalent. No demonstrated Brio misrating. Offset paging across concurrent changes and divergent cross-device merges remain open.

## Verification boundary

VERIFIED at this checkout from apps/mobile with `node node_modules/jest/bin/jest.js --ci --no-cache --runInBand 'migration-matrix|import-integrity-audit|atomic-trigger-boundary|workout-roundtrip-audit'`. Four suites, 46 tests passed in 13.188 s. Files are `db/__tests__/migration-matrix.test.ts` and `data-portability/__tests__/{import-integrity-audit,atomic-trigger-boundary,workout-roundtrip-audit}.test.ts`. Repository state validator passed. These checks cover representative migration, restore integrity, trigger atomicity and workout round trips. No physical-device, browser lifecycle, real file picker, full historical corpus, sync convergence, sustained load or complete economic reconciliation verification. No production database opened.
