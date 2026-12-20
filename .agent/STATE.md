# Durable Project State

> **PARKED INDEFINITELY (2026-12-15) — owner directive.** Canonical entry point: [`docs/PARKED.md`](../docs/PARKED.md).
> No active development, no successor campaign, and no automatic resumption unless the owner explicitly directs it.

## Authoritative campaign state

**Active campaign:** `080-native-product-quality`
**Last campaign:** `079-stabilization-acceptance-certification`
**Last campaign status:** VALIDATED

> **Validator note:** `Active campaign` stays bound to `080-native-product-quality` (`Status: ACTIVE` in `.agent/GOVERNANCE.json`, `.agent/CURRENT_CAMPAIGN.md`, and `.agent/EXECUTION_PROMPT.md`) **solely because `scripts/validate-repo-state.mjs` only accepts an `ACTIVE` campaign or a hardware-`VALIDATED` terminal campaign**. It is **not** authorization to execute work. Operational state is **PARKED INDEFINITELY** per [`docs/PARKED.md`](../docs/PARKED.md).

## Engineering stabilization closeout — 2026-12-21 (development remains parked)

- **Canonical implementation (unchanged from 2026-12-15 parking):** `main` is the **Brain Training game-world implementation** (43 games across 8 realms; floating dock **Quest · Blitz · Worlds · Atlas · Camp**; Worlds cartridge tile grid with live hover previews and hold-to-preview modal; UI in `apps/mobile/src/brio/`, artwork in `apps/mobile/assets/world/`). No new features, redesigns, or production deployments were added.
- **Engineering baseline stabilized green locally (2026-12-21):** All blocking regressions from `40af8eaa`/`7113fe7d` (8 studio games' `versions.ts` provenance & cover scenes, CLI contracts, TS errors, 188 ESLint errors / 7 warnings, 39 failing Jest suites, catalog count pins, Manrope `'500'` `fontWeight` usages) are fixed:
  - Jest: **701 suites** (697 pass / 4 allowlisted skip / 0 fail; 7,866/7,871 tests pass)
  - Static & repo gates: `typecheck` 0, `lint` & `eslint jest plugins scripts` 0/0, `generate-covers --check` 43/43, `check-fast --all` 14/14, `openspec@1.9.0` 221/221, 20/20 script tests (354 pass), web export 3,781 modules. Hosted CI verification pending push.
- **Still unvalidated (parked product scope):** Codex `gpt-6.3-astra` review (credits exhausted), source audit after `8b83c087`, and native Android/iOS runtime qualification of the new UI remain **NOT VALIDATED**.
- **Web preview & archives:** `https://brain-training-mu.vercel.app` (Vercel Authentication protected; redeploy with `node scripts/deploy-web-preview.mjs`). Non-`main` branches archived as `archive/*` tags on `origin`; local QA/review artifacts archived under local-only `local-archive/`.
- **Resumption:** Follow [`docs/PARKED.md`](../docs/PARKED.md) § Resumption procedure.

## Historical ledger

All superseded pre-parking entries (2026-12-08 Atelier `081`–`087` closeout & maintenance freeze, WP-00..04 production-readiness waves, 2026-11/10 hardening/cleanup/iOS readiness logs, and Campaign 080 / 079 / 078 records) are preserved verbatim in [`.agent/archive/STATE-history-2026-12.md`](archive/STATE-history-2026-12.md).
