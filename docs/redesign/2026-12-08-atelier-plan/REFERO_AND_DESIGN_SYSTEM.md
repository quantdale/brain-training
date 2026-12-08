# Refero MCP Research & Atelier Light/Dark Design System

**Status:** PHASE A DESIGN SPECIFICATION (AWAITING GATE A APPROVAL)  
**Primary Visual & Interaction Reference:** Brilliant.org (iOS App #166)  
**Secondary References:** Duolingo (iOS App #5), Atoms (iOS App #99), Imprint (iOS App #188)

---

## 1. Mandatory Refero MCP Research Log

All reference screens below were retrieved and visually inspected directly via the connected Refero MCP server (`refero_search_apps`, `refero_search_screens`, `refero_search_flows`, `refero_get_screen_image`) during this session.

### 1.1 Platform Availability Findings
- **Brilliant (iOS App #166 — `https://refero.design/apps/166`):** Available and deeply inspected (Home, interactive quizzes, direct-manipulation charts, course path, recommendations, XP/streak/completion flows `4325` & `4318`).
- **Duolingo (iOS App #5 — `https://refero.design/apps/5`):** Available and inspected (tactile progress bars, chunky press buttons, streak/celebration beats).
- **Atoms (iOS App #99 — `https://refero.design/apps/99`) & Imprint (iOS App #188 — `https://refero.design/apps/188`):** Available and inspected for clean progress heatmaps and micro-lesson flows.
- **BoldVoice (iOS App #112 — `https://refero.design/apps/112`):** Inspected as a dark-mode contrast study (anti-pattern reference for avoiding neon gradients and 5-tab clutter).
- **Elevate & Peak:** Verified via `refero_search_apps` to be **absent** from Refero's iOS catalog. Functional cognitive-training benchmarks remain grounded in `docs/PROJECT_CONSTITUTION.md` and `docs/PARITY_MATRIX.md`.
- **Limitation:** Static Refero screenshots inform layout, hierarchy, surface discipline, and visual feedback states; they are **not** proof of runtime motion curves or 60/120fps behavior.

### 1.2 Inspected Screens, Observed Principles & Design Decisions

| Product | Screen / Flow ID & Link | Observed Principles | Adopt | Avoid | Mapped Atelier Decision |
| --- | --- | --- | --- | --- | --- |
| **Brilliant** (#166) | Home `6a057d53-9de3-4d17-a39c-4422875ed521` ([link](https://refero.design/screens/6a057d53-9de3-4d17-a39c-4422875ed521)) | Crisp light canvas, compact top streak pill (`1 ⚡`), 5-day circular streak strip, ONE commanding hero card with generous whitespace, 4-tab bottom bar | Single first-viewport CTA, compact streak header, generous breathing room, 4-tab bar | Carousel pagination over multiple competing daily cards | Atelier Home (`mockups/02-home-light-dark.jpg`): Today's Workout is the sole hero card; secondary options progressively disclosed via `Customize` |
| **Brilliant** (#166) | Interactive Ordering `7981e873-b773-42c1-b121-afb70cb999a9` ([link](https://refero.design/screens/7981e873-b773-42c1-b121-afb70cb999a9)) & Pie Selection `4eaa73d1-bcd1-4c78-ae0b-fa08211b5873` ([link](https://refero.design/screens/4eaa73d1-bcd1-4c78-ae0b-fa08211b5873)) | Minimal top bar (`✕` + smooth green progress bar), crisp numbered slots (`1, 2, 3`), direct-tap SVG diagrams, corner checkmarks, tinted bottom feedback drawer (`Correct! +15 XP` + `Continue`) | Direct manipulation on crisp SVG stimuli, minimal single-row HUD, tinted bottom tutorial/feedback drawer | Multi-paragraph static instructions; dark stage box inside light mode | Unified `GameHost` canvas matching active theme; interactive play-to-learn `TutorialFrame` (`mockups/07-tutorial-and-standalone-results.jpg`) |
| **Brilliant** (#166) | Flows `4325` ([link](https://refero.design/flows/4325)) & `4318` ([link](https://refero.design/flows/4318)): XP `c07e8733-cc59-4df3-9e2e-f5066961d3ff`, Streak `229ec70d-489c-421e-8da6-9e0f0bbb5f18`, Final `c142e9be-ec4c-40ee-a968-e3dee88458fc` | Single-focus celebration screen, geometric emblem (no cartoon mascot), bold tabular XP figure, high-contrast solid black pill CTA (`Continue`) | Celebratory restraint, tabular numerals, high-contrast graphite/ivory primary CTA pill | Multi-screen sequential nag modals after every single short exercise | Unified **Workout Complete Summary** (`mockups/03-workout-continuous-flow.jpg`) + compact standalone Results (`mockups/07-tutorial-and-standalone-results.jpg`) |
| **Brilliant** (#166) | Recommendations `80fe8455-72ca-4b42-bd6b-abd6b0c9fce7` ([link](https://refero.design/screens/80fe8455-72ca-4b42-bd6b-abd6b0c9fce7)) | Tactile subtle double-edge cards, uppercase colored domain kicker, bold title, clean flat geometric icon | Domain kicker + crisp flat-2D icon pairing, tactile card edges | Speech-bubble mascot header | Atelier Games Library (`mockups/04-games-library-light-dark.jpg`) with direct `Play` CTA |
| **Duolingo** (#5) | `b1379afa-1037-4f4e-914d-912e4862f171` ([link](https://refero.design/screens/b1379afa-1037-4f4e-914d-912e4862f171)), `0c8de459-0f70-47de-a657-10ab1463f842` ([link](https://refero.design/screens/0c8de459-0f70-47de-a657-10ab1463f842)) | Chunky tactile button lip & physical press feel, unmistakable progress bar fill, upbeat momentum | Tactile press spring/lip on primary controls & game tiles | Coercive hearts/lives, mascot guilt-tripping, chatty speech bubbles | Preserve tactile press feedback + spring settle; zero hearts/lives, zero mascot |
| **Atoms** (#99) | Progress `cff68d8e-7b17-4a62-8537-20f4ac3022e6` ([link](https://refero.design/screens/cff68d8e-7b17-4a62-8537-20f4ac3022e6)) | Warm neutral canvas, crisp rounded-square multi-month activity heatmap, bold tabular hero figures, clean 2-column summary split | Calm activity heatmap + scannable summary cards without statistical jargon | Dense 17-card report walls with `±1σ` / `explainMetric` footnotes | Atelier Progress (`mockups/08-progress-and-profile-light-dark.jpg`) |
| **BoldVoice** (#112) | Dark Streak Modal `bf6a4dea-834c-4992-af37-2414e8a1fb5c` ([link](https://refero.design/screens/bf6a4dea-834c-4992-af37-2414e8a1fb5c)) | High-contrast dark sheet layering | Clean dark surface elevation hierarchy | Saturated pink-orange CTA gradients, 5-tab bar, dark-only styling | Obsidian dark palette (`#0E1117` / `#161B22`) with calm ivory CTAs |

---

## 2. Atelier Visual System (Equally Crafted Light & Dark Themes)

### 2.1 Neutral Surface & Ink Hierarchy
Eliminates the current Play Lab defect where `theme.stage = '#172132'` forced a dark charcoal box inside light-mode gameplay screens. Both themes render gameplay directly on native theme surfaces with calibrated contrast.

| Token | Light Mode (Warm Alabaster) | Dark Mode (Deep Obsidian) | Role |
| --- | --- | --- | --- |
| `background` | `#FAFBF9` | `#0E1117` | Page canvas |
| `surface` | `#FFFFFF` | `#161B22` | Primary cards, game boards |
| `surfaceRaised` | `#FFFFFF` | `#1F2630` | Elevated sheets, active tiles, modals |
| `surfaceSunken` | `#F1F3F5` | `#0A0D12` | Recessed wells, search fields, meter tracks |
| `border` | `#E4E7EC` | `#2A323F` | Structural hairline borders |
| `borderStrong` | `#667085` | `#8B949E` | Interactive outlines (≥3:1 vs surface) |
| `text` | `#111827` | `#F3F5F8` | Primary copy & headings |
| `textSecondary` | `#4B5563` | `#A1ACBC` | Supporting labels |
| `textMuted` | `#5F6B7A` | `#8C98A9` | Captions & metadata (audited ≥4.5:1 on `surface`, `background`, `surfaceRaised`) |
| `ctaPrimary` / `ctaPrimaryOn` | `#14181F` / `#FFFFFF` | `#F4F6FA` / `#0E1117` | Hero primary pill CTA (Brilliant-inspired sophistication) |

### 2.2 Semantic Families (5-Slot Contrast-Verified Contract)
Every family keeps `base` (≥3:1 fills), `text` (≥4.5:1 on `surface`/`background`/`surfaceRaised`), `soft` (tinted fill), `softText` (≥4.5:1 on `soft`), `on` (≥4.5:1 on `base`). All 17+ existing base-token text violations (`themeColor="warning"|"danger"|"success"|"xp"|"accent"`) MUST migrate to `*Text` tokens and be enforced by `theme/__tests__/contrast.test.ts`.

- **`accent` (Interactive Focus/Selection):** Indigo `#2563EB` (L) / `#60A5FA` (D)
- **`success` (Progress/Correct):** Emerald `#0F8A5F` (L) / `#34D399` (D)
- **`warning` (Caution/Missed Ring):** Amber `#A16207` (L) / `#FBBF24` (D)
- **`danger` (Error/Destructive):** Crimson `#C81E1E` (L) / `#F87171` (D)
- **`streak` (Habit Momentum):** Flame Orange `#C2410C` (L) / `#FB923C` (D)
- **`xp` (Experience):** Violet `#6D28D9` (L) / `#A78BFA` (D)
- **`currency` (Fixed Hue Parity!):** Warm Amber-Gold `#9A6700` / soft `#FEF3C7` (L) and `#FBBF24` / soft `#332507` (D) — fixes the baseline gold→teal hue flip!

### 2.3 Eight Non-Colliding Domain Identities
Fixes the baseline Logic vs Spatial mint-green collision (`#0C6E66` / `#0D743B` both rendered mint-green clay art).

| Domain | Light `base` / `text` / `soft` | Dark `base` / `text` / `soft` | Original Flat-2D Geometric Emblem |
| --- | --- | --- | --- |
| **Memory** | `#C82D6B` / `#A82257` / `#FCE7F3` | `#F472B6` / `#F9A8D4` / `#3B1828` | Interlocking stacked memory cards with dot motif |
| **Attention** | `#D9531E` / `#B54114` / `#FFEDD5` | `#FB923C` / `#FDBA74` / `#3A1F12` | Optical lens isolating one target tile on a dot grid |
| **Speed** | `#B47B00` / `#8A5E00` / `#FEF3C7` | `#FACC15` / `#FDE047` / `#352B0B` | Kinetic split-dial chronometer arc |
| **Math** | `#2563EB` / `#1D4ED8` / `#DBEAFE` | `#60A5FA` / `#93C5FD` / `#152542` | Balanced geometric fulcrum with triangle & square |
| **Language** | `#0284C7` / `#0369A1` / `#E0F2FE` | `#38BDF8` / `#7DD3FC` / `#102B3D` | Open editorial folio with overlapping speech prism |
| **Logic & Problem Solving** | `#0D9488` / `#0F766E` / `#CCFBF1` | `#2DD4BF` / `#5EEAD4` / `#0F2F2C` | Connected deductive node-and-key circuit path |
| **Flexibility** | `#7C3AED` / `#6D28D9` / `#EDE9FE` | `#A78BFA` / `#C4B5FD` / `#261B42` | Morphing dual-arrow cycle between circle & triangle |
| **Spatial** | `#15803D` / `#166534` / `#DCFCE7` | `#4ADE80` / `#86EFAC` / `#122D1D` | Isometric folded geometric paper / origami polyomino |

### 2.4 Typography, Radii & Spacing
- **Font:** Bundled `Manrope` (`400`, `600`, `700` only — eliminate phantom `'500'` weight references in `themed-text.tsx`, `RecoveryScreen`, and `game-detail/[id].tsx`). Remove legacy `ThemedText` aliases (`default`, `small`, `smallBold`, `subtitle`) after migration.
- **Radii (Fixed Drift):** `extraSmall: 4`, `small: 8`, `medium: 12` *(fixed from duplicate `8`)*, `large: 16`, `extraLarge: 22`, `pill: 999`.
- **Copy Discipline:** Zero taglines, zero helper subtitles under self-explanatory headings, zero `explainMetric` textbook walls, zero `allowFontScaling={false}` on readable UI copy.

---

## 3. Motion, Gesture, Haptics & Audio Grammar (ADR-0008)

- **Stack:** Adopt already-installed `react-native-reanimated@4.5.1`, `react-native-gesture-handler@~2.32.0`, and `react-native-svg@15.15.4` (zero new native dependencies; see [PROPOSED_ADRS.md](./PROPOSED_ADRS.md)). Keep `Animated` / `usePressFeedback` where simple.
- **Motion Ranges:**
  - Tactile press: `scale 0.97` (cards) / `0.95` (game tiles), spring `{ damping: 20, stiffness: 380, mass: 0.6 }` (~80–110ms)
  - State & micro-feedback: `140–200ms` cubic ease-out (answer snap, slot fill, checkmark pop)
  - Workout leg-to-leg transition: `260–320ms` horizontal slide + progress segment spring fill
  - Celebrations: bounded `≤700ms`, always `pointerEvents="none"`, never blocks input
- **Strict Gameplay Clock Decoupling:** All gameplay timing uses monotonic `Date.now()` / committed-onset `useLayoutEffect` stamps — NEVER frame counts or animation callbacks. Games remain 100% fair at 60Hz, 120Hz, low FPS, or with animations disabled.
- **Reduced Motion:** Persist app-level `reduceAnimations` toggle in Profile → Sensory (defaulting to OS `AccessibilityInfo.isReduceMotionEnabled()`). When active, all springs/slides collapse to instant or `≤100ms` crossfade, confetti is suppressed, and MOT/fold games retain full playability.
- **Haptics & Audio:**
  - `selection` on tile/word/slot tap; `impactLight` on snap/lock; `notificationSuccess` on round/leg clear; `notificationWarning` on miss.
  - Replace basic oscillator beeps in `assets/sfx/` with crisp, low-latency synthesized marimba/wood-block tactile chimes (ascending pentatonic scale for streaks/sequences), keeping total SFX budget `<150 KB` and 100% muted-play equivalence via visual + shape + text cues.
