# Durable Visual & Audio Asset Manifest

**Status:** DELIVERED & FROZEN — LOCAL-ONLY MOCKUP & CONTACT-SHEET PRESERVATION MANIFEST  
**Date:** 2026-12-08 · **Baseline SHA:** `7ae92739ff26979e94c901d0d15d12aecb244006` · **PR #3 Merged:** `6b35abf2` · **PR #4 Closeout:** `fix/087-qualification-remediation`

### Closeout Delivery Summary (2026-12-08)
- **Shipped assets updated & `--check` gated:** 9 flat-2D domain/hero emblems (`assets/artwork/`, -88.5% / -959.5 KB), 35 unified flat-2D game covers (`assets/game-covers/`, 410,371 B, 7 retired covers removed), and 7 warm rosewood marimba SFX (`assets/sfx/`, 121.3 KB).
- **Local-only preservation inventory (untracked on workstation; intentionally NOT uploaded to public Git):**

| Local Path | Bytes | SHA-256 |
| --- | ---: | --- |
| `docs/redesign/2026-12-08-atelier-plan/mockups/01-art-direction-contact-sheet.jpg` | 527,830 | `001c4d10d3f36689811ef7b2614a31bb84b855e34b405d90f7db8d57b0c62000` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/02-home-light-dark.jpg` | 595,420 | `7f7a1d4fe3a458c1a5a79c7702779ed033b41d0477cfc7eba5535160e992ff08` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/03-workout-continuous-flow.jpg` | 507,992 | `13e2c880c36501cb9c8d49d450018ad0c7325c2404d155435c7166e4d5f58082` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/04-games-library-light-dark.jpg` | 488,111 | `99cdea1602f9bb4c19f9101831e4a262b0ddb1be7b926ba1dfa2b81ecbd26b94` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/05-gameplay-domains-1-4.jpg` | 476,153 | `a5328a0de08f0992622ee872b499b8c57dc9de6e835b0ea3b43ae6604423478f` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/06-gameplay-domains-5-8.jpg` | 522,937 | `4e348df7286f793e3a01a8ef639e9c2838372bc8c8de90a682000fdf7bc1cf6d` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/07-tutorial-and-standalone-results.jpg` | 491,626 | `93f7ad55dd072aa34edd7d4e85b0cc10ea8ca8d0357a801eb18ab60426c92daa` |
| `docs/redesign/2026-12-08-atelier-plan/mockups/08-progress-and-profile-light-dark.jpg` | 573,937 | `a5988d855eca70acecb16f7fc626fd7b42de3443066af0cae0adac3da937df0c` |
| `qa-artifacts/087-qualification/contact-sheet-light-dark.png` | 621,120 | `004d10c0a9cc9a704b214e2df37b82f52a2bee12ff5e321ec075676d5afb79f8` — **deleted by mistake in the 2026-12-15 parking cleanup** along with the disposable `087-qualification` QA run. It was a screenshot composite of the superseded Atelier UI. To regenerate, build `9bbcb53e` and capture again. |

---

## 1. Existing Shipped Asset Inventory (`apps/mobile/assets/`)

