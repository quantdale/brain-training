# Brio product journeys and accessibility

Review of cad27da3, parked. Paths below start at `apps/mobile/src/`. Headings give severity then confidence. VERIFIED denotes source behavior. User impact is PARTIALLY VERIFIED unless stated otherwise.

## Reachability and first use

`app/(tabs)/_layout.tsx:9–12` delegates to `components/app-tabs.tsx:19–22` and `components/app-tabs.web.tsx:23–26`. The line-one exports of `app/(tabs)/index.tsx`, `flow.tsx`, `games.tsx`, `progress.tsx` and `profile.tsx` in that directory resolve respectively to Today, Blitz, Worlds, Atlas and Camp screen implementations under `brio/screens/`. Findings concern these live routes.

Today links the dated workout and streak history (`brio/screens/today-screen.tsx:243–246,410–413`). Paid shuffles require a second activation within four seconds and thrown failures show a toast (270–295). Whether that interval works for switch users is NOT VERIFIED. Camp exposes rewards, backups and About (`brio/screens/you-screen.tsx:668–675,959–995`). The thematic names Atlas and Camp may make history and settings harder to locate on first use. That is a research question, with the direct streak link as counterevidence.

Worlds preview separates Play from Stats and Difficulty (`brio/game-preview-modal.tsx:818–825`, `brio/screens/games-screen.tsx:162,215–229,916`). Today shortcuts also specify normal difficulty and skipIntro (today-screen.tsx:1297,1373). **Rejected inference** that all beginners lose tutorials. `app/game/[id].tsx:159–168,224–257` waits for tutorial state and `components/game-host/game-host.tsx:308–349` guards auto-start while tutorials are open. The microtask cancellation depends on screen timing. First-run behavior across individual modules remains NOT VERIFIED.

## Findings

## Atlas unavailable history · additional evidence for [SYS-01](Systems.md)

VERIFIED source defect. Open Atlas before its first successful journal read and let one required read, even the balance lookup, reject. `brio/data.ts:55–65,74–103,149–159` combines ten reads and supplies empty recent history and zero sessions. `hooks/use-db-data.ts:103–109,137–169,196–198` reports errors separately and can retain data only after success. `brio/screens/stats-screen.tsx:177,387,628,1324–1351` takes only data, displays zero sessions and offers Start Training under “No expeditions yet”. A failed read cannot establish absence. Returning players may believe history was erased. No deletion observed. Refocusing can recover, and failure after success can leave stale figures instead. Camp similarly consumes only data (`brio/screens/you-screen.tsx:162`).

A narrower variant survives even a successful overall load. A failed quest query (`rewards/inbox.ts:94–98,135`) can collapse the inbox to zero (`brio/data.ts:109,144`), hiding the Today reward prompt (`brio/screens/today-screen.tsx:1182–1192`). Direct rewards access remains at line 445. No evidence that entitlements expire or disappear from storage as a consequence.

### UX-02 | Medium | High | Brio treats inherited reduced motion as off

VERIFIED source defect. Enable OS reduced motion with no saved app override. `app/_layout.tsx:248–254,287–288,342–344` preserves absence and `components/sensory/reduced-motion-setting.ts:31–41` resolves it to OS preference. Camp instead coerces undefined to false for the switch and its animation (`brio/screens/you-screen.tsx:110–118,133–136,166,949–953`). Today schedules a repeating ring for today's marker (`brio/screens/today-screen.tsx:125–155,486–491`). Preview similarly loops its indicator (`brio/game-preview-modal.tsx:126,235–257`) and Blitz permits pulses and shake (`brio/screens/blitz-screen.tsx:672,843–858,884–893`). Explicit true is respected in these branches. The discrepancy concerns inheritance, even if a platform independently suppresses some visible motion. Actual motion exposure NOT VERIFIED.

### UX-03 | Medium | High | Blitz starts with a visual memory task lacking equivalent tile semantics

