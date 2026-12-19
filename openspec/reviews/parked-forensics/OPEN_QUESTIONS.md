# Open Questions & Unresolved Uncertainties

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Verification & Evidence](Evidence.md) · [Final Synthesis](FINAL_SYNTHESIS.md)

The questions below represent genuinely unresolved engineering, data, runtime, security, and product uncertainties at `cad27da3` that cannot be settled by static inspection or Node probes alone.

---

## 1. Native Android & iOS Runtime Uncertainties (Highest Priority)

1. **What else breaks once `SYS-06` (`StyleSheet.absoluteFillObject`) is fixed and a clean native build runs?**
   - Neither Android nor iOS has compiled or launched since `743c75ae` (because `QA-01` stopped both build workflows before prebuild). Native Hermes behavior of the 10,000+ lines in `src/brio/`, 3,363-line `game-previews.tsx`, `boxShadow` rendering in RN `0.86.3`, static `9.1 MB` JPEG decoding under `ScrollView`, and the 7 locked Expo packages behind `expo@57.0.34`'s bundled minimums (`REL-01`) remain completely unobserved on device.
2. **How do the 8 new games and Brio screens behave under OS interruption, process death, and real TalkBack/VoiceOver?**
   - No native cold/warm start, backgrounding mid-round, `am force-stop` mid-workout, font scale `2.0×`, `320dp` screen width, or assistive-technology walkthrough exists for `743c75ae`–`33bbd387`.
3. **Do `expo-sqlite@57.0.3` and `expo-router@57.0.22` exhibit native ABI/runtime bugs when paired with `expo@57.0.34`?**
   - Lockfile drift (`REL-01`) is verified statically; runtime compatibility on Android 12–16 and iOS 17–27 is unobserved.

## 2. Historical User Data & Production Database Uncertainties

4. **How many real player histories (if any) already contain `INT-01` corrupted `challengeRating` (`350..920`) rows or `INT-03` literal `1` version rows?**
   - No personal or emulator SQLite databases were opened during this audit. If personal histories exist from the web preview (`brain-training-mu.vercel.app`), deciding whether to leave historical ratings untouched or run a migration/recomputation requires inspecting real backups.
5. **Under real browser storage pressure (Safari ITP, quota limits, multi-tab usage), how frequently do `DB-01`, `DB-02`, and `DB-03` cause silent data loss on `brain-training-mu.vercel.app`?**
   - Adapter probes isolate the control-flow defects deterministically without estimating real-world browser incidence.
6. **Does native Android/iOS SQLite survive real power loss, disk-full conditions, and OS backup/restore cycles cleanly?**
   - Native WAL/transaction guards and Android backup XML rules are verified statically and in Node/Jest, not under hardware fault injection.

## 3. Product, Economy & Cognitive-Design Uncertainties

7. **Should Brain Training keep 43 games across 3 visual eras, or curate down to ~25–30 cohesive, deeply tested games (`OPP-02`)?**
   - Maintaining 43 games across 6 inline Flagships, 8 untested Studio games, and 29 flat Atelier boards multiplies QA, visual-cohesion, and accessibility debt.
8. **Is Blitz intended to feed Daily Quest streaks, domain ratings, and achievements — or remain a separate arcade with capped/separate rewards?**
   - Currently Blitz Zen Practice allows uncapped XP/coin farming (`GAME-01`) while adding zero streak days and zero rating updates, creating a sharp mental-model split.
9. **Which Mastery, Quest, Trophy, and Cosmetic model does the owner actually want?**
   - The codebase currently holds two contradictory Mastery definitions (`UX-09`), invisible SQLite Quests/Achievements alongside revocable Camp trophies (`UX-08`), and unrendered paid Cosmetics (`UX-06`). Product direction is needed before any implementation work resumes.
10. **Does weak-domain workout weighting (`W-03`) improve user satisfaction or cause disengagement when 4 weaker realms dominate daily selection?**
    - Requires longitudinal personal use or user testing; cannot be deduced from code.
11. **Does `domain-insights.ts` `windowMovement` (`OPP-01`, `last - first = 0` on 1-session windows) match what players expect when viewing 7-day progress?**

## 4. Governance, Hosting & Release Uncertainties

12. **What is the intended audience and hosting posture for `brain-training-mu.vercel.app`?**
    - If strictly personal behind Vercel SSO, `SEC-01` and `DB-01`–`DB-03` remain bounded risks (though `DB-05` still blocks personal backup export). If ever opened publicly, `decode-uri-component@0.2.2` without an edge URL budget, missing CSP, and unencrypted IndexedDB become immediate release blockers.
13. **Does the owner intend to adopt Reanimated 4 + Gesture Handler 2 first-party (per `ADR-0008` / Constitution §3) or remove them from `package.json` (per `AGENTS.md`)?**
    - Resolving `REL-02` requires an explicit architectural decision.
14. **Will the repository remain public under a proprietary `LICENSE` (`REL-05`), and what final brand name, bundle ID, Privacy Policy URL, and store signing pipeline are planned if commercialization ever resumes (`REL-04`)?**
