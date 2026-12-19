# Security & Privacy Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Persistence & DB](DB.md) · [Platform & Release](PLATFORM_RELEASE_AUDIT.md)

**Audited Baseline:** `cad27da3` (code-identical to `b2e9341d`). Paths below start at `apps/mobile/` unless rooted at repository root. Zero credentials, tokens, or secrets were accessed or exposed.

---

## 1. Verified Security Controls (Confirmed Sound)

Before detailing security and privacy findings, exhaustive static verification across the full codebase confirmed strong core defenses:
1. **Zero Production QA-Hook Leaks Across All 43 Games:** `sdk/types/qa.ts:14-23` defaults `isDevBuild()` to `false` when `__DEV__` is absent; `GameHost` (`components/game-host/game-host.tsx:628, 743, 781, 802`) mounts `qaPanel` only when `isDevBuild()` is `true`; every `hooks.ts` (all 35 older games) and all 8 new game `screen.tsx` files call `assertDevOnly()` at the start of every `forceWin`/`forceLose`/`forceTimeout`/`forceState` callback. `app/cortex-lab.tsx:1` is a benign re-export of `blitz-screen`, not a debug backdoor. `?skipIntro=1` cannot bypass first-play tutorials (`game-host.tsx:332-343`).
2. **Zero SQL Injection & Zero Runtime Network Egress:** All SQLite queries across `src/db/*.ts` (including `workouts.getByDate`) are strictly parameterized. `node scripts/validate-offline.mjs --check` scanned all `940` production `.ts`/`.tsx` files (including `src/brio/`) and exited `0` (`CLEAN`). Independent grep confirmed zero runtime `http://`/`https://` URLs, zero `Linking.openURL`, zero `Clipboard`, zero `eval`/`new Function`/`dangerouslySetInnerHTML`, and zero `File.downloadFileAsync`/`file.upload()` calls.
3. **Native Backup Security Controls:**
   - *Path traversal:* `isStructurallyValidBackupName()` (`src/data-portability/replacement.ts:23-26`) rejects empty, `.`, `..`, `/`, `\`, `\0`; `expo-file-system`'s `PathUtilities.join` percent-encodes `%`, `\`, `?`, `#`, whitespace, and control chars. Cache cleanup (`file-transport.ts:339-360`) is strictly confined to `Paths.cache`.
   - *Prototype pollution:* `canonicalize()` (`canonical-json.ts:32-37`) uses `Object.defineProperty` to defeat `__proto__` setters; `mergeProfileSettings()`/`mergeStreakSettings()` (`apply.ts:202, 264, 274, 292`) use object spread (`CreateDataPropertyOrThrow`). *(Minor hygiene note: `deserialize.ts:479` preserves literal `__proto__`/`constructor` keys in `profile.settings` JSON without stripping them.)*
   - *JSON DoS:* `MAX_BACKUP_TEXT_LENGTH = 64 MiB` (`deserialize.ts:52`); recursive `canonicalString()` `RangeError` stack overflow is caught and mapped to `MalformedBackupError` (`deserialize.ts:643-652`); `IssueRecorder` bounds validation-issue memory (`deserialize.ts:137`).
4. **Web Sourcemaps Safe & Android Backup Exclusions Wired:** `@expo/cli`'s `resolveOptions.js:72-73, 85` defaults `sourceMaps` to `false`, so `vercel.json` does not publish `.map` files. `app.json:60` wires `plugins/with-android-backup-rules.js:7-15, 51-56, 70-71` excluding `database` and `file/SQLite` from Android Auto Backup. `app.json:14-38` declares `usesNonExemptEncryption: false`, `NSPrivacyTracking: false`, `NSPrivacyCollectedDataTypes: []`, and 4 iOS Required Reason APIs (`CA92.1`, `C617.1`/`3B52.1`, `35F9.1`, `E174.1`).
5. **Tracked Text Secret Scan Clean:** `node scripts/validate-secrets.mjs --check` scanned `4,078` tracked text files and returned `CLEAN` (subject to detector limits in `SEC-03`).

---

## 2. Live Production Dependency Vulnerability Gate (`QA-05` Security Dimension)

Executing `node scripts/validate-dependency-audit.mjs` directly against clean `cad27da3` (which `b2e9341d` did not execute) **FAILED (EXIT=1)** with **4 unallowlisted moderate+ production advisories** (in addition to the 3 allowlisted entries: `glob/GHSA-c6wh-w8c3-cv3g` and `decode-uri-component/GHSA-vcc3-ghjq-m6fr` & `GHSA-qr28-fpjm-wq7f`):

