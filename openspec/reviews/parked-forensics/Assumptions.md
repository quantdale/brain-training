# Research & Underlying Product Assumptions Audit

[Audit Index](README.md) · [Executive Summary](EXECUTIVE_SUMMARY.md) · [Product & UX Audit](UX.md) · [Gameplay Audit](GAMEPLAY_AUDIT.md)

**Audited Baseline:** `cad27da3`. Paths below start at `apps/mobile/src/` unless rooted at repository root. This report scrutinizes the mathematical, behavioral, and scientific assumptions underpinning the Workout Engine, Rating Engine v2, 8-Domain Taxonomy, Gamification Economy, and Cognitive Claims.

---

## 1. Workout Engine & Domain-Taxonomy Findings

### W-01 | Medium | High | Neutral workout selection ignores supplied prior membership
- **Files:** `workout/use-workout.ts:226-254`; `workout/v3.ts:55-59, 130-141`; `workout/today.ts:23-26, 175-186, 240-289`.
- **Verified behavior:** From `2026-01-01` onward, only the weighted branch consumes `previousGames`. When a new/unrated player has an empty weight map, the neutral branch ignores supplied `previousGames` and regenerates the historic default chain — losing consecutive-day avoidance against actual rerolls (controlled probe on `2026-01-16` → `2026-01-17` produced 2 consecutive repeats vs the selector's intended `<= 1`).

### W-02 | Medium | High | Daily plan generation cost grows with calendar age
- **Files:** `workout/today.ts:240-289`; `workout/use-workout.ts:190-208, 444-475`; `workout/reroll.ts:69-84`; `workout/personalize.ts:233-240`.
- **Verified algorithmic growth:** Each day in the fallback chain seeds and shuffles the full 43-game catalog (`353` RNG creations on `2026-12-19` → `4,006` on `2036-12-19`). Affects new installs, returning players after a gap, AND **rated players on Shuffle/reroll** because `reroll.ts` delegates to unweighted `personalizedWorkout()`.

### W-04 | Medium | High | Shuffle downgrades Workout v4 and Attention secondary skew distorts ratings
1. **Workout Shuffle silently downgrades Engine v4 to v2 (`workout/reroll.ts:68-86`, `workout/personalize.ts:233-240`):** Initial daily selection uses v4 domain membership weighting (`selectWeightedDailyWorkout`), but tapping **"Shuffle"** routes through `nextWorkoutAfterReroll()` → legacy `personalizedWorkout()` → `dailyWorkout()` **without `categoryWeights` or `previousGames`** — dropping weak/stale domain targeting and triggering `W-02`.
2. **Extreme Secondary-Domain Skew (`registry.generated.ts`, `rating/pipeline.ts:170-179, 244, 367-385`, `db/rating.ts:160-190`):** Direct enumeration of all 43 `game.json` manifests confirms massive structural imbalance in `secondaryDomains` (`SECONDARY_DOMAIN_WEIGHT = 0.5`):

| Domain | Primary Games | Secondary Tags | Weighted Exposure (`P + 0.5·S`) |
|---|---:|---:|---:|
| **Attention** | 6 | **24** | **18.0** (70% of catalog moves Attention!) |
| **Speed** | 5 | 10 | 10.0 |
| **Logic & Problem Solving** | 6 | 6 | 9.0 |
| **Memory** | 6 | 4 | 8.0 |
| **Math** | 6 | 1 | 6.5 |
| **Language** | 5 | 1 | 5.5 |
| **Spatial** | 5 | 1 | 5.5 |
| **Flexibility** | 4 | 2 | **5.0** |

Because `db/rating.ts:189` increments `domain_ratings.sessions += 1` identically for secondary and primary domains: (a) a player who has **never played an Attention game** receives a fabricated Attention rating on Atlas, and (b) Attention's `computeConfidenceK(sessionsPlayed)` (`pipeline.ts:170-179`) decays toward `RATING_K_FLOOR = 16` up to **`3.6×` faster** than Flexibility, making Attention artificially rigid before the player even trains it directly.

### P2-04 | Medium | High | Atlas Brain Index diverges from canonical composite and penalizes breadth
- **Files:** `brio/screens/stats-screen.tsx:217-233` vs `rating/composite.ts:51-126` & `analytics/composite-explainer.ts:10-16, 64-69`.
- **Concrete counterexample:** Canonical `computeComposite()` averages all 8 domains (unseen = `1000`). Atlas's `brainIndex` averages only domains with `sessions > 0`. A player who trains Memory to `1200` sees `brainIndex = 1200` (vs canonical `1025`); winning a Math session (`1000 → 1010`) raises canonical composite `1025 → 1026` while **dropping Atlas `brainIndex` from `1200 → 1105`** — creating a perverse disincentive against exploring new realms.

### W-03 | Opportunity | High | Domain priority can dominate variety completely
- **Files:** `workout/v3.ts:61-101, 130-141`; `workout/today.ts:71-112, 191-207`.
- **Verified mechanism:** Setting 4 weak domains to weight `3.5` (rating ~950) vs `1.0` for the other 4 produced **only 1 distinct 4-domain set across all 365 days of 2026**. While real sessions alter ratings over time, persistently weaker domains can indefinitely crowd out preferred realms without interleaving enjoyable strengths.

### OPP-01 | Opportunity | High | Domain `windowMovement` drops first in-window delta
*(Adversarially reclassified from defect `P2-05` to Opportunity because `analytics/__tests__/analytics.test.ts:186` explicitly pins `last - first = 0`)*
- **Files:** `analytics/domain-insights.ts:34-39, 151-155`.
- **Semantics question:** Subtracting `windowHistory[0].ratingAfter` from `last.ratingAfter` omits the first session's `delta`. A player with 1 session in a 7d window (`1000 → 1025`, `+25`) sees `windowMovement = 0` / `'flat'`, and the `all` window never equals full lifetime change despite line 36's comment.

---

## 2. Scientific Validity, Construct Measurement & Gamification Coherence

1. **Practice Improvement vs Far Cognitive Transfer (Literature Lens):**
   - **Simons et al. (2016)** (*Psychological Science in the Public Interest*, 17(3), 103–186; [PubMed 27697851](https://pubmed.ncbi.nlm.nih.gov/27697851/)) concluded that brain-training programs produce strong improvements on trained tasks (*direct/near practice*), weaker evidence for closely related tasks, and **little credible evidence for far transfer** to everyday cognition or general intelligence.
   - **Melby-Lervåg & Hulme (2013)** (*Developmental Psychology*, 49(2), 270–291) and **Sala & Gobet (2019)** (*Current Directions in Psychological Science*, 28(2), 197–204) similarly found via meta-analyses that working-memory and cognitive-game gains fail to generalize reliably once active control groups and expectation effects are controlled.
   - **Assessment of Brain Training:** `docs/PROJECT_CONSTITUTION.md:42-44` and `app/about.tsx:48-51` (*"These games are for fun and practice. They don't diagnose, treat or prevent any condition."*) show appropriate restraint. However, labeling the composite **`"BRAIN INDEX"`** (`stats-screen.tsx:511`) paired with an 8-axis diagnostic-looking `"Star Constellation"` radar risks implying a validated psychometric profile, especially when cross-game scales are not equated (`INT-01`, `GAME-03`, `GAME-05`, `GAME-07`, `W-04`). Like-for-like per-game progression within a fixed generator and difficulty is a far more defensible signal than cross-domain polygon shape.
2. **Timing & Accessibility Standards:**
   - [W3C WCAG 2.1 SC 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG21/Understanding/timing-adjustable) distinguishes essential real-time tests (like Reaction Time) from arbitrary countdowns on reading/deduction puzzles. Several language/logic games mix reading comprehension with tight timers (`language-context-fit` 5.5s, `logic-deduction-table` 5×4 grids) where screen-reader speech duration alone can exceed the clock, while `flexibility-must-sort` has no timer at all.
3. **Gamification Bloat & Disconnected Incentives (9 Overlapping Loops):**
   The product layers **XP/Level**, **Explorer Rank** (mislabeled `"Next Rank"` on Atlas), **Domain Ratings / Brain Index**, **Per-Game Mastery** (contradicted by Worlds' fake session-count stars), **Daily Quest Streaks & Shield/Recovery** (where 150-coin Shield dominates 200-coin Recovery), **Invisible Daily/Weekly Quests**, **Invisible SQLite Achievements**, **Revocable Camp Relic Trophies**, and **Coins + Invisible Cosmetics** — plus **Blitz**, which pays risk-free Zen XP/coins without adding a `game_sessions` row or streak day. Simplifying and aligning fewer, mutually consistent loops would deliver far more user clarity than maintaining 9 partially wired mechanisms.
