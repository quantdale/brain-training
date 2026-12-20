# Validation Ledger

> **PARKED INDEFINITELY (2026-12-15) — owner directive.** Canonical entry point: [`docs/PARKED.md`](../docs/PARKED.md).
> No active development or stabilization is authorized unless the owner explicitly resumes work.

## Engineering stabilization closeout — 2026-12-21 (local green; development remains parked)

| Check | Result |
| --- | --- |
| Full Jest suite (`npm --prefix apps/mobile run test:ci`) | **PASS** — 701 suites (697 pass / 4 allowlisted skip / 0 fail); 7,866/7,871 tests pass (5 allowlisted skip / 0 fail) |
| `node scripts/validate-jest-signal.mjs --summary` | **PASS** |
| `npm --prefix apps/mobile run typecheck` | **PASS** — 0 errors |
| `npm --prefix apps/mobile run lint` & `cd apps/mobile && npx eslint jest plugins scripts` | **PASS** — 0 errors / 0 warnings |
| `node scripts/artwork/generate-covers.mjs --check` | **PASS** — 43/43 game covers verified |
| `node scripts/check-fast.mjs --all` | **PASS** — 14/14 checks (incl. provenance, repo-state, secrets, CLI contracts) |
| `node scripts/check-fast.mjs --scripts-tests` | **PASS** — 20/20 script suites (354 tests pass) |
| `openspec@1.9.0` validation | **PASS** — 221/221 |
| `node scripts/validate-dependency-audit.mjs` | **PASS** |
| Expo web export (`npx expo export --platform web`) | **PASS** — 3,781 modules bundled |
| Hosted GitHub Actions (4 required workflows) | **PENDING PUSH** (previously FAIL at parking SHA `40af8eaa`) |
| Vercel web build of `40af8eaa` | READY (`dpl_DyiKM5AauWznxADbpEpqzaJfPNfn`, Vercel SSO protected; no new deploy) |
| Codex `gpt-6.3-astra` review / source audit after `8b83c087` | **BLOCKED / NOT DONE** (OpenAI credits exhausted; product parked) |
| Native Android / iOS runtime of the game-world UI | **NOT VALIDATED** (product parked) |

## Historical validation logs

All pre-parking validation records (2026-12-08 Atelier `91f1d5e3` & `081`–`087` qualification, 2026-12-07/04 audits & WP waves, 2026-11 hardening/cleanup/iOS baseline, and 2026-10 Campaign 080 / 079 / 078 / 077 records) are preserved verbatim in [`.agent/archive/VALIDATION-history-2026-12.md`](archive/VALIDATION-history-2026-12.md). They qualify earlier builds (Atelier / Play Lab), not the current game-world `main`.
