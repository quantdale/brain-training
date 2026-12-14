# Fresh-machine onboarding

This is the canonical bootstrap entry point for a new workstation or a fresh coding-agent environment. Complete this document before implementation work. The objective is a reproducible machine that can build, test, inspect, and operate this repository without rediscovering tooling mid-campaign.

## 1. Practical setup rule

Set up only the tools needed for your current task:

1. Confirm the repository/branch and fetch `origin/main` when starting fresh.
2. Read `AGENTS.md` (canonical philosophy and safeguards) and `README.md`. For formal campaign/hardening work, also check `.agent/STATE.md` and `.agent/CURRENT_CAMPAIGN.md`.
3. Install/verify the machine prerequisites needed for your scope and restore pinned dependencies from lockfiles.
4. During isolated product discovery, iterate directly on the app without running exhaustive baseline suites first; before integrating into `main` or hardening, run the relevant §6 validation commands. If a prerequisite is missing, record it as an environment blocker rather than faking green.

Credentials, API keys, signing material, account logins, licensed models/assets, and other secrets are machine/user responsibilities. Never commit them.

## 2. Supported host and prerequisites

**Primary host:** Windows/Linux/macOS authoring; Android is the primary validated device platform. iOS build validation requires macOS/Xcode.

**Required machine tools**
- Git
- Node.js compatible with Expo 57 / TypeScript 6 and npm
- Android Studio/Android SDK + platform-tools/ADB for Android work
- JDK required by the installed Expo/Android toolchain
- Chromium/Playwright only when a campaign needs browser tooling

**Task-dependent / optional tools**
- Android emulator/AVD for device journeys
- macOS + Xcode for iOS validation


## 2a. macOS and iOS workflow

Verified on Apple Silicon with Xcode 27.2, iOS 27.2 Simulator, Node 22, npm 10
and CocoaPods 1.17. The `ios/` directory is generated and gitignored, so change
native settings through `app.json` or config plugins and regenerate.

```bash
cd apps/mobile
npm ci
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8   # CocoaPods needs UTF-8
npx expo prebuild --platform ios --clean --no-install
pod install --project-directory=ios

# Standalone Release app for the Simulator (no Metro needed)
xcodebuild -workspace ios/BrainTraining.xcworkspace -scheme BrainTraining \
  -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath /tmp/bt-ios CODE_SIGNING_ALLOWED=NO build
xcrun simctl boot "iPhone 18 Pro"       # headless; does not open Simulator.app
xcrun simctl install "iPhone 18 Pro" \
  /tmp/bt-ios/Build/Products/Release-iphonesimulator/BrainTraining.app
xcrun simctl launch "iPhone 18 Pro" com.braintraining.app
```

A successful launch command does not prove the app stayed up. Check with
`xcrun simctl spawn "iPhone 18 Pro" launchctl list | grep braintraining` and a
screenshot. `simctl openurl` raises a system confirmation for custom schemes. To
show the software keyboard in a headless Simulator, run `xcrun simctl spawn
<device> defaults write com.apple.Preferences AutomaticMinimizationEnabled -bool NO`.
Release steps are in `docs/release/APP_STORE_READINESS.md`.

The ARTEMIS paths elsewhere in this document are Windows paths and do not apply
to macOS. Android tooling on this Mac is resolved from `ANDROID_HOME`.

## 3. Agent setup

- Load repository instructions before acting. Prefer committed repository state over chat history.
- Repository-local skills: `continue-development`, `goal`, `harden`.
- Agent adapter/config directories present in this repository should be discovered and used in-place; do not duplicate them globally unless the harness cannot load repository-local configuration.
- Relevant committed agent surfaces: `.agent/`, `.agents/`, `.claude/`, `.kimi-code/`, `.opencode/`.
- MCP policy: No root `.mcp.json` is committed. Android runtime QA uses the
  external ARTEMIS checkout at `D:\Tools\artemis`; keep `scripts/android/` for
  provisioning/diagnostics only and never substitute host mouse/keyboard automation.
- Keep MCP/plugin authority narrow. Documentation/diagnostic MCPs are not permission to change architecture, bypass tests, or publish.
- Authentication for GitHub and coding-agent CLIs is configured separately on the machine. Never write tokens into tracked files.

## 4. Bootstrap

Run the repository's pinned bootstrap, not an improvised dependency upgrade:

```bash
cd apps/mobile
npm ci
cd ../..
node scripts/validate-repo-state.mjs
```

Expo dependencies are pinned under `apps/mobile/package.json` (Expo 57 / React Native 0.86.3). Device journeys are repository-owned and ADB-local.


## 5. Editor/LSP baseline

Use the workspace TypeScript server plus ESLint/Expo diagnostics. For React Native/Expo work, make sure the editor resolves the app's local TypeScript and Metro configuration rather than a global TS version.

The editor is optional; the language servers are not. Agents should have diagnostics/type information available before editing non-trivial code.

## 6. Baseline verification

```bash
node scripts/validate-repo-state.mjs
cd apps/mobile
npm run typecheck
npm run test:ci
npm run lint
npx eslint .          # whole app package: also covers jest/ and plugins/
npx expo-doctor       # 20/21 acceptable: known upstream patch drift (advisory,
                      # weekly gate); the push-path gate is
                      # scripts/validate-expo-alignment.mjs (hermetic)
cd ../..
node scripts/generate-game-registry.mjs --check
node scripts/validate-provenance.mjs --check
node scripts/validate-task-ownership.cjs
node scripts/validate-offline.mjs --check
```

A fresh machine is considered **development-ready** only when the applicable non-external gates above pass. Hardware/device/signing/account gates may remain explicitly blocked if the repository already classifies them that way.

## 7. Fresh-agent instruction

Use this operating rule when handing the repository to a new agent:

> Read `AGENTS.md` first for the **Product First, Engineering Second** philosophy and essential safeguards, and use `ONBOARDING.md` to set up the prerequisites needed for your task. Move rapidly during isolated product discovery; run the applicable validation gates before integrating into `main` or claiming hardening pass, and report any genuine environment blockers honestly.
