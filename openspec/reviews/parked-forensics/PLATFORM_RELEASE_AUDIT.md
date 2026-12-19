# Platform & Release Engineering Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Testing & QA](TESTING_QA_AUDIT.md) · [Security & Privacy](SP.md)

**Audited Baseline:** `cad27da3`. Covers Android, iOS, Expo SDK 57 / React Native `0.86.3`, native config plugins (`apps/mobile/plugins/`), CI/CD workflows (`.github/workflows/`), dependency governance, Vercel web preview, and store-release readiness (`docs/release/APP_STORE_READINESS.md`).

---

## 1. Platform Readiness Summary

| Target Platform | Compile / Build Status on `cad27da3` | Runtime Status | Key Blockers |
|---|---|---|---|
| **Android (Emulator / ARM64)** | **BLOCKED** in CI (`QA-01`); native layout broken at runtime (`SYS-06`) | **NOT VERIFIED** | `SYS-06` (`absoluteFillObject` undefined), `QA-01` (provenance), `REL-01` (7 locked Expo pkgs behind bundled floors), `PERF-01` (`app-icon.png` JPEG magic bytes), `REL-04` (`minSdk` 24 vs 31, no release signing/AAB/`ANDROID_VERSION_CODE`) |
| **iOS (Simulator / Physical)** | **BLOCKED** in CI (`QA-01`); native layout broken at runtime (`SYS-06`) | **NOT VERIFIED** | `SYS-06`, `QA-01`, `REL-01`, `PERF-01` (`app-icon.png` JPEG bytes fail App Store PNG validation), `REL-04` (CI Debug Simulator on Xcode 26.6 / iOS 26.5 only; no Release archive/signing/Privacy Policy URL/OSS notices) |
| **Web (`brain-training-mu.vercel.app`)** | **VERIFIED BUILD** (`expo export --platform web` exit 0; `17.7 MB`, `4.57 MB` entry JS) | **PARTIALLY VERIFIED** (browser smoke predates parking; personal SSO preview only) | `DB-05` (backup export broken unconditionally), `DB-01`–`DB-03`/`DB-06` (IndexedDB durability), `SEC-01` (no edge URL budget/CSP/SSO check despite vulnerable `decode-uri-component@0.2.2`), `SYS-09` (`localStorage` theme resurrection) |

---

## 2. Platform & Release Findings

### REL-01 | Medium | High | Expo alignment gate masks seven locked packages behind bundled floors
- **Files:** `scripts/validate-expo-alignment.mjs:235-287`; `apps/mobile/package.json`; `apps/mobile/package-lock.json`; `apps/mobile/node_modules/expo/bundledNativeModules.json` (`expo@57.0.34`).
- **Evidence (VERIFIED via direct lockfile diff):** `node scripts/validate-expo-alignment.mjs` exits `0 (PASS)` because it only checks `package.json` declared semver ranges (`~57.0.22 ⊇ ~57.0.32`), completely ignoring `package-lock.json`. Every `npm ci` build actually installs **7 Expo packages below `expo@57.0.34`'s bundled patch floors**:

| Package | `package.json` | `package-lock.json` (`npm ci`) | `expo@57.0.34` Bundled Floor |
|---|---|---|---|
| `expo-router` | `~57.0.22` | **`57.0.22`** | `~57.0.32` (10 patches behind) |
| `expo-sharing` | `~57.0.21` | **`57.0.21`** | `~57.0.27` |
| `expo-linking` | `~57.0.10` | **`57.0.10`** | `~57.0.14` |
| `expo-sqlite` | `~57.0.3` | **`57.0.3`** | `~57.0.6` |
| `expo-splash-screen` | `~57.0.9` | **`57.0.9`** | `~57.0.12` |
| `expo-build-properties` | `~57.0.21` | **`57.0.23`** | `~57.0.24` |
| `expo-document-picker` | `~57.0.2` | **`57.0.2`** | `~57.0.3` |

### REL-02 | Medium | High | Three-way Reanimated and Gesture Handler contradiction ships unused native modules
- **Files:** `AGENTS.md:219-222`; `docs/PROJECT_CONSTITUTION.md:33`; `docs/adr/0008-first-party-reanimated-gesture-svg.md:1-29`; `apps/mobile/package.json:39-45`; `apps/mobile/src/components/ui/motion.ts:2, 18`; `apps/mobile/jest/setup.js:105-169`.
- **Evidence:**
  1. `AGENTS.md:219-222` states motion uses RN `Animated` and Reanimated is only an `expo-router` peer dep with zero imports.
  2. `PROJECT_CONSTITUTION.md:33` and `ADR-0008` (Accepted 2026-12-08) mandate first-party Reanimated 4 + Gesture Handler 2 + SVG.
  3. `package.json:39-45` directly ships `react-native-reanimated@4.5.1`, `react-native-worklets@0.10.1`, and `react-native-gesture-handler@~2.32.0`, paying native C++/CMake/CocoaPods build time and binary footprint on every prebuild — yet exhaustive scan of `apps/mobile/src/` confirms **0 runtime imports** of all three (`motion.ts` cites ADR-0008 in JSDoc while importing only RN `Animated`; `_layout.tsx` never mounts `<GestureHandlerRootView>`). Only `react-native-svg` is actually imported (31 files).