VERIFIED markup gap. Start any mode (`brio/screens/blitz-screen.tsx:2237,1409–1427`). Channel zero is Tile Flash (206–212). During watch, tiles are disabled and a lit tile contains a styled View. During recall each Pressable has an indexed test ID but no accessible position, remembered cue or selected-state description (2538–2564). A listener needs distinguishable positions and access to the sequence during watch without disclosure during recall. A check or cross after input cannot supply that information. Odd Shape similarly passes graphic attributes to ShapeGlyph (2823–2843). This affects entry to Blitz even though pause and exit have labels (2274–2275,2411–2412). No claim of universal lockout. TalkBack, VoiceOver, keyboard navigation and timing accommodations NOT VERIFIED.

### UX-04 | Low | High | A single Blitz answer dispatches two tactile requests

VERIFIED dispatch. With native haptics enabled, an ordinary correct answer invokes both feedback and triggerHaptic (`brio/screens/blitz-screen.tsx:1323–1330,864–881`). The first maps to light and the second requests medium. `app/_layout.tsx:346–348` mounts `components/sensory/audio-haptics-provider.tsx:45–58`. The live delegate (`sdk/audio-haptics.ts:57,208–211`) reaches `sdk/audio-haptics-real.ts:144–170`, which already invokes Expo haptics. The result lacks a single predictable intensity. Devices may coalesce calls. Perceived vibration and design intent NOT VERIFIED. This does not demonstrate bypass of disabled settings. Persistence failures for sensory settings explicitly warn of restart resets (`app/_layout.tsx:150–177`).

### UX-05 | Opportunity | High | Atlas realm exploration repeatedly selects from two games

VERIFIED selection rule, engagement effect NOT VERIFIED. Pick a populated domain and activate Explore Realm (`brio/screens/stats-screen.tsx:950–955,1083–1092`). The map preserves registry order (284–296, `registry/registry.ts:249–251`). Lines 405–413 choose the first ID unequal to the latest game (`brio/data.ts:131`). For stable order A, B, C the output is B after A and A otherwise. C cannot surface through this action. This limits discovery in categories with three or more entries even for a veteran. A predictable shortcut may be welcome and Worlds remains available. Whether people expect a chooser, variety or immediate practice needs observation.

## Coverage limits

Deep static traces cover tab entry, journal fallback, preference inheritance, first Blitz interaction, tactile dispatch and Atlas selection. Partial review covers workout entry, reward discovery, tutorial handoff, appearance persistence (Camp lines 250–261) and data-management navigation. No independent walkthrough of restore dialogs, results, extended return behavior or game-specific instruction quality. Device rendering, sound, screen sizes, themes, focus order, assistive technology, physical feedback and retention are NOT VERIFIED. No app execution or implementation changes by this reviewer. Related reports cover [storage](DB.md) and [test credibility](QA.md).

## Sound, recovery and entry-state checks

The root mounts AudioHapticsProvider inside settings (`app/_layout.tsx:339–349`). `components/sensory/audio-haptics-provider.tsx:28–34,41–74` binds seven WAV cues, reconfigures on preferences and releases on unmount. `sdk/audio-haptics-real.ts:102–145,189–219` checks disposal after asynchronous configuration and before playing after seek. This argues against an unconditional player leak. It does not establish audible ordering for rapid events. Camp exposes separate sound and tactile switches (`brio/screens/you-screen.tsx:265–275,886–918`). Physical feedback strength, audio interruption by other apps and how repeated failures feel are unmeasured.

Startup distinguishes database recovery from other foundational failures (`bootstrap/run-bootstrap.ts:138–172`, `app/_layout.tsx:304–334`). A font rejection allows fallback while a pending font load still gates splash dismissal. This differs materially from post-startup journal errors in SYS-01. A normal launch screen cannot attest to successful later tab reads. The historical startup matrix in repository `openspec/specs/release-candidate-runtime-matrix/spec.md:25–36` requires cold, warm, offline and force-stop evidence on the exact artifact. None was available for this review.
