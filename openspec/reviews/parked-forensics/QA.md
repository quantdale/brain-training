# Assurance & Release Summary (Companion Index to Testing & Platform Audits)

[Audit Index](README.md) · [Testing & QA Audit](TESTING_QA_AUDIT.md) · [Platform & Release Audit](PLATFORM_RELEASE_AUDIT.md) · [Register](Register.md)

This file retains the `b2e9341d` anchor structure (`QA-01`–`QA-03`) and links to the expanded, full-execution audits in [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md) and [PLATFORM_RELEASE_AUDIT.md](PLATFORM_RELEASE_AUDIT.md).

---

### QA-01 | High | High | Eight games fail the provenance contract and block all four required workflows
Re-verified and extended with `generate-covers.mjs --check` crash and the `docs/PARKED.md:39` `9bbcb53e` misattribution correction. Full evidence: [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md#qa-01--high--high--eight-games-fail-provenance-and-cover-gates-blocking-all-four-ci-workflows).

### QA-02 | Medium | High | Governance assertions inspect the Home re-export instead of Brio behavior
Re-verified; extended with complete zero-test-coverage map for `src/brio/` and all 8 new games. Full evidence: [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md#qa-02--medium--high--governance-and-shell-assertions-inspect-obsolete-atelier-surfaces-instead-of-brio).

### QA-03 | Medium | High | The mobile TypeScript gate fails independently of provenance
Re-verified on clean `cad27da3`: `tsc --noEmit` exits `2` with **38 diagnostics** (`31` `TS2551`, `2` `TS2614`, `2` `TS2307`, `2` `TS2322`, `1` `TS2339`). Full breakdown: [TESTING_QA_AUDIT.md](TESTING_QA_AUDIT.md#qa-03--medium--high--mobile-typescript-gate-fails-independently-with-38-diagnostics).

*See also newly discovered High QA findings [QA-04](TESTING_QA_AUDIT.md#qa-04--high--high--flagship-overhauls-split-tutorial-vs-live-ui-and-broke-six-regression-suites) (flagship dead/tutorial-only components & 6 broken/hollow suites), [QA-05](TESTING_QA_AUDIT.md#qa-05--high--high--333-eslint-errors-4-unallowlisted-advisories-and-64-failing-jest-suites-hidden-behind-qa-01) (333 ESLint errors, 4 unallowlisted advisories, full 64-suite Jest taxonomy), and [REL-01](PLATFORM_RELEASE_AUDIT.md#rel-01--medium--high--expo-alignment-gate-masks-seven-locked-packages-behind-bundled-floors)–[REL-05](PLATFORM_RELEASE_AUDIT.md#rel-05--low--high--operational-script-node-qa-and-repository-license-hygiene).*