| Directory | Files | Total Bytes | Format / Dimensions | Baseline Quality & Phase B Disposition |
| --- | ---: | ---: | --- | --- |
| `assets/artwork/` | 9 | 1,084,784 B (1,059.4 KB) | `512×512` RGBA PNG (3D clay style) | **8/9 PNGs (945,323 B = 36% of total media) are statically `require()`d and NEVER rendered!** Plus Logic & Spatial collide in mint green. **Phase B (`082`):** Replace with 9 crisp flat-2D geometric Atelier emblems (~150–250 KB total) and actually render them on Home, Games, and Progress. |
| `assets/game-covers/` | 42 PNG + 1 JSON | 564,235 B PNGs (+28 KB JSON) | `512×320` RGBA PNG | **Style clash:** 41 flat glossy-bar SVGs vs 1 3D clay render (`speed-reaction-time.png`, 55.8 KB). **Phase B (`082`/`087`):** Upgrade deterministic flat-2D cover compiler (or curated flat-2D assets) for the 35 active games with zero glossy bars, dark/light harmony, and retired covers pruned from active bundle. |
| `assets/branding/` | 5 | 528,416 B (516.0 KB) | `1024×1024` / `256×256` / `64×64` PNG | Cohesive app icon & monochrome mask. **Keep** in Phase B (optional polish only if requested). |
| `assets/fonts/` | 3 TTF + OFL | 292,428 B (285.6 KB) | Manrope Regular/SemiBold/Bold | Clean, offline-safe, OFL licensed. **Keep**; remove phantom `'500'` weight calls in source. |
| `assets/sfx/` | 7 WAV | 122,030 B (119.2 KB) | 1ch 16-bit 44.1 kHz PCM | Functional but beepy oscillators. **Phase B (`082`):** Upgrade to warm synthesized marimba/wood-block tactile chimes (`≤150 KB` total). |
| **Total Baseline** | **66** | **~2,624 KB** | — | Target Phase B packaged media budget: **≤1.8 MB** (net reduction vs baseline!). |

---

## 2. Phase A Staged Planning Mockups & Contact Sheet (`docs/redesign/2026-12-08-atelier-plan/mockups/`)

All 8 files below are stored strictly in the isolated planning directory (zero runtime imports into `apps/mobile/`).