| Package | Advisory | Severity | Path | Summary |
|---|---|---|---|---|
| `css-what` | `GHSA-4x64-245j-54h4` | Moderate | via `css-select` | Re-emits raw CSS structural delimiters in selectors (scope escape / CSS injection) |
| `css-what` | `GHSA-2xp8-p559-r942` | Moderate | via `css-select` | Deeply nested selectors overflow parser call stack |
| `css-what` | `GHSA-9j36-46c5-8qff` | Moderate | via `css-select` | Serializing deeply nested selector ASTs exhausts call stack |
| `semver` | `GHSA-rfgr-cjwv-66j6` | Moderate | `semver` | Regular Expression Denial of Service (ReDoS) in range parsing |

See [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md#qa-05--high--high--333-eslint-errors-4-unallowlisted-advisories-and-64-failing-jest-suites-hidden-behind-qa-01) and [PLATFORM_RELEASE_AUDIT.md](PLATFORM_RELEASE_AUDIT.md#rel-03--medium--high--clean-checkout-divergence-and-dependency-governance-blind-spots) for governance/waiver drift (`devDependencies` remain unaudited).

---

## 3. Security & Privacy Findings

### SEC-01 | Medium | High | Vercel web deployment lacks edge URL budget, CSP, framing headers, and SSO verification
*(Adversarially refined from High → Medium: bounded by personal-preview static offline SPA designation in `docs/PARKED.md:24` with no backend auth/cookies/secrets; would escalate to High if opened for public web hosting)*

- **Files:** `apps/mobile/vercel.json:5-32`; `scripts/deploy-web-preview.mjs:20-60`; `apps/mobile/src/app/+native-intent.tsx:6-13`; `.agent/KNOWN_ISSUES.md:80-86`; `apps/mobile/package-lock.json`.
- **Evidence:**
  1. `package-lock.json` ships `expo-router@57.0.22` → `query-string@7.1.3` → `decode-uri-component@0.2.2` (`GHSA-vcc3-ghjq-m6fr`, `GHSA-qr28-fpjm-wq7f`, accepted until `2027-03-31`). Both `+native-intent.tsx:6-13` and `.agent/KNOWN_ISSUES.md:83` explicitly warn that Expo does not invoke `+native-intent` on web and forbid public web hosting without an edge URL/query budget.
  2. `apps/mobile/vercel.json:5-32` rewrites all non-asset routes to `/index.html` with **no edge URL/query length guard**, **no `Content-Security-Policy`**, **no `X-Frame-Options` / `frame-ancestors`**, and **no `Permissions-Policy`**.
  3. `scripts/deploy-web-preview.mjs:46-60` deploys and aliases `brain-training-mu.vercel.app` without verifying that Vercel Deployment Protection (SSO) is active on the project/alias (and passes env-var args with `shell: process.platform === 'win32'`).
  4. All web user data lives unencrypted in IndexedDB (`brain-training-sqlite-v1`) and `localStorage`; without CSP, any injected script on the origin can exfiltrate the entire database blob.

### SEC-03 | Medium | High | Secret scanner misses modern API keys and binary signing artifacts
- **Files:** `scripts/validate-secrets.mjs:21, 55-61`.
- **Evidence:**
  1. Line 21 matches `/\bsk-[A-Za-z0-9]{20,}\b/`, which requires 20+ contiguous alphanumerics directly after `sk-`. Modern hyphenated OpenAI (`sk-proj-*`, `sk-svcacct-*`, `sk-admin-*`) and Anthropic (`sk-ant-api03-*`) keys do **not** match and pass `Repository Integrity` silently. No rules exist for Expo tokens, Vercel tokens, or JWTs (`eyJ...`).
  2. Lines 55–61 skip all binary files (`if (bytes.includes(0)) continue`) with no tracked-filename denylist for `.keystore`, `.jks`, `.p12`, `.mobileprovision`, `.env`, `.sqlite`, or `.db`.

### SEC-04 | Medium | High | CI runs unpinned `npx expo-doctor` from repo root without `npm ci`
- **Files:** `.github/workflows/repository-integrity.yml:23-229` (specifically lines `184-213`).
- **Evidence:** The `durable-state` job never runs `npm ci` and uses repository root as working directory. On weekly schedule, line `188` executes unpinned `npx expo-doctor` — downloading an unpinned remote npm package without lockfile integrity verification and executing it in a directory lacking `package.json`/`app.json`. Lines `190-213` then mislabel the resulting failure as `"UPSTREAM DRIFT"`.

### SP-01 | Low | High | Android copies a selected document before applying the backup size limit
- **Files:** `src/app/data-management.tsx:410-418`; `src/data-portability/file-transport.ts:195-204, 367-374, 389-414`; `node_modules/expo-document-picker/android/src/main/java/expo/modules/documentpicker/DocumentPickerModule.kt:82-95, 123-133`.
- **Evidence:** Passes `type: "*/*"` and `copyToCacheDirectory: true`, causing Android's native picker to stream arbitrarily large user-selected files into cache before JS enforces the 64 MiB ceiling (`deserialize.ts:52`). A failed copy may never return a URI for cleanup. User selection is required; no remote exposure.

### SP-02 | Low | High | Successful wipe leaves the import draft readable in the same screen
- **Files:** `src/app/data-management.tsx:168-172, 187-216, 594-619, 1095-1124`.
- **Evidence:** Completing a confirmed wipe clears `exportText`, preview state, and wipe confirmation, but leaves pasted `importText` resident in the Advanced JSON input while the screen remains mounted.

### SP-03 | Low | High | Web privacy screens describe Android backup behavior
- **Files:** `src/components/shell/privacy.ts:9-12`; `src/app/about.tsx:32`; `src/app/data-management.tsx:1306-1308`.
- **Evidence:** Assigns Android Auto Backup copy to every non-iOS platform, misinforming Web preview users whose data actually resides in browser IndexedDB (`expo.web.ts`).

### SEC-05 | Low | High | CI interpolation, offline-detector blind spots, and Android permission hygiene
- **Files:** `.github/workflows/ios-build-smoke.yml:107-111`; `scripts/validate-workflows.mjs:39-59`; `scripts/validate-offline.mjs:69-106, 171`; `scripts/android/expected-apk-permissions.txt:12-18`.
- **Evidence:**
  1. `ios-build-smoke.yml:107-111` omits `set -eu` and interpolates `${{ steps.discover.outputs.workspace }}` and `${{ steps.discover.outputs.scheme }}` directly in bash `run:` (bounded by `permissions: contents: read` and no write secrets).
  2. `validate-offline.mjs` does not scan for `expo-file-system` network APIs (`File.downloadFileAsync`, `file.upload`, `DownloadTask`, `UploadTask`), `Linking.openURL`, `expo-web-browser`, remote `<Image source={{ uri }}>`, or `.js`/`.mjs` files if added later.
  3. `expected-apk-permissions.txt` pins `INTERNET`, `ACCESS_NETWORK_STATE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, and `WAKE_LOCK` in the Android release APK despite `about.tsx:32` claiming zero internet access (`SYSTEM_ALERT_WINDOW` and `RECORD_AUDIO` are properly blocked).
  4. *Privacy / Store Disclosures (tracked in [REL-04](PLATFORM_RELEASE_AUDIT.md#rel-04--medium--high--native-release-signing-sdk-floor-and-store-compliance-gaps)):* `about.tsx` lacks a hosted Privacy Policy URL (Apple Guideline 5.1.1(i)) and OSS license notices; iOS does not set `NSURLIsExcludedFromBackupKey` on the SQLite directory (disclosed in `privacy.ts:11`).

### Cross-Referenced Security/Boundary Findings
- **`SYS-07` (Medium):** `/workout/[key]` bypasses `parseCanonicalInstanceKey` route input envelope ([ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md#sys-07--medium--high--workoutkey-bypasses-the-canonical-route-input-envelope)).
- **`DB-05` (Medium / High on Web):** Web backup export throws before displaying JSON ([DB.md](DB.md#db-05--medium--high--web-backup-export-fails-unconditionally-before-displaying-json)).
- **`SYS-09` (Medium):** Web `localStorage` theme survives wipe ([CORRECTNESS_RELIABILITY_AUDIT.md](CORRECTNESS_RELIABILITY_AUDIT.md#sys-09--medium--high--web-localstorage-resurrects-wiped-theme-after-data-wipe-or-replace)).
- **`QA-05` (High):** 4 unallowlisted moderate+ production advisories fail `validate-dependency-audit.mjs` ([TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md)).
