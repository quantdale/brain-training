# Security and privacy review at cad27da3

Paths below are relative to `apps/mobile/` unless marked repository root. Confidence follows severity in headings. Static control flow establishes exposure conditions. No personal data, live imports, destructive operations or adversarial inputs were used.

## Reachability

VERIFIED in source. Camp is profile in both `src/components/app-tabs.tsx:22` and `src/components/app-tabs.web.tsx:26`. The route `src/app/(tabs)/profile.tsx:1` re-exports Brio. Its `src/brio/screens/you-screen.tsx:957-962,993-996` opens Data Management and About. This links the findings to the current product.

### SP-01 | Low | High | Android copies a selected document before applying the backup size limit

VERIFIED ordering, PARTIALLY VERIFIED resource risk. Camp → Backups & Data → document picker calls `src/app/data-management.tsx:410-418`. In `src/data-portability/file-transport.ts:389-414` all file types are accepted and caching is requested. Installed Expo Document Picker 57.0.2 matches `package-lock.json:7642-7644`. Its `node_modules/expo-document-picker/android/src/main/java/expo/modules/documentpicker/DocumentPickerModule.kt:82-95,123-133` copies the input stream to cache before returning the asset. Neither copy branch applies the application's 64 MiB ceiling (`src/data-portability/deserialize.ts:52`).

An accidentally selected large file can therefore occupy scarce local space or take substantial time before rejection. The size check at `src/data-portability/file-transport.ts:195-204,409-410` does protect the subsequent JS read when sizes are known. Cleanup at lines 367-374 and 412-414 can reclaim returned cache files. Neither limits peak native copying. A failed copy may never return a URI to this cleanup. Residue, actual delay and low-space behavior are NOT VERIFIED. User selection is necessary. This is a resource-boundary risk with no demonstrated remote access or data disclosure.

### SP-02 | Low | High | Successful wipe leaves the import draft readable in the same screen

VERIFIED source behavior. `src/app/data-management.tsx:168-172,187-216,1095-1124` stores import text separately from preview consent. Consider pasting a training export in Advanced JSON and completing a confirmed wipe without leaving the route. Lines 594-619 clear the export, preview and confirmation but leave the import value bound to the input. A subsequent viewer of the same unlocked session can still read that draft. A user expecting deletion to clear ephemeral training data as well as database records would encounter residual content.

The strongest counterargument is that an import can be an unrelated external document. The wipe explicitly keeps saved backups (lines 1297 onward), and preview invalidation prevents reuse of stale consent. This finding concerns the in-memory form only. Database resurrection, survival after unmount and actual observation on a device are NOT VERIFIED. See [persistence](DB.md) for separate durability issues.

### SP-03 | Low | High | Web privacy screens describe Android backup behavior

VERIFIED disclosure mismatch. `src/components/shell/privacy.ts:9-12` assigns the Android note to every non-iOS platform. `src/app/about.tsx:32` and `src/app/data-management.tsx:1306-1308` interpolate it. Browser users therefore see phone-transfer information where they need to understand the browser storage boundary. `src/db/adapters/expo.web.ts:35-41,115-127` uses IndexedDB for snapshot persistence. Android backup rules cannot establish recovery of that snapshot. Scope is limited by the personal preview designation in repository-root `docs/PARKED.md:24`. No live hosting or SSO assertion was tested.

## Control checks and unresolved assurance

- **Backup scope, VERIFIED configuration.** `app.json:60` registers `plugins/with-android-backup-rules.js:7-15,51-56,70-71`. Both database and files/SQLite exclusions are present. Explicit exports under Documents/backups (`src/data-portability/file-transport.ts:130-132`) remain eligible by design and Android copy discloses this. Share at line 439 is a separate handoff. Name checks at lines 53-64 and cache confinement at 341-374 reduce accidental cross-directory operations. Eligibility does not prove transfer. Final manifest, OS restore, recipient handling and iOS backup contents are NOT VERIFIED. Optional password protection is a future goal in repository-root `docs/PROJECT_CONSTITUTION.md:60`.
- **Development and permissions, PARTIALLY VERIFIED.** `src/sdk/types/qa.ts:14-21,43-53` defaults missing development state to false and guards default forced outcomes. `src/games/speed-tap-rush/screen.tsx:472,508` gates tutorial skip. This sample cannot establish complete release stripping. `app.json:18-20,48-51,79-81` declares no tracking and restricts overlay and microphone access. Compiled permissions, traffic, production logs and third-party runtime behavior are NOT VERIFIED.
- **Supply chain, PARTIALLY VERIFIED.** Counting entries with resolved locations in `package-lock.json` yielded 1,150 with integrity metadata, two declaring install scripts. Integrity fields alone establish neither provenance nor safe execution. Repository-root `scripts/validate-dependency-audit.mjs:3-24` targets production dependencies. Its offline self-test passed 52/52 synthetic cases. Current advisory status, development-tool exposure and native transitive resolution remain NOT VERIFIED. A tracked mobile filename check found no exact .env or files ending in .jks, .keystore or .pem. This was no content or history clearance. See [CI evidence](QA.md).