| Asset ID | Staged File Path | Purpose / Coverage | Generator & Exposed Model | Aspect / Size | Curation Status & Honest Inspection Notes |
| --- | --- | --- | --- | --- | --- |
| `AT-ART-01` | `mockups/01-art-direction-contact-sheet.jpg` | 3×3 Original Flat-2D Geometric Art Direction Sheet (all 8 non-colliding domains + Today's Workout Hero) | Antigravity `image-generator` (`generate_image`; model string exposed in 503 error: `gemini-3.1-flash-image`) | 16:9 · 527,830 B | **APPROVED FOR GATE A.** Zero text, crisp flat-2D vector aesthetic, zero Logic/Spatial color collision, unified architectural shadow grammar. |
| `AT-UI-02` | `mockups/02-home-light-dark.jpg` | Home Screen — Light & Dark Diptych | `image-generator` (`gemini-3.1-flash-image`, succeeded on single-concurrency retry after initial parallel 503) | 16:9 · 595,420 B | **APPROVED FOR GATE A.** Crisp Light (`#FAFBF9`) & Dark (`#0E1117`) parity, unmistakable `Today's Workout` CTA, 5-day streak strip, 4-game preview + `Customize`, 4-tab bar. Minor spacing note: real implementation adds `12dp` breathing room above bottom tab divider. |
| `AT-UI-03` | `mockups/03-workout-continuous-flow.jpg` | Continuous Daily Workout 3-Panel Flow (Leg 1 Ready Light, Inline Leg-Complete Transition Dark, Unified Workout Summary Light) | `image-generator` (`gemini-3.1-flash-image`) | 16:9 · 507,992 B | **APPROVED FOR GATE A.** Zero typos, crystal-clear 4-segment stepper, seamless inline transition without leaving runner, cohesive faceted summary emblem. |
| `AT-UI-04` | `mockups/04-games-library-light-dark.jpg` | Games Library — Light & Dark Diptych | `image-generator` (`gemini-3.1-flash-image`) | 16:9 · 488,111 B | **APPROVED FOR GATE A.** Clean domain filter rail, featured `Card Sort` direct `Play` CTA, unified flat-2D covers with mastery dots in both themes. |
| `AT-UI-05` | `mockups/05-gameplay-domains-1-4.jpg` | Gameplay Mechanics — Domains 1–4 (Memory Grid Recall Light, Attention MOT Dark, Speed Quick Compare Light, Math Number Line Dark) | `image-generator` (`gemini-3.1-flash-image`; v2 polish hit 503) | 16:9 · 476,153 B | **APPROVED AS CONCEPT EVIDENCE (with 3 disclosed mockup imperfections):** Panel 2 shows 2 lit orbs (copy says 3); Panel 3 wraps `18 + 7` vertically; Panel 4 loupe sits over midpoint instead of pin. Real code renders deterministic SVG/native layouts with exact alignment. |
| `AT-UI-06` | `mockups/06-gameplay-domains-5-8.jpg` | Gameplay Mechanics — Domains 5–8 (Language Sentence Builder Light, Logic Order Path DAG Dark, Flexibility Card Sort Light, Spatial Fold Match Dark) | `image-generator` (`gemini-3.1-flash-image`; v2 polish hit 503) | 16:9 · 522,937 B | **APPROVED AS CONCEPT EVIDENCE (with 3 disclosed mockup imperfections):** Panel 2 DAG has a reverse arrow; Panel 3 candidate cards all use count=1 violet; Panel 4 source grid fills all 16 cells and square choices. Real puzzles are 100% deterministic code/SVG (never AI-generated puzzle truth). |
| `AT-UI-07` | `mockups/07-tutorial-and-standalone-results.jpg` | Interactive Play-to-Learn Tutorial (Order Path Light) & Standalone Game Results (Mental Rotation Dark) | `image-generator` (`gemini-3.1-flash-image`) | 3:2 · 491,626 B | **APPROVED FOR GATE A.** Crisp interactive 3-slot tutorial with emerald feedback drawer and clean tabular Results screen. |
| `AT-UI-08` | `mockups/08-progress-and-profile-light-dark.jpg` | Progress & Profile/Settings — 4-Panel Light & Dark Sheet | `image-generator` (`gemini-3.1-flash-image`; v2 polish hit 503) | 16:9 · 573,937 B | **APPROVED AS CONCEPT EVIDENCE (with 2 disclosed mockup imperfections):** 2nd tab label rendered as `About` instead of `Games` (real code uses `TAB_DEFINITIONS`: `Home / Games / Progress / Profile`); Panel 4 `Reduce Animations` thumb sits right instead of left/OFF. |

---

## 3. Provider, Quota & Batch Accounting (Honest Disclosure)

- **Native Antigravity Generator (`image-generator` / `generate_image`):** Authorized and functional. In Phase A: **8 final images succeeded**; **4 transient HTTP 503 capacity errors** occurred during parallel burst / optional v2 polish passes (`"No capacity available for model gemini-3.1-flash-image on the server"`) and were not retried aggressively. Running 1–2 generations at a time succeeded cleanly.
- **Quota Uncertainty:** Tool responses do **not** expose exact Ultra 20X allowance or quota consumed. No fabricated quota counters are claimed.
- **Optional External Tools:** Checked via PowerShell `Get-Command` and local skill directories — `gen-image-flow`, `gen-image-gemini`, and `gen-image-gpt` are **NOT installed/configured** on this workstation. No extra paid APIs or unauthorized installs were performed.
- **Phase B Asset Strategy:** Because `assets/game-covers/` already has a deterministic `@resvg/resvg-js` SVG-to-PNG build pipeline (`scripts/artwork/generate-covers.mjs`) with zero API quota dependency, Phase B will:
  1. Generate/curate only the **9 flat-2D domain & hero emblems** (plus optional Workout Complete emblem) via native `image-generator` (with transparent/cleanly matted PNG optimization) — tiny quota footprint (≤10 calls).
  2. Upgrade the **35 active game covers** via a clean, deterministic Atelier flat-2D SVG-to-PNG generator (removing glossy bars and the 3D `speed-reaction-time.png` clash), guaranteeing crisp vector geometry, zero quota risk, reproducible `--check` CI gating, and small APK footprint.
  3. Render **100% of interactive gameplay stimuli, grids, diagrams, rulers, compasses, polyominoes, and charts** in deterministic `react-native-svg` + native views.