### REL-03 | Medium | High | Clean-checkout divergence and dependency governance blind spots
- **Files:** `scripts/certification/certify-clean-checkout.mjs:369`; `.agent/DEPENDENCY_AUDIT.md:3-12`; `scripts/certification/dependency-audit-allowlist.json:6-39`; `scripts/validate-dependency-audit.mjs:64-68, 275`.
- **Evidence:**
  1. `certify-clean-checkout.mjs:369` runs `npm ci --ignore-scripts`, diverging from all CI workflows (`npm ci`) and skipping native install scripts required by devDependencies (`fsevents`, `unrs-resolver`, `better-sqlite3`).
  2. `.agent/DEPENDENCY_AUDIT.md:3-12` still claims `glob / GHSA-c6wh-w8c3-cv3g` is unwaived/FAIL even though `31c4e722` already added it to `dependency-audit-allowlist.json:6-15`.
  3. `validate-dependency-audit.mjs:64-68` returns `false` unconditionally for `classification !== 'runtime-accepted-debt'`, so `reviewBy` expiration dates on `build-dev-toolchain` waivers are **never enforced**.
  4. `validate-dependency-audit.mjs:275` runs `npm audit --json --omit=dev`, leaving all `devDependencies` unaudited.

### REL-04 | Medium | High | Native release signing, SDK floor, and store-compliance gaps
- **Files:** `apps/mobile/app.json:3, 12-13, 41, 150-157`; `apps/mobile/plugins/with-deterministic-version.js:20, 49-98`; `.github/workflows/{android,ios}-build-smoke.yml`; `docs/PROJECT_CONSTITUTION.md:24`; `docs/release/APP_STORE_READINESS.md:15-26, 61-63`.
- **Evidence:**
  1. **Android `minSdkVersion` floor mismatch:** Constitution §2 specifies `Android 12+ (API 31)` and `iOS 17+`. `app.json:13` configures `ios.deploymentTarget: "17.0"`, but omits `android.minSdkVersion` from `expo-build-properties`, defaulting via `ExpoRootProjectPlugin.kt:48-52` to **`minSdkVersion = 24` (Android 7.0)**.
  2. **`with-deterministic-version.js` limitations:** Supports `IOS_BUILD_NUMBER` env override for repeat TestFlight/App Store uploads within one semver, but has **no `ANDROID_VERSION_CODE` override** (blocking repeat Google Play RCs without bumping `expo.version`), writes legacy manifest `android:versionCode`/`versionName` attributes ignored by AGP 8+, and omits `createRunOncePlugin`.
  3. **Signing, AAB & iOS CI gaps:** No `eas.json`, no Gradle release signing plugin, no `:app:bundleRelease` (`.aab`) lane; Android push CI only builds x86_64 APK (one `.so` satisfies ABI check; ARM64 is manual `workflow_dispatch`); iOS CI compiles Debug Simulator only with `CODE_SIGNING_ALLOWED=NO` on Xcode 26.6 / iOS 26.5 SDK (never exercises iOS 27 SDK, Release archive, or physical signing).
  4. **Store blockers:** Placeholder identity `Brain Training` / `com.braintraining.app`, JPEG-encoded `app-icon.png` (`PERF-01`), missing in-app Privacy Policy URL (`about.tsx`), missing OSS license notices, and no iOS `NSURLIsExcludedFromBackupKey` on SQLite directory.

### REL-05 | Low | High | Operational script, Node QA, and repository license hygiene
- **Files:** `scripts/qa/native-game-sweep.test.mjs:182`; `scripts/qa/verify-game-evidence.test.mjs:31`; `scripts/android/avd.sh:227`; `scripts/deploy-web-preview.mjs:50`; `LICENSE:1-5`; `docs/PARKED.md:54`.
- **Evidence:**
  1. `scripts/qa/native-game-sweep.test.mjs:182` fails because it still passes fake SHA `'22ae2f7c00000000000000000000000000000000'` after Campaign 081 hardened `artifact-integrity.mjs` to require resolvable Git commits.
  2. `scripts/qa/verify-game-evidence.test.mjs:31` fails because it hardcodes `/\[PARTIAL\] 42 games, 1\/168 core frames/` against the actual 43-game registry (`43 games, 1/172 core frames`).
  3. `scripts/android/avd.sh:227` (`cmd_reset`) hardcodes `$HOME/.android/avd/.../snapshots`, ignoring `ANDROID_AVD_HOME` (honored by `bt_avd_dir()` at lines 35–40).
  4. `scripts/deploy-web-preview.mjs:50` regex hardcodes `quantdales-projects` despite configurable `VERCEL_SCOPE` at line 20.
  5. `LICENSE` is proprietary / all rights reserved on a public GitHub repository (owner-authorized per `docs/PARKED.md:54`; public APK upload was verified removed in `31c4e722`).
