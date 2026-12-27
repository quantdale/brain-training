/**
 * Brain Training — Lightweight 60fps Animated Gameplay Preview Engine.
 *
 * Covers all 30 registered games via bespoke visual gameplay archetypes
 * (with per-game variants) harmonized to Daylight Atlas & Starlight Dark themes
 * and each game's Monument Valley × Two Dots realm palette.
 *
 * Performance contract:
 *  - When `active === false` (or reduced motion is enabled), ZERO intervals
 *    and ZERO `Animated.loop` timers run; renders a crisp mid-action frame (`step = 1`).
 *  - When `active === true` and motion is allowed, advances a 4-beat step timer
 *    every 850ms with smooth native-driver-aware `Animated` transitions.
 *  - Zero web DOM warnings: `style={{ pointerEvents: 'none' }}`, `boxShadow`
 *    (no `shadow*` props), and `useNativeDriver: Platform.OS !== 'web'`.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';

import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';

import { getBrioWorldByCategory, type BrioWorldMeta } from './artwork';
import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const STEP_INTERVAL_MS = 850;
const MIRROR_GOLD = '#FFD166';
const MIRROR_GOLD_DARK = '#B88314';

/**
 * Punchy 4–8 word taglines for all 94 registered Brain Training games.
 */
const SHORT_GAME_TAGLINES: Readonly<Record<string, string>> = {
  // Attention (12)
  'attention-change-flicker': 'Spot the sole tile changing across flickers',
  'attention-dual-signal': 'Check both beacons against active rules',
  'attention-flanker-arrows': 'Follow the center glider, ignore flankers',
  'attention-focus-filter': 'Focus on big outer or tiny inner glyphs',
  'attention-letter-cancel': 'Cancel target glyphs, skip decoy letters',
  'attention-number-hunt': 'Spot the lone duplicate pair on the board',
  'attention-rapid-count': 'Count briefly flashed glyphs at a glance',
  'attention-spot-diff': 'Spot every difference across twin murals',
  'attention-sustained-vigilance': 'Tap GO on signals, hold on stop',
  'attention-symbol-tracker': 'Track glowing orbs, pick where they stop',
  'attention-trail-connect': 'Connect numbers and letters in order',
  'attention-visual-search': 'Find the cue glyph or odd anomaly fast',
  // Flexibility (11)
  'flexibility-card-sort': 'Sort cards as hidden rules shift',
  'flexibility-category-shift': 'Judge shape, count, or fill as rules shift',
  'flexibility-color-stroop': 'Match ink color, resist the word',
  'flexibility-go-reverse': 'Tap stones Low→High or High→Low on flips',
  'flexibility-mirror-keys': 'Tap same or opposite side on polarity flip',
  'flexibility-must-sort': 'Sort relics left/right as rules flip',
  'flexibility-number-letter': 'Switch between letter and number rules',
  'flexibility-odd-even-rule': 'Switch between <50/>50 and Odd/Even rules',
  'flexibility-sign-swap': 'Solve math under swapped operator rules',
  'flexibility-simon-arrow': 'Follow arrow or side as rules flip',
  'flexibility-size-value': 'Pick bigger value or size as rules flip',
  // Language (10)
  'language-analogy-bridge': 'Complete each verbal analogy arch',
  'language-brevity-trim': 'Tap filler words to sharpen sentences',
  'language-compound-forge': 'Find the word linking all three clues',
  'language-context-fit': 'Pick the word that fits best',
  'language-grammar-polish': 'Pick the crispest grammatical phrase',
  'language-idiom-sense': 'Match figurative idioms to true meanings',
  'language-odd-word': 'Spot the one semantic intruder word',
  'language-prefix-sense': 'Attach the exact prefix or suffix cleanly',
  'language-root-craft': 'Decode Latin and Greek word roots',
  'language-synonym-snap': 'Snap the closest synonym or opposite',
  // Logic & Problem Solving (13)
  'logic-balance-scale': 'Deduce gem weights from balanced scales',
  'logic-circuit-switch': 'Toggle logic gates to light the bulb',
  'logic-code-cracker': 'Deduce the hidden jewel code fast',
  'logic-deduction-table': 'Cross-check clues to deduce the answer',
  'logic-matrix-pattern': 'Deduce the missing ninth Raven glyph',
  'logic-next-sequence': 'Spot the pattern, pick the next number',
  'logic-rank-order': 'Chain clues to deduce exact rank order',
  'logic-rule-grid': 'Deduce the missing Latin grid symbol',
  'logic-set-trio': 'Pick the unique third prism completing SET',
  'logic-syllogism-check': 'Judge if conclusions follow logically',
  'logic-truth-knights': 'Spot Truth-Tellers among temple Tricksters',
  'logic-venn-probe': 'Place values into exact Venn ring zones',
  'logic-word-connections': 'Group 16 words into 4 hidden sets',
  // Math (13)
  'math-clock-delta': 'Shift brass clock hands by exact intervals',
  'math-deal-hunter': 'Spot the better discount or bundle',
  'math-equation-builder': 'Combine numbers and signs to hit target',
  'math-factor-craft': 'Pick gear pairs whose product hits target',
  'math-fast-math': 'Solve rapid arithmetic against the clock',
  'math-fraction-compare': 'Weigh fractions, percents, and decimals',
  'math-make-sum': 'Pick ingots that sum to target',
  'math-median-mean': 'Compute exact Mean, Median, or Range fast',
  'math-number-line-estimation': 'Pin the target value on the line',
  'math-percent-tip': 'Calculate exact café tips, discounts, splits',
  'math-ratio-mix': 'Scale visual potion recipes to exact drops',
  'math-unit-convert': 'Convert length, mass, volume, time, speed',
  'math-value-ordering': 'Tap values from smallest to largest',
  // Memory (13)
  memory: 'Trace the glowing constellation path back',
  'memory-card-flip': 'Preview tiles, uncover matching pairs fast',
  'memory-color-chord': 'Echo the growing lantern chime melody',
  'memory-digit-span': 'Key flashed digits forward or backwards',
  'memory-grid-recall': 'Memorize lit tiles, then rebuild grid',
  'memory-missing-item': 'Spot which courtyard relic vanished',
  'memory-nback-pulse': 'Match glowing lanterns N steps back',
  'memory-pair-recall': 'Learn shape pairs, recall fresh partners',
  'memory-path-trace': 'Trace the safe path through hidden briars',
  'memory-prospective-cue': 'Tap SIGNAL whenever remembered emblems appear',
  'memory-spatial-order': 'Memorize numbered lanterns, tap 1→N masked',
  'memory-story-facts': 'Recall traveler facts from brief chronicles',
  'memory-word-list': 'Memorize scroll words, dodge close lures',
  // Spatial (12)
  'spatial-angle-match': 'Estimate wedge angles or match rotations',
  'spatial-block-count': 'Count every cube in isometric stacks',
  'spatial-compass-turn': 'Chain compass turns to find final bearing',
  'spatial-cube-net': 'Fold cube nets to spot opposite face',
  'spatial-fold-match': 'Fold the grid, match merged shapes',
  'spatial-grid-nav': 'Trace moves and turns to tap the end tile',
  'spatial-mental-rotation': 'Judge if rotated shapes truly match',
  'spatial-mirror-mosaic': 'Reflect lit tiles across golden mirror',
  'spatial-path-mirror': 'Reflect a directed path across a mirror',
  'spatial-shadow-cast': 'Match 3D block towers to flat shadows',
  'spatial-slice-view': 'Slice 3D solids to match 2D cross sections',
  'spatial-tangram-fit': 'Rotate polyomino tiles to seal cavities',
  // Speed (10)
  'speed-arrow-reflex': 'Steer direct or 90° clockwise fast',
  'speed-category-dash': 'Sort flashing nouns into buckets fast',
  'speed-color-match-fast': 'Match glowing swatches to color labels fast',
  'speed-high-low': 'Chain Higher or Lower card calls fast',
  'speed-mirror-tap': 'Strike glowing lanes and double combos',
  'speed-order-sweep': 'Sweep every number from low to high',
  'speed-pair-snap': 'Verify twin reef codes at top speed',
  'speed-parity-dash': 'Classify numbers Odd or Even fast',
  'speed-symbol-match': 'Judge if each reef emblem repeats',
  'speed-vowel-sprint': 'Classify vowels, consonants, and real words',
};

export function getShortGameTagline(gameId: string, fallback: string): string {
  return SHORT_GAME_TAGLINES[gameId] ?? fallback;
}

type PreviewArchetype =
  | 'grid-recall'
  | 'word-connections'
  | 'prism-sort'
  | 'brevity-trim'
  | 'deal-hunter'
  | 'flanker-drift'
  | 'mirror-mosaic'
  | 'symbol-stream'
  | 'fast-math'
  | 'color-stroop'
  | 'reaction-beacon'
  | 'code-cracker'
  | 'mental-rotation'
  | 'odd-one-out'
  | 'number-line';

const GAME_ARCHETYPE_MAP: Readonly<Record<string, PreviewArchetype>> = {
  // 1. grid-recall
  'memory-grid-recall': 'grid-recall',
  memory: 'grid-recall',
  'memory-nback-pulse': 'grid-recall',
  'memory-pair-recall': 'grid-recall',
  'memory-card-flip': 'grid-recall',
  'memory-digit-span': 'fast-math',
  'memory-word-list': 'word-connections',
  'memory-missing-item': 'odd-one-out',
  'memory-color-chord': 'grid-recall',
  'memory-path-trace': 'grid-recall',
  'memory-spatial-order': 'grid-recall',
  'memory-story-facts': 'word-connections',
  // 2. word-connections
  'logic-word-connections': 'word-connections',
  'language-odd-word': 'word-connections',
  'language-root-craft': 'word-connections',
  'language-compound-forge': 'word-connections',
  'speed-category-dash': 'word-connections',
  // 3. prism-sort
  'flexibility-must-sort': 'prism-sort',
  'flexibility-card-sort': 'prism-sort',
  'flexibility-number-letter': 'prism-sort',
  'flexibility-simon-arrow': 'flanker-drift',
  'flexibility-size-value': 'color-stroop',
  'flexibility-sign-swap': 'fast-math',
  'flexibility-mirror-keys': 'flanker-drift',
  'flexibility-category-shift': 'prism-sort',
  'flexibility-odd-even-rule': 'prism-sort',
  'flexibility-go-reverse': 'reaction-beacon',
  // 4. brevity-trim
  'language-brevity-trim': 'brevity-trim',
  'language-context-fit': 'brevity-trim',
  'language-synonym-snap': 'brevity-trim',
  'language-analogy-bridge': 'word-connections',
  'language-grammar-polish': 'brevity-trim',
  'language-idiom-sense': 'brevity-trim',
  'language-prefix-sense': 'brevity-trim',
  // 5. deal-hunter
  'math-deal-hunter': 'deal-hunter',
  'math-value-ordering': 'deal-hunter',
  'math-fraction-compare': 'deal-hunter',
  'math-percent-tip': 'deal-hunter',
  'math-unit-convert': 'deal-hunter',
  'math-ratio-mix': 'deal-hunter',
  // 6. flanker-drift
  'attention-flanker-arrows': 'flanker-drift',
  'attention-sustained-vigilance': 'flanker-drift',
  'attention-dual-signal': 'deal-hunter',
  'attention-focus-filter': 'flanker-drift',
  'speed-arrow-reflex': 'flanker-drift',
  // 7. mirror-mosaic
  'spatial-mirror-mosaic': 'mirror-mosaic',
  'spatial-fold-match': 'mirror-mosaic',
  'spatial-cube-net': 'mirror-mosaic',
  'spatial-path-mirror': 'mirror-mosaic',
  // 8. symbol-stream
  'speed-symbol-match': 'symbol-stream',
  'speed-parity-dash': 'symbol-stream',
  'speed-pair-snap': 'symbol-stream',
  'speed-high-low': 'symbol-stream',
  'speed-color-match-fast': 'symbol-stream',
  'speed-vowel-sprint': 'symbol-stream',
  'memory-prospective-cue': 'symbol-stream',
  // 9. fast-math
  'math-fast-math': 'fast-math',
  'math-equation-builder': 'fast-math',
  'math-make-sum': 'fast-math',
  'math-clock-delta': 'fast-math',
  'math-factor-craft': 'fast-math',
  'math-median-mean': 'fast-math',
  // 10. color-stroop
  'flexibility-color-stroop': 'color-stroop',
  // 11. reaction-beacon
  'speed-order-sweep': 'reaction-beacon',
  'speed-mirror-tap': 'reaction-beacon',
  'attention-trail-connect': 'reaction-beacon',
  // 12. code-cracker
  'logic-code-cracker': 'code-cracker',
  'logic-deduction-table': 'code-cracker',
  'logic-rule-grid': 'code-cracker',
  'logic-balance-scale': 'code-cracker',
  'logic-truth-knights': 'code-cracker',
  'logic-venn-probe': 'code-cracker',
  'logic-syllogism-check': 'code-cracker',
  'logic-matrix-pattern': 'code-cracker',
  'logic-circuit-switch': 'code-cracker',
  'logic-set-trio': 'code-cracker',
  'logic-rank-order': 'code-cracker',
  // 13. mental-rotation
  'spatial-mental-rotation': 'mental-rotation',
  'spatial-grid-nav': 'mental-rotation',
  'spatial-block-count': 'mental-rotation',
  'spatial-tangram-fit': 'mental-rotation',
  'spatial-shadow-cast': 'mental-rotation',
  'spatial-angle-match': 'mental-rotation',
  'spatial-compass-turn': 'mental-rotation',
  'spatial-slice-view': 'mental-rotation',
  // 14. odd-one-out
  'attention-visual-search': 'odd-one-out',
  'attention-symbol-tracker': 'odd-one-out',
  'attention-letter-cancel': 'odd-one-out',
  'attention-rapid-count': 'odd-one-out',
  'attention-spot-diff': 'odd-one-out',
  'attention-change-flicker': 'odd-one-out',
  'attention-number-hunt': 'odd-one-out',
  // 15. number-line
  'math-number-line-estimation': 'number-line',
  'logic-next-sequence': 'number-line',
};

interface SceneProps {
  gameId: string;
  step: number;
  modal: boolean;
  theme: BrioTheme;
  world: BrioWorldMeta;
  pulse: Animated.Value;
}

function getStepCaption(gameId: string, archetype: PreviewArchetype, step: number): string {
  const s = step % 4;
  switch (gameId) {
    case 'memory':
      return ['1. Watch constellation', '2. Hold path order', '3. Trace nodes back', '4. Path complete!'][s];
    case 'memory-nback-pulse':
      return ['1. Note lit lantern', '2. Same 2 steps back!', '3. New lantern glows', '4. Tap MATCH fast!'][s];
    case 'memory-pair-recall':
      return ['1. Learn shape pairs', '2. Match cued partner', '3. Watch fresh pair', '4. Partner recalled!'][s];
    case 'language-context-fit':
      return ['1. Read blank cue', '2. Pick fitting word', '3. Word locks cleanly', '4. Meaning matched!'][s];
    case 'math-value-ordering':
      return ['1. Evaluate cards', '2. Tap smallest first', '3. Climb in order', '4. Sequence sorted!'][s];
    case 'attention-sustained-vigilance':
      return ['1. Tap GO on digits', '2. HOLD on stop cue!', '3. Resume on signal', '4. Stay locked in!'][s];
    case 'spatial-fold-match':
      return ['1. Study both halves', '2. Fold across axis', '3. Merge silhouettes', '4. Fold matched!'][s];
    case 'memory-prospective-cue':
      return ['1. Hold target emblem', '2. Tap SIGNAL on match!', '3. Ignore distractors', '4. Catch the cue!'][s];
    case 'math-equation-builder':
      return ['1. Check target sum', '2. Combine tiles', '3. Lock operator', '4. Target reached!'][s];
    case 'speed-order-sweep':
      return ['1. Find number 1', '2. Sweep 1 → 2 → 3', '3. Stay fast & clean', '4. Board cleared!'][s];
    case 'logic-deduction-table':
      return ['1. Read clue matrix', '2. Rule out conflicts', '3. Lock deduced cell', '4. Clue solved!'][s];
    case 'logic-rule-grid':
      return ['1. Check row & col', '2. Deduce hidden tile', '3. Place lone symbol', '4. Latin grid valid!'][s];
    case 'spatial-grid-nav':
      return ['1. Start at marker', '2. Follow arrows', '3. Step across grid', '4. Tap final tile!'][s];
    case 'attention-visual-search':
      return ['1. Study cue glyph', '2. Scan the grid', '3. Lock exact match', '4. Target found!'][s];
    case 'attention-symbol-tracker':
      return ['1. Lock glowing orbs', '2. Follow movement', '3. Track as they stop', '4. Pick tracked orbs!'][s];
    case 'logic-next-sequence':
      return ['1. Study number gap', '2. Spot ×2 rule', '3. Predict next stone', '4. Sequence solved!'][s];
    case 'memory-digit-span':
      return ['1. Watch vault digits', '2. Check forward/reverse', '3. Key sequence back', '4. Vault unlocked!'][s];
    case 'memory-card-flip':
      return ['1. Preview lit courtyard', '2. Cards flip facedown', '3. Uncover matching pairs', '4. Courtyard cleared!'][s];
    case 'attention-dual-signal':
      return ['1. Read both rules', '2. Check shape & digit', '3. Tap BOTH or NOT', '4. Dual lock sharp!'][s];
    case 'attention-trail-connect':
      return ['1. Locate star node 1', '2. Alternate 1 → A → 2', '3. Link glowing trail', '4. Constellation done!'][s];
    case 'speed-parity-dash':
      return ['1. Read surging value', '2. Check Odd or Even', '3. Tap paddle fast', '4. Streak climbing!'][s];
    case 'speed-arrow-reflex':
      return ['1. Calm ring: direct', '2. Eddy ring: 90° CW', '3. Tap compass fast', '4. Current mastered!'][s];
    case 'math-fraction-compare':
      return ['1. Inspect both pans', '2. Compare exact ratios', '3. Pick greater or Equal', '4. Scale balanced!'][s];
    case 'math-make-sum':
      return ['1. Read furnace target', '2. Tap numbered ingots', '3. Hit target sum', '4. Ingots forged!'][s];
    case 'language-synonym-snap':
      return ['1. Check synonym/opposite', '2. Read scroll headword', '3. Pick exact match', '4. Precision locked!'][s];
    case 'language-analogy-bridge':
      return ['1. Spot A → B link', '2. Apply link to C', '3. Pick matching word', '4. Arch complete!'][s];
    case 'logic-balance-scale':
      return ['1. Solve first gem', '2. Substitute next row', '3. Compute target sum', '4. Weights deduced!'][s];
    case 'logic-truth-knights':
      return ['1. Read keeper clues', '2. Test who tells truth', '3. Rule out paradoxes', '4. Oracle gate open!'][s];
    case 'flexibility-number-letter':
      return ['1. Top row: Vowel/Cons.', '2. Bottom: Odd/Even', '3. Pair hops quadrant', '4. Switch mastered!'][s];
    case 'flexibility-simon-arrow':
      return ['1. Check ARROW vs SIDE', '2. Resist spatial pull', '3. Tap Left or Right', '4. Rule flip cleared!'][s];
    case 'spatial-cube-net':
      return ['1. Spot golden ★ face', '2. Fold net into 3D', '3. Pick opposite face', '4. Cube folded!'][s];
    case 'spatial-block-count':
      return ['1. Scan visible layers', '2. Count hidden base', '3. Sum total cubes', '4. Tower counted!'][s];
    case 'memory-word-list':
      return ['1. Study scroll words', '2. Words vanish', '3. Pick seen words', '4. Lures dodged!'][s];
    case 'memory-missing-item':
      return ['1. Study all relics', '2. Curtain hides set', '3. Spot vanished relic', '4. Relic named!'][s];
    case 'memory-color-chord':
      return ['1. Watch chime pads', '2. Hold tone order', '3. Echo melody back', '4. Chord extended!'][s];
    case 'memory-path-trace':
      return ['1. Study glowing trail', '2. Briars go dark', '3. Step safe tiles', '4. Maze crossed!'][s];
    case 'attention-letter-cancel':
      return ['1. Check target letter', '2. Scan glyph grid', '3. Cancel every match', '4. Grid swept!'][s];
    case 'attention-rapid-count':
      return ['1. Watch brief flash', '2. Hold total count', '3. Pick exact number', '4. Census locked!'][s];
    case 'attention-spot-diff':
      return ['1. Scan top mural', '2. Compare bottom row', '3. Tap altered cells', '4. Diffs found!'][s];
    case 'attention-focus-filter':
      return ['1. Check BIG vs SMALL', '2. Filter decoy layer', '3. Tap active shape', '4. Focus sharp!'][s];
    case 'speed-pair-snap':
      return ['1. Scan twin codes', '2. Catch swapped char', '3. Tap SAME or DIFF', '4. Speed streak!'][s];
    case 'speed-high-low':
      return ['1. Check prior value', '2. Judge next tide', '3. Tap HIGH or LOW', '4. Chain rolling!'][s];
    case 'speed-mirror-tap':
      return ['1. Watch lit lanes', '2. Tap single pearl', '3. Dual pearl: BOTH!', '4. Combo locked!'][s];
    case 'speed-category-dash':
      return ['1. Read flashing noun', '2. Match active bucket', '3. Tap left or right', '4. Sprint clean!'][s];
    case 'math-percent-tip':
      return ['1. Read café receipt', '2. Apply tip or split', '3. Pick exact total', '4. Bill settled!'][s];
    case 'math-clock-delta':
      return ['1. Read analog hands', '2. Add or rewind delta', '3. Pick target time', '4. Dial aligned!'][s];
    case 'math-factor-craft':
      return ['1. Read target product', '2. Pick two gears', '3. Match prime rule', '4. Gears forged!'][s];
    case 'math-unit-convert':
      return ['1. Read base measure', '2. Convert unit scale', '3. Pick exact value', '4. Scale verified!'][s];
    case 'language-odd-word':
      return ['1. Read four words', '2. Spot 3-word bond', '3. Tap the intruder', '4. Outlier caught!'][s];
    case 'language-root-craft':
      return ['1. Inspect word root', '2. Recall root sense', '3. Pick exact match', '4. Root decoded!'][s];
    case 'language-grammar-polish':
      return ['1. Read sentence draft', '2. Spot usage flaw', '3. Pick clean fix', '4. Prose polished!'][s];
    case 'language-idiom-sense':
      return ['1. Read proverb cue', '2. Skip literal trap', '3. Pick true meaning', '4. Idiom solved!'][s];
    case 'logic-venn-probe':
      return ['1. Check both ring rules', '2. Place item or probe', '3. Pick exact region', '4. Set verified!'][s];
    case 'logic-syllogism-check':
      return ['1. Read both premises', '2. Test conclusion', '3. Tap VALID or NOT', '4. Proof checked!'][s];
    case 'logic-matrix-pattern':
      return ['1. Scan row rules', '2. Check column shifts', '3. Pick 9th glyph', '4. Matrix solved!'][s];
    case 'logic-circuit-switch':
      return ['1. Trace gate outputs', '2. Flip input toggles', '3. Drive bulb to ON', '4. Circuit lit!'][s];
    case 'flexibility-size-value':
      return ['1. Check VALUE vs SIZE', '2. Resist clash cue', '3. Tap winning side', '4. Clash beaten!'][s];
    case 'flexibility-sign-swap':
      return ['1. Check operator swap', '2. Apply new rule', '3. Pick exact result', '4. Rule mastered!'][s];
    case 'flexibility-mirror-keys':
      return ['1. Check SAME vs OPP', '2. Watch aurora orb', '3. Tap valid paddle', '4. Polarity clean!'][s];
    case 'flexibility-category-shift':
      return ['1. Check active facet', '2. Compare two relics', '3. Tap SAME or DIFF', '4. Facet shifted!'][s];
    case 'spatial-tangram-fit':
      return ['1. Study stone cavity', '2. Rotate tile in mind', '3. Pick exact piece', '4. Cavity sealed!'][s];
    case 'spatial-shadow-cast':
      return ['1. Check light angle', '2. Project 3D stack', '3. Pick flat shadow', '4. Shadow matched!'][s];
    case 'spatial-angle-match':
      return ['1. Gauge compass arc', '2. Compare rotation', '3. Pick exact wedge', '4. Angle locked!'][s];
    case 'spatial-path-mirror':
      return ['1. Spot mirror axis', '2. Reflect path order', '3. Pick mirrored trail', '4. Symmetry true!'][s];
    case 'memory-spatial-order':
      return ['1. Study numbered grid', '2. Lanterns mask over', '3. Tap 1 → 2 → 3 → N', '4. Order cleared!'][s];
    case 'memory-story-facts':
      return ['1. Read travel log', '2. Chronicle closes', '3. Match bound fact', '4. Memory sharp!'][s];
    case 'attention-change-flicker':
      return ['1. Watch Frame A & B', '2. Bridge blank mask', '3. Spot changing tile', '4. Flicker caught!'][s];
    case 'attention-number-hunt':
      return ['1. Scan code grid', '2. Skip flipped lures', '3. Tap both twins', '4. Pair cleared!'][s];
    case 'speed-color-match-fast':
      return ['1. See reef swatch', '2. Read color label', '3. Tap MATCH or NOT', '4. Sprint locked!'][s];
    case 'speed-vowel-sprint':
      return ['1. Read surging rune', '2. Vowel or Real Word', '3. Tap paddle fast', '4. Streak climbing!'][s];
    case 'math-ratio-mix':
      return ['1. Read vial ratio', '2. Scale batch cleanly', '3. Pick drop count', '4. Potion mixed!'][s];
    case 'math-median-mean':
      return ['1. Check stat badge', '2. Inspect brass stones', '3. Pick exact integer', '4. Balance found!'][s];
    case 'language-compound-forge':
      return ['1. Read 3 clue words', '2. Spot common bridge', '3. Lock linking word', '4. Compounds forged!'][s];
    case 'language-prefix-sense':
      return ['1. Read base & goal', '2. Pick prefix/suffix', '3. Check spelling fit', '4. Word shifted!'][s];
    case 'logic-set-trio':
      return ['1. Compare two prisms', '2. All same or distinct', '3. Pick unique 3rd', '4. SET complete!'][s];
    case 'logic-rank-order':
      return ['1. Chain rank clues', '2. Deduce sole order', '3. Pick asked rank', '4. Order proved!'][s];
    case 'flexibility-odd-even-rule':
      return ['1. Check <50 vs ODD', '2. Watch rule flip', '3. Tap dual paddle', '4. Switch clean!'][s];
    case 'flexibility-go-reverse':
      return ['1. Check ↑ or ↓ cue', '2. Tap stones in order', '3. Resist prior order', '4. Trail flipped!'][s];
    case 'spatial-compass-turn':
      return ['1. Check start bearing', '2. Apply turn steps', '3. Tap final heading', '4. Course locked!'][s];
    case 'spatial-slice-view':
      return ['1. Inspect 3D solid', '2. Follow cut plane', '3. Pick 2D section', '4. Slice matched!'][s];
    default:
      break;
  }

  switch (archetype) {
    case 'grid-recall':
      return ['1. Watch lit pattern', '2. Tap to recall', '3. Rebuild every tile', '4. Pattern matched!'][s];
    case 'word-connections':
      return ['1. Spot hidden links', '2. Lock set of four', '3. Clear gold banner', '4. Solve next group!'][s];
    case 'prism-sort':
      return ['1. Check active rule', '2. Sort relic to bin', '3. Rule flips mid-run!', '4. Switch bin fast!'][s];
    case 'brevity-trim':
      return ['1. Spot filler word', '2. Tap to trim fast', '3. Tighten phrasing', '4. Crisp prose!'][s];
    case 'deal-hunter':
      return ['1. Compare price tags', '2. Spot better deal', '3. Check bundle math', '4. Best value stamped!'][s];
    case 'flanker-drift':
      return ['1. Ignore flankers', '2. Follow center glider', '3. Tap glider direction', '4. Stay locked on!'][s];
    case 'mirror-mosaic':
      return ['1. Study left mosaic', '2. Reflect over mirror', '3. Mirror every tile', '4. Symmetry sealed!'][s];
    case 'symbol-stream':
      return ['1. Watch reef emblem', '2. Compare to prior', '3. Tap YES or NO', '4. Chain your streak!'][s];
    case 'fast-math':
      return ['1. Read equation', '2. Tap exact answer', '3. Keep pace steady', '4. Rapid solve!'][s];
    case 'color-stroop':
      return ['1. Check active rule', '2. Tap the ink color', '3. Rule flips to word', '4. Beat the conflict!'][s];
    case 'reaction-beacon':
      return ['1. Find number 1', '2. Sweep 1 → 2 → 3', '3. Stay fast & clean', '4. Board cleared!'][s];
    case 'code-cracker':
      return ['1. Place jewel pegs', '2. Read feedback pins', '3. Narrow the cipher', '4. Code cracked!'][s];
    case 'mental-rotation':
      return ['1. Inspect L-block', '2. Rotate 90° in mind', '3. Check silhouette', '4. True match!'][s];
    case 'odd-one-out':
      return ['1. Study cue glyph', '2. Scan the grid', '3. Lock exact match', '4. Target found!'][s];
    case 'number-line':
      return ['1. Read target value', '2. Slide along line', '3. Fine-tune estimate', '4. Pinpoint hit!'][s];
  }
}

/* -------------------------------------------------------------------------- */
/* Shared Mini-Glyph SVG Helpers                                              */
/* -------------------------------------------------------------------------- */

function MiniShapeSvg({
  shape,
  size,
  fill,
  stroke,
}: {
  shape: 'diamond' | 'circle' | 'triangle' | 'star' | 'hex' | 'square';
  size: number;
  fill: string;
  stroke?: string;
}) {
  const sw = stroke ? 1.5 : 0;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {shape === 'diamond' && (
        <Polygon points="12,2 22,12 12,22 2,12" fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === 'circle' && (
        <Circle cx="12" cy="12" r="8.5" fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === 'triangle' && (
        <Polygon points="12,3 22,20 2,20" fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === 'square' && (
        <Rect x="4" y="4" width="16" height="16" rx="3" fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
      {shape === 'hex' && (
        <Polygon
          points="12,2 21,7 21,17 12,22 3,17 3,7"
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      )}
      {shape === 'star' && (
        <Polygon
          points="12,2 14.9,8.6 22,9.3 16.6,14 18.2,21 12,17.3 5.8,21 7.4,14 2,9.3 9.1,8.6"
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      )}
    </Svg>
  );
}

function GliderSvg({
  direction,
  size,
  fill,
  highlight,
}: {
  direction: 'left' | 'right';
  size: number;
  fill: string;
  highlight?: boolean;
}) {
  const pts = direction === 'right' ? '4,5 21,12 4,19 8.5,12' : '20,5 3,12 20,19 15.5,12';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Polygon
        points={pts}
        fill={fill}
        stroke={highlight ? '#FFFFFF' : 'none'}
        strokeWidth={highlight ? 1.4 : 0}
      />
    </Svg>
  );
}

function LBlockSvg({
  size,
  fill,
  stroke,
  mirrored = false,
}: {
  size: number;
  fill: string;
  stroke: string;
  mirrored?: boolean;
}) {
  // Sculpted 4-cell L tetromino in 36x36 viewBox
  const cells = mirrored
    ? [
        { x: 20, y: 4 },
        { x: 20, y: 14 },
        { x: 20, y: 24 },
        { x: 10, y: 24 },
      ]
    : [
        { x: 6, y: 4 },
        { x: 6, y: 14 },
        { x: 6, y: 24 },
        { x: 16, y: 24 },
      ];
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      {cells.map((c, idx) => (
        <Rect
          key={idx}
          x={c.x}
          y={c.y}
          width={9}
          height={9}
          rx={2.2}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.2}
        />
      ))}
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. grid-recall (memory-grid-recall, memory, memory-nback-pulse, pair)      */
/* -------------------------------------------------------------------------- */

function GridRecallScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const scaleAnim = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });

  if (gameId === 'memory-pair-recall') {
    const cardW = modal ? 50 : 30;
    const cardH = modal ? 54 : 32;
    const iconSize = modal ? 24 : 15;
    const pairs: { shape: 'diamond' | 'star' | 'circle' | 'triangle'; color: string; matched: boolean; revealed: boolean }[] = [
      { shape: 'diamond', color: world.accent, matched: step >= 1, revealed: true },
      { shape: 'star', color: theme.mint, matched: step >= 1, revealed: step !== 2 },
      { shape: 'circle', color: theme.amber, matched: step === 3, revealed: step === 0 || step >= 2 },
      { shape: 'triangle', color: theme.violet, matched: step === 3, revealed: step === 0 || step === 3 },
    ];
    return (
      <View style={[styles.rowCenter, { gap: modal ? 16 : 8 }]}>
        <View style={[styles.grid2x2, { width: cardW * 2 + (modal ? 10 : 6), gap: modal ? 10 : 6 }]}>
          {pairs.map((card, i) => (
            <Animated.View
              key={i}
              style={[
                styles.sculptedCell,
                {
                  width: cardW,
                  height: cardH,
                  borderRadius: modal ? 12 : 8,
                  backgroundColor: card.matched
                    ? theme.mintSoft
                    : card.revealed
                      ? theme.cardGlassStrong
                      : hexAlpha(world.accent, theme.dark ? 0.24 : 0.14),
                  borderColor: card.matched
                    ? theme.mint
                    : card.revealed
                      ? hexAlpha(world.accent, 0.45)
                      : hexAlpha(world.accent, 0.28),
                  borderBottomColor: card.matched ? theme.mintLip : world.lip,
                  borderBottomWidth: modal ? 3 : 2,
                  transform: card.matched ? [{ scale: scaleAnim }] : undefined,
                },
              ]}
            >
              {card.revealed ? (
                <MiniShapeSvg shape={card.shape} size={iconSize} fill={card.matched ? theme.mint : card.color} />
              ) : (
                <Text style={[styles.cellNum, { color: world.accent, fontSize: modal ? 16 : 11 }]}>?</Text>
              )}
            </Animated.View>
          ))}
        </View>
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: step >= 1 ? theme.mint : hexAlpha(world.accent, 0.18),
              paddingHorizontal: modal ? 11 : 7,
              paddingVertical: modal ? 6 : 3,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: step >= 1 ? '#FFFFFF' : world.accent, fontSize: modal ? 11 : 8.5 },
            ]}
          >
            {step === 0 ? 'LEARN' : step === 2 ? 'PAIR?' : 'PAIRED!'}
          </Text>
        </View>
      </View>
    );
  }

  const tileSize = modal ? 36 : 21;
  const gap = modal ? 6 : 4;
  const gridSpan = tileSize * 3 + gap * 2;

  if (gameId === 'memory') {
    const seqIndices = [0, 4, 8];
    const activeCount = step === 0 ? 1 : step === 1 ? 3 : step === 2 ? 2 : 3;
    const isRecall = step >= 2;
    return (
      <View style={[styles.rowCenter, { gap: modal ? 16 : 10 }]}>
        <View style={{ width: gridSpan, height: gridSpan, position: 'relative' }}>
          <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
            <Svg width={gridSpan} height={gridSpan}>
              <Line
                x1={tileSize * 0.5}
                y1={tileSize * 0.5}
                x2={gridSpan - tileSize * 0.5}
                y2={gridSpan - tileSize * 0.5}
                stroke={isRecall ? theme.mint : world.accent}
                strokeOpacity={0.45}
                strokeWidth={modal ? 3 : 2}
                strokeDasharray="4,3"
              />
            </Svg>
          </View>
          <View style={[styles.grid3x3, { width: gridSpan, gap }]}>
            {Array.from({ length: 9 }).map((_, idx) => {
              const order = seqIndices.indexOf(idx);
              const lit = order !== -1 && order < activeCount;
              const bg = lit
                ? isRecall
                  ? theme.mint
                  : world.accent
                : theme.dark
                  ? 'rgba(255,255,255,0.08)'
                  : 'rgba(255,255,255,0.85)';
              const lip = lit ? (isRecall ? theme.mintLip : world.lip) : theme.cardLip;
              return (
                <Animated.View
                  key={idx}
                  style={[
                    styles.sculptedCell,
                    {
                      width: tileSize,
                      height: tileSize,
                      borderRadius: modal ? 9 : 5,
                      backgroundColor: bg,
                      borderColor: lit ? bg : theme.border,
                      borderBottomColor: lip,
                      borderBottomWidth: modal ? 3 : 2,
                      transform: lit ? [{ scale: scaleAnim }] : undefined,
                    },
                  ]}
                >
                  {lit && (
                    <Text style={[styles.cellNum, { color: '#FFFFFF', fontSize: modal ? 13 : 9 }]}>
                      {order + 1}
                    </Text>
                  )}
                </Animated.View>
              );
            })}
          </View>
        </View>
        <View style={{ gap: modal ? 6 : 3 }}>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: isRecall ? theme.mint : world.accent,
                paddingHorizontal: modal ? 10 : 6,
                paddingVertical: modal ? 5 : 3,
              },
            ]}
          >
            <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 11 : 8 }]}>
              {isRecall ? '1 → 2 → 3' : 'WATCH'}
            </Text>
          </View>
          {modal && (
            <Text style={[styles.subHint, { color: theme.inkSecondary }]}>
              {isRecall ? 'Trace back' : 'Path lit'}
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (gameId === 'memory-nback-pulse') {
    const litCell = step === 0 || step === 1 ? 2 : 6;
    const isMatch = step === 1 || step === 3;
    return (
      <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
        <View style={[styles.grid3x3, { width: gridSpan, gap }]}>
          {Array.from({ length: 9 }).map((_, idx) => {
            const lit = idx === litCell;
            const fill = lit
              ? isMatch
                ? theme.mint
                : world.accent
              : theme.dark
                ? 'rgba(255,255,255,0.08)'
                : 'rgba(255,255,255,0.85)';
            return (
              <Animated.View
                key={idx}
                style={[
                  styles.sculptedCell,
                  {
                    width: tileSize,
                    height: tileSize,
                    borderRadius: modal ? 9 : 5,
                    backgroundColor: fill,
                    borderColor: lit ? (isMatch ? '#7CF2CA' : world.glowHex) : theme.border,
                    borderBottomColor: lit ? (isMatch ? theme.mintLip : world.lip) : theme.cardLip,
                    borderBottomWidth: modal ? 3 : 2,
                    transform: lit ? [{ scale: scaleAnim }] : undefined,
                  },
                ]}
              >
                {lit && (
                  <View
                    style={{
                      width: modal ? 10 : 6,
                      height: modal ? 10 : 6,
                      borderRadius: 99,
                      backgroundColor: '#FFF8DC',
                    }}
                  />
                )}
              </Animated.View>
            );
          })}
        </View>
        <View style={{ alignItems: 'flex-start', gap: modal ? 6 : 3 }}>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: isMatch ? theme.mint : hexAlpha(world.accent, theme.dark ? 0.32 : 0.16),
                borderWidth: 1,
                borderColor: isMatch ? theme.mint : hexAlpha(world.accent, 0.4),
                paddingHorizontal: modal ? 10 : 6,
                paddingVertical: modal ? 5 : 3,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                {
                  color: isMatch ? '#FFFFFF' : theme.dark ? world.glowHex : world.accent,
                  fontSize: modal ? 11 : 8,
                },
              ]}
            >
              {isMatch ? '2-BACK MATCH!' : '2-BACK'}
            </Text>
          </View>
          {modal && (
            <Text style={[styles.subHint, { color: theme.inkSecondary }]}>
              {isMatch ? 'Matches 2 ago' : 'Remember tile'}
            </Text>
          )}
        </View>
      </View>
    );
  }

  // Default: memory-grid-recall
  const targetPattern = [0, 2, 4, 7];
  const recalledCount = step === 0 ? 0 : step === 1 ? 2 : step === 2 ? 3 : 4;
  return (
    <View style={[styles.rowCenter, { gap: modal ? 16 : 10 }]}>
      <View style={[styles.grid3x3, { width: gridSpan, gap }]}>
        {Array.from({ length: 9 }).map((_, idx) => {
          const pIndex = targetPattern.indexOf(idx);
          const isTarget = pIndex !== -1;
          const isRecalled = isTarget && pIndex < recalledCount;
          const showStudy = isTarget && step <= 1 && !isRecalled;
          const bg = isRecalled
            ? theme.mint
            : showStudy
              ? world.accent
              : theme.dark
                ? 'rgba(255,255,255,0.08)'
                : 'rgba(255,255,255,0.88)';
          const lip = isRecalled ? theme.mintLip : showStudy ? world.lip : theme.cardLip;
          return (
            <Animated.View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: tileSize,
                  height: tileSize,
                  borderRadius: modal ? 9 : 5,
                  backgroundColor: bg,
                  borderColor: isRecalled || showStudy ? bg : theme.border,
                  borderBottomColor: lip,
                  borderBottomWidth: modal ? 3 : 2,
                  transform: isRecalled ? [{ scale: scaleAnim }] : undefined,
                },
              ]}
            />
          );
        })}
      </View>
      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: step === 0 ? world.accent : theme.mint,
            paddingHorizontal: modal ? 10 : 6,
            paddingVertical: modal ? 5 : 3,
          },
        ]}
      >
        <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 11 : 8 }]}>
          {step === 0 ? 'STUDY' : step === 3 ? '4/4 ✓' : `${recalledCount}/4`}
        </Text>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. word-connections (logic-word-connections)                               */
/* -------------------------------------------------------------------------- */

function WordConnectionsScene({ step, modal, theme, world, pulse }: SceneProps) {
  const bannerScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  const fruitsSolved = step >= 1;
  const treesSolved = step === 3;
  const words = modal
    ? ['PLUM', 'PEAR', 'FIG', 'LIME', 'OAK', 'PINE', 'ELM', 'ASH']
    : ['PLUM', 'PEAR', 'FIG', 'LIME', 'OAK', 'PINE', 'JADE', 'GOLD'];

  return (
    <View style={[styles.colCenter, { width: '100%', gap: modal ? 7 : 4 }]}>
      {fruitsSolved ? (
        <Animated.View
          style={[
            styles.solvedBanner,
            {
              backgroundColor: MIRROR_GOLD,
              borderBottomColor: MIRROR_GOLD_DARK,
              borderBottomWidth: modal ? 3 : 2,
              paddingVertical: modal ? 7 : 4,
              paddingHorizontal: modal ? 12 : 8,
              transform: [{ scale: bannerScale }],
            },
          ]}
        >
          <Text style={[styles.bannerTitle, { fontSize: modal ? 11.5 : 8.5 }]}>
            FRUITS · PLUM, PEAR, FIG, LIME
          </Text>
        </Animated.View>
      ) : (
        <View style={[styles.wordRow, { gap: modal ? 6 : 4 }]}>
          {words.slice(0, 4).map((w, i) => {
            const picked = i < 3;
            return (
              <View
                key={w}
                style={[
                  styles.wordChip,
                  {
                    backgroundColor: picked ? world.accent : theme.cardGlassStrong,
                    borderColor: picked ? world.accent : theme.border,
                    borderBottomColor: picked ? world.lip : theme.cardLip,
                    paddingVertical: modal ? 7 : 4,
                    paddingHorizontal: modal ? 6 : 3,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.wordChipText,
                    { color: picked ? '#FFFFFF' : theme.ink, fontSize: modal ? 10.5 : 7.5 },
                  ]}
                >
                  {w}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {treesSolved ? (
        <Animated.View
          style={[
            styles.solvedBanner,
            {
              backgroundColor: theme.mint,
              borderBottomColor: theme.mintLip,
              borderBottomWidth: modal ? 3 : 2,
              paddingVertical: modal ? 7 : 4,
              paddingHorizontal: modal ? 12 : 8,
              transform: [{ scale: bannerScale }],
            },
          ]}
        >
          <Text style={[styles.bannerTitle, { color: '#FFFFFF', fontSize: modal ? 11.5 : 8.5 }]}>
            TREES · OAK, PINE, ELM, ASH
          </Text>
        </Animated.View>
      ) : (
        <View style={[styles.wordRow, { gap: modal ? 6 : 4 }]}>
          {words.slice(4, 8).map((w, i) => {
            const picked = step === 2 && i < 2;
            return (
              <View
                key={w}
                style={[
                  styles.wordChip,
                  {
                    backgroundColor: picked ? theme.mint : theme.cardGlassStrong,
                    borderColor: picked ? theme.mint : theme.border,
                    borderBottomColor: picked ? theme.mintLip : theme.cardLip,
                    paddingVertical: modal ? 7 : 4,
                    paddingHorizontal: modal ? 6 : 3,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.wordChipText,
                    { color: picked ? '#FFFFFF' : theme.ink, fontSize: modal ? 10.5 : 7.5 },
                  ]}
                >
                  {w}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {modal && (
        <View style={[styles.wordRow, { gap: 6 }]}>
          {['JADE', 'RUBY', 'OPAL', 'GOLD'].map((w) => (
            <View
              key={w}
              style={[
                styles.wordChip,
                {
                  backgroundColor: theme.cardGlassStrong,
                  borderColor: theme.border,
                  borderBottomColor: theme.cardLip,
                  paddingVertical: 7,
                  paddingHorizontal: 6,
                },
              ]}
            >
              <Text numberOfLines={1} style={[styles.wordChipText, { color: theme.ink, fontSize: 10.5 }]}>
                {w}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. prism-sort (flexibility-must-sort, flexibility-card-sort)               */
/* -------------------------------------------------------------------------- */

function PrismSortScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const isCardSort = gameId === 'flexibility-card-sort';
  const ruleFlipped = step >= 2;
  const targetDir = step === 1 ? -1 : step === 3 ? 1 : 0;
  const slideOffset = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0, targetDir * (modal ? 34 : 18)],
  });

  const ruleLabel = ruleFlipped
    ? isCardSort
      ? 'HIDDEN RULE'
      : 'RULE: SHAPE'
    : 'RULE: COLOR';

  const leftBinLabel = 'LEFT';
  const rightBinLabel = 'RIGHT';
  const binW = modal ? 62 : 38;
  const binH = modal ? 46 : 28;
  const relicSize = modal ? 46 : 28;

  return (
    <View style={[styles.colCenter, { width: '100%', gap: modal ? 12 : 6 }]}>
      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: ruleFlipped ? theme.amber : world.accent,
            paddingHorizontal: modal ? 12 : 8,
            paddingVertical: modal ? 4 : 2.5,
          },
        ]}
      >
        <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 11 : 8 }]}>
          {ruleLabel}
        </Text>
      </View>

      <View style={[styles.rowBetween, { width: '100%', maxWidth: modal ? 260 : 164 }]}>
        {/* Left sanctuary bin */}
        <View
          style={[
            styles.sortBin,
            {
              width: binW,
              height: binH,
              backgroundColor: targetDir === -1 ? theme.mint : theme.cardGlassStrong,
              borderColor: targetDir === -1 ? theme.mint : theme.border,
              borderBottomColor: targetDir === -1 ? theme.mintLip : theme.cardLip,
              borderBottomWidth: modal ? 3 : 2,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: targetDir === -1 ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 10 : 7.5 },
            ]}
          >
            {leftBinLabel}
          </Text>
        </View>

        {/* Center sliding relic */}
        <Animated.View
          style={[
            styles.sculptedCell,
            {
              width: relicSize,
              height: relicSize,
              borderRadius: modal ? 13 : 8,
              backgroundColor: theme.cardGlassStrong,
              borderColor: ruleFlipped ? theme.amber : world.accent,
              borderBottomColor: ruleFlipped ? theme.amberLip : world.lip,
              borderBottomWidth: modal ? 3 : 2,
              transform: [{ translateX: slideOffset }],
            },
          ]}
        >
          <MiniShapeSvg
            shape={ruleFlipped ? 'triangle' : 'diamond'}
            size={modal ? 24 : 15}
            fill={ruleFlipped ? theme.amber : world.accent}
          />
        </Animated.View>

        {/* Right sanctuary bin */}
        <View
          style={[
            styles.sortBin,
            {
              width: binW,
              height: binH,
              backgroundColor: targetDir === 1 ? theme.mint : theme.cardGlassStrong,
              borderColor: targetDir === 1 ? theme.mint : theme.border,
              borderBottomColor: targetDir === 1 ? theme.mintLip : theme.cardLip,
              borderBottomWidth: modal ? 3 : 2,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: targetDir === 1 ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 10 : 7.5 },
            ]}
          >
            {rightBinLabel}
          </Text>
        </View>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. brevity-trim (language-brevity-trim, language-context-fit)              */
/* -------------------------------------------------------------------------- */

function BrevityTrimScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  if (gameId === 'language-context-fit') {
    const filled = step >= 1;
    return (
      <View style={[styles.colCenter, { width: '100%', gap: modal ? 12 : 6 }]}>
        <View style={[styles.rowCenter, { gap: modal ? 7 : 4, flexWrap: 'wrap' }]}>
          <Text style={[styles.sentenceText, { color: theme.ink, fontSize: modal ? 15 : 10 }]}>
            The tide grew
          </Text>
          <Animated.View
            style={[
              styles.wordPill,
              {
                backgroundColor: filled ? theme.mint : theme.surfaceAlt,
                borderColor: filled ? theme.mint : world.accent,
                borderBottomColor: filled ? theme.mintLip : world.lip,
                paddingHorizontal: modal ? 12 : 7,
                paddingVertical: modal ? 5 : 2.5,
                transform: filled ? [{ scale: popScale }] : undefined,
              },
            ]}
          >
            <Text
              style={[
                styles.wordPillText,
                { color: filled ? '#FFFFFF' : world.accent, fontSize: modal ? 13 : 9 },
              ]}
            >
              {filled ? 'calm' : '_____'}
            </Text>
          </Animated.View>
        </View>
        <View style={[styles.rowCenter, { gap: modal ? 8 : 5 }]}>
          {['calm', 'sharp'].map((opt) => {
            const active = filled && opt === 'calm';
            return (
              <View
                key={opt}
                style={[
                  styles.wordPill,
                  {
                    backgroundColor: active ? theme.mintSoft : theme.cardGlassStrong,
                    borderColor: active ? theme.mint : theme.border,
                    borderBottomColor: active ? theme.mintLip : theme.cardLip,
                    paddingHorizontal: modal ? 12 : 8,
                    paddingVertical: modal ? 5 : 2.5,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.wordPillText,
                    { color: active ? theme.mintText : theme.inkSecondary, fontSize: modal ? 12 : 8.5 },
                  ]}
                >
                  {opt}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  // Default: language-brevity-trim
  const words = modal ? ['Please', 'return', 'back', 'home'] : ['Return', 'back', 'home'];
  const trimmed = step >= 1;
  const cleaned = step === 3;

  return (
    <View style={[styles.colCenter, { width: '100%', gap: modal ? 10 : 5 }]}>
      <View style={[styles.rowCenter, { gap: modal ? 7 : 4, flexWrap: 'wrap' }]}>
        {words.map((word) => {
          const isFiller = word === 'back';
          if (cleaned && isFiller) return null;
          return (
            <Animated.View
              key={word}
              style={[
                styles.wordPill,
                {
                  backgroundColor:
                    isFiller && trimmed
                      ? theme.mint
                      : cleaned
                        ? theme.mintSoft
                        : theme.cardGlassStrong,
                  borderColor:
                    isFiller && trimmed ? theme.mint : cleaned ? theme.mint : theme.border,
                  borderBottomColor:
                    isFiller && trimmed ? theme.mintLip : cleaned ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  paddingHorizontal: modal ? 11 : 6.5,
                  paddingVertical: modal ? 6 : 3.5,
                  opacity: isFiller && step === 2 ? 0.45 : 1,
                  transform: isFiller && trimmed ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              <Text
                style={[
                  styles.wordPillText,
                  {
                    color:
                      isFiller && trimmed
                        ? '#FFFFFF'
                        : cleaned
                          ? theme.mintText
                          : theme.ink,
                    fontSize: modal ? 13 : 9.5,
                    textDecorationLine: isFiller && trimmed ? 'line-through' : 'none',
                  },
                ]}
              >
                {word}
              </Text>
            </Animated.View>
          );
        })}
      </View>
      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: trimmed ? theme.mint : hexAlpha(world.accent, 0.16),
            paddingHorizontal: modal ? 10 : 7,
            paddingVertical: modal ? 4 : 2,
          },
        ]}
      >
        <Text
          style={[
            styles.badgeText,
            { color: trimmed ? '#FFFFFF' : world.accent, fontSize: modal ? 10.5 : 7.5 },
          ]}
        >
          {cleaned ? 'SHARP PROSE ✓' : trimmed ? 'TRIMMED "back"' : 'TAP FILLER'}
        </Text>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. deal-hunter (math-deal-hunter, math-value-ordering)                     */
/* -------------------------------------------------------------------------- */

function DealHunterScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const stampScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });

  if (gameId === 'math-value-ordering') {
    const items = [
      { expr: '3×4', rank: 1 },
      { expr: '19−5', rank: 2 },
      { expr: '8+9', rank: 3 },
    ];
    const litUpTo = step === 0 ? 0 : step === 1 ? 2 : 3;
    return (
      <View style={[styles.rowCenter, { gap: modal ? 10 : 5 }]}>
        {items.map((item) => {
          const picked = item.rank <= litUpTo;
          return (
            <Animated.View
              key={item.expr}
              style={[
                styles.dealCard,
                {
                  minWidth: modal ? 68 : 42,
                  paddingVertical: modal ? 12 : 7,
                  paddingHorizontal: modal ? 10 : 5,
                  backgroundColor: picked ? theme.mintSoft : theme.cardGlassStrong,
                  borderColor: picked ? theme.mint : theme.border,
                  borderBottomColor: picked ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  transform: picked ? [{ scale: stampScale }] : undefined,
                },
              ]}
            >
              <Text
                style={[
                  styles.monoStrong,
                  { color: picked ? theme.mintText : theme.ink, fontSize: modal ? 14 : 9.5 },
                ]}
              >
                {item.expr}
              </Text>
              <View
                style={[
                  styles.rankDot,
                  {
                    backgroundColor: picked ? theme.mint : theme.surfaceAlt,
                    marginTop: modal ? 6 : 3,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    { color: picked ? '#FFFFFF' : theme.inkMuted, fontSize: modal ? 10 : 7.5 },
                  ]}
                >
                  {picked ? `${item.rank}` : '·'}
                </Text>
              </View>
            </Animated.View>
          );
        })}
      </View>
    );
  }

  const showSecondPair = step >= 2;
  const winnerIdx = 0;
  const hasWinner = step === 1 || step === 3;

  const leftPrimary = showSecondPair ? '2 for $9' : '$80';
  const leftSub = showSecondPair ? '$4.50 ea' : '-25%';

  const rightPrimary = showSecondPair ? '$5 each' : '$70';
  const rightSub = showSecondPair ? 'Reg' : '-10%';

  const cards = [
    { primary: leftPrimary, sub: leftSub },
    { primary: rightPrimary, sub: rightSub },
  ];

  return (
    <View style={[styles.rowCenter, { gap: modal ? 14 : 7 }]}>
      {cards.map((c, idx) => {
        const isBest = hasWinner && idx === winnerIdx;
        return (
          <Animated.View
            key={idx}
            style={[
              styles.dealCard,
              {
                minWidth: modal ? 104 : 64,
                paddingVertical: modal ? 12 : 7,
                paddingHorizontal: modal ? 12 : 6,
                backgroundColor: isBest ? theme.mintSoft : theme.cardGlassStrong,
                borderColor: isBest ? theme.mint : theme.border,
                borderBottomColor: isBest ? theme.mintLip : theme.cardLip,
                borderBottomWidth: modal ? 3 : 2,
                transform: isBest ? [{ scale: stampScale }] : undefined,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.monoStrong,
                { color: isBest ? theme.mintText : theme.ink, fontSize: modal ? 16 : 10.5 },
              ]}
            >
              {c.primary}
            </Text>
            {!!c.sub && (
              <Text
                numberOfLines={1}
                style={[
                  styles.subHint,
                  {
                    color: isBest ? theme.mint : world.accent,
                    fontSize: modal ? 12 : 8.5,
                    fontFamily: BrioFonts.display,
                  },
                ]}
              >
                {c.sub}
              </Text>
            )}
            {isBest && (
              <View
                style={[
                  styles.bestStamp,
                  {
                    backgroundColor: theme.mint,
                    paddingHorizontal: modal ? 8 : 5,
                    paddingVertical: modal ? 2.5 : 1.5,
                  },
                ]}
              >
                <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 9.5 : 7 }]}>
                  BEST
                </Text>
              </View>
            )}
          </Animated.View>
        );
      })}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. flanker-drift (attention-flanker-arrows, sustained-vigilance)           */
/* -------------------------------------------------------------------------- */

function FlankerDriftScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] });

  if (gameId === 'attention-sustained-vigilance') {
    const digits = ['7', '3', '9', '4'];
    const current = digits[step % 4];
    const isStop = current === '3';
    return (
      <View style={[styles.colCenter, { gap: modal ? 12 : 6 }]}>
        <Animated.View
          style={[
            styles.sculptedCell,
            {
              width: modal ? 62 : 38,
              height: modal ? 62 : 38,
              borderRadius: 99,
              backgroundColor: isStop ? theme.coralSoft : theme.mintSoft,
              borderColor: isStop ? theme.coral : theme.mint,
              borderBottomColor: isStop ? theme.coralLip : theme.mintLip,
              borderWidth: 2,
              borderBottomWidth: modal ? 4 : 2.5,
              transform: [{ scale: popScale }],
            },
          ]}
        >
          <Text
            style={[
              styles.monoStrong,
              { color: isStop ? theme.coral : theme.mintText, fontSize: modal ? 26 : 16 },
            ]}
          >
            {current}
          </Text>
        </Animated.View>
        <View style={[styles.rowCenter, { gap: modal ? 10 : 6 }]}>
          <View
            style={[
              styles.keycap,
              {
                backgroundColor: !isStop ? theme.mint : theme.cardGlassStrong,
                borderColor: !isStop ? theme.mint : theme.border,
                borderBottomColor: !isStop ? theme.mintLip : theme.cardLip,
                paddingHorizontal: modal ? 14 : 9,
                paddingVertical: modal ? 5 : 3,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: !isStop ? '#FFFFFF' : theme.inkMuted, fontSize: modal ? 11 : 8 },
              ]}
            >
              GO
            </Text>
          </View>
          <View
            style={[
              styles.keycap,
              {
                backgroundColor: isStop ? theme.coral : theme.cardGlassStrong,
                borderColor: isStop ? theme.coral : theme.border,
                borderBottomColor: isStop ? theme.coralLip : theme.cardLip,
                paddingHorizontal: modal ? 14 : 9,
                paddingVertical: modal ? 5 : 3,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: isStop ? '#FFFFFF' : theme.inkMuted, fontSize: modal ? 11 : 8 },
              ]}
            >
              HOLD (3)
            </Text>
          </View>
        </View>
      </View>
    );
  }

  // attention-flanker-arrows
  const centerDir: 'left' | 'right' = step <= 1 ? 'right' : 'left';
  const flankerDir: 'left' | 'right' = centerDir === 'right' ? 'left' : 'right';
  const keyLit = step === 1 || step === 3;
  const gliderSize = modal ? 30 : 18;

  return (
    <View style={[styles.colCenter, { gap: modal ? 14 : 7 }]}>
      <View style={[styles.rowCenter, { gap: modal ? 8 : 4 }]}>
        {[0, 1, 2, 3, 4].map((idx) => {
          const isCenter = idx === 2;
          return (
            <Animated.View
              key={idx}
              style={[
                isCenter && {
                  padding: modal ? 7 : 4,
                  borderRadius: 99,
                  backgroundColor: hexAlpha(MIRROR_GOLD, theme.dark ? 0.22 : 0.34),
                  borderWidth: 1.5,
                  borderColor: MIRROR_GOLD,
                  transform: [{ scale: popScale }],
                },
              ]}
            >
              <GliderSvg
                direction={isCenter ? centerDir : flankerDir}
                size={isCenter ? gliderSize + (modal ? 4 : 2) : gliderSize}
                fill={isCenter ? MIRROR_GOLD : hexAlpha(world.accent, theme.dark ? 0.65 : 0.55)}
                highlight={isCenter}
              />
            </Animated.View>
          );
        })}
      </View>

      <View style={[styles.rowCenter, { gap: modal ? 12 : 8 }]}>
        {(['left', 'right'] as const).map((dir) => {
          const lit = keyLit && dir === centerDir;
          return (
            <View
              key={dir}
              style={[
                styles.keycap,
                {
                  minWidth: modal ? 58 : 38,
                  backgroundColor: lit ? theme.mint : theme.cardGlassStrong,
                  borderColor: lit ? theme.mint : theme.border,
                  borderBottomColor: lit ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  paddingVertical: modal ? 5 : 2.5,
                },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  { color: lit ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 12 : 9 },
                ]}
              >
                {dir === 'left' ? '← L' : 'R →'}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. mirror-mosaic (spatial-mirror-mosaic, spatial-fold-match)               */
/* -------------------------------------------------------------------------- */

function MirrorMosaicScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const isFold = gameId === 'spatial-fold-match';
  const cell = modal ? 28 : 16;
  const gap = modal ? 5 : 3;
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });

  // 3 rows x 2 cols per side
  const leftLit = [0, 3, 4]; // (r0,c0), (r1,c1), (r2,c0)
  // Mirrored across vertical center axis: col 0 <-> col 1
  const rightMirrorLit = [1, 2, 5];
  const reflectedCount = step === 0 ? 0 : step === 1 ? 2 : 3;

  return (
    <View style={[styles.rowCenter, { gap: modal ? 12 : 7 }]}>
      {/* Left half */}
      <View style={[styles.grid2x3, { width: cell * 2 + gap, gap }]}>
        {Array.from({ length: 6 }).map((_, idx) => {
          const lit = leftLit.includes(idx);
          return (
            <View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: cell,
                  height: cell,
                  borderRadius: modal ? 7 : 4,
                  backgroundColor: lit
                    ? world.accent
                    : theme.dark
                      ? 'rgba(255,255,255,0.08)'
                      : 'rgba(255,255,255,0.88)',
                  borderColor: lit ? world.accent : theme.border,
                  borderBottomColor: lit ? world.lip : theme.cardLip,
                  borderBottomWidth: modal ? 2.5 : 1.5,
                },
              ]}
            />
          );
        })}
      </View>

      {/* Glowing golden center mirror / fold axis */}
      <View
        style={{
          width: modal ? 4 : 3,
          height: cell * 3 + gap * 2 + (modal ? 14 : 8),
          borderRadius: 99,
          backgroundColor: MIRROR_GOLD,
          boxShadow: `0 0 ${modal ? 14 : 8}px rgba(255, 209, 102, 0.85)`,
        }}
      />

      {/* Right reflected half */}
      <View style={[styles.grid2x3, { width: cell * 2 + gap, gap }]}>
        {Array.from({ length: 6 }).map((_, idx) => {
          const mIdx = rightMirrorLit.indexOf(idx);
          const lit = mIdx !== -1 && mIdx < reflectedCount;
          return (
            <Animated.View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: cell,
                  height: cell,
                  borderRadius: modal ? 7 : 4,
                  backgroundColor: lit
                    ? theme.mint
                    : theme.dark
                      ? 'rgba(255,255,255,0.08)'
                      : 'rgba(255,255,255,0.88)',
                  borderColor: lit ? theme.mint : theme.border,
                  borderBottomColor: lit ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 2.5 : 1.5,
                  transform: lit ? [{ scale: popScale }] : undefined,
                },
              ]}
            />
          );
        })}
      </View>

      {modal && (
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: step >= 1 ? theme.mint : hexAlpha(MIRROR_GOLD, 0.25),
              paddingHorizontal: 10,
              paddingVertical: 5,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: step >= 1 ? '#FFFFFF' : theme.ink, fontSize: 10.5 },
            ]}
          >
            {isFold ? 'FOLD ✓' : 'MIRROR'}
          </Text>
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. symbol-stream (speed-symbol-match, memory-prospective-cue)              */
/* -------------------------------------------------------------------------- */

function SymbolStreamScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const slideX = pulse.interpolate({ inputRange: [0, 1], outputRange: [modal ? 16 : 9, 0] });

  const isProspective = gameId === 'memory-prospective-cue';
  const isMatch = step === 1 || step === 3;
  const currentShape: 'star' | 'hex' | 'diamond' = isProspective
    ? isMatch
      ? 'star'
      : 'hex'
    : step === 0 || step === 1
      ? 'diamond'
      : step === 2
        ? 'hex'
        : 'hex';

  const pedSize = modal ? 56 : 34;

  return (
    <View style={[styles.colCenter, { gap: modal ? 12 : 6 }]}>
      <View style={[styles.rowCenter, { gap: modal ? 12 : 7 }]}>
        {/* Ghost / Cue badge */}
        <View
          style={[
            styles.sculptedCell,
            {
              width: modal ? 36 : 22,
              height: modal ? 36 : 22,
              borderRadius: modal ? 9 : 6,
              opacity: isProspective ? 0.9 : 0.45,
              backgroundColor: theme.surfaceAlt,
              borderColor: isProspective ? MIRROR_GOLD : theme.border,
            },
          ]}
        >
          <MiniShapeSvg
            shape={isProspective ? 'star' : step >= 2 ? 'hex' : 'diamond'}
            size={modal ? 18 : 11}
            fill={isProspective ? MIRROR_GOLD : theme.inkMuted}
          />
        </View>

        {/* Active pedestal emblem */}
        <Animated.View
          style={[
            styles.sculptedCell,
            {
              width: pedSize,
              height: pedSize,
              borderRadius: modal ? 15 : 10,
              backgroundColor: isMatch ? theme.mintSoft : theme.cardGlassStrong,
              borderColor: isMatch ? theme.mint : world.accent,
              borderBottomColor: isMatch ? theme.mintLip : world.lip,
              borderWidth: 1.5,
              borderBottomWidth: modal ? 4 : 2.5,
              transform: [{ translateX: slideX }],
            },
          ]}
        >
          <MiniShapeSvg
            shape={currentShape}
            size={modal ? 30 : 18}
            fill={isMatch ? theme.mint : world.accent}
          />
        </Animated.View>
      </View>

      {/* Keycaps */}
      <View style={[styles.rowCenter, { gap: modal ? 10 : 6 }]}>
        {isProspective ? (
          <View
            style={[
              styles.keycap,
              {
                backgroundColor: isMatch ? theme.mint : theme.cardGlassStrong,
                borderColor: isMatch ? theme.mint : theme.border,
                borderBottomColor: isMatch ? theme.mintLip : theme.cardLip,
                paddingHorizontal: modal ? 16 : 10,
                paddingVertical: modal ? 5 : 2.5,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: isMatch ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 11 : 8 },
              ]}
            >
              {isMatch ? 'SIGNAL! ✓' : 'WAIT'}
            </Text>
          </View>
        ) : (
          (['NO', 'YES'] as const).map((label) => {
            const lit = (label === 'YES' && isMatch) || (label === 'NO' && step === 2);
            return (
              <View
                key={label}
                style={[
                  styles.keycap,
                  {
                    minWidth: modal ? 58 : 38,
                    backgroundColor: lit
                      ? label === 'YES'
                        ? theme.mint
                        : theme.coral
                      : theme.cardGlassStrong,
                    borderColor: lit
                      ? label === 'YES'
                        ? theme.mint
                        : theme.coral
                      : theme.border,
                    borderBottomColor: lit
                      ? label === 'YES'
                        ? theme.mintLip
                        : theme.coralLip
                      : theme.cardLip,
                    borderBottomWidth: modal ? 3 : 2,
                    paddingVertical: modal ? 5 : 2.5,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    { color: lit ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 11 : 8 },
                  ]}
                >
                  {label}
                </Text>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 9. fast-math (math-fast-math, math-equation-builder)                       */
/* -------------------------------------------------------------------------- */

function FastMathScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const solved = step === 1 || step === 3;
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  const isBuilder = gameId === 'math-equation-builder';

  const equation = isBuilder
    ? solved
      ? '6 × 4 = 24'
      : '[ ] × [ ] = 24'
    : step >= 2
      ? solved
        ? '7 × 6 = 42'
        : '7 × 6 = ?'
      : solved
        ? '14 + 9 = 23'
        : '14 + 9 = ?';

  const options = isBuilder
    ? ['6', '×', '4']
    : step >= 2
      ? ['36', '42', '48']
      : ['21', '23', '25'];

  const activeOpt = isBuilder ? '×' : step >= 2 ? '42' : '23';

  return (
    <View style={[styles.colCenter, { gap: modal ? 12 : 6 }]}>
      <View
        style={[
          styles.equationCard,
          {
            backgroundColor: theme.cardGlassStrong,
            borderColor: solved ? theme.mint : hexAlpha(world.accent, 0.35),
            borderBottomColor: solved ? theme.mintLip : world.lip,
            borderBottomWidth: modal ? 3 : 2,
            paddingHorizontal: modal ? 18 : 11,
            paddingVertical: modal ? 10 : 5,
          },
        ]}
      >
        <Text
          style={[
            styles.monoStrong,
            { color: solved ? theme.mintText : theme.ink, fontSize: modal ? 20 : 12.5 },
          ]}
        >
          {equation}
        </Text>
      </View>

      <View style={[styles.rowCenter, { gap: modal ? 9 : 5 }]}>
        {options.map((opt) => {
          const lit = solved && (isBuilder ? true : opt === activeOpt);
          return (
            <Animated.View
              key={opt}
              style={[
                styles.keycap,
                {
                  minWidth: modal ? 44 : 28,
                  backgroundColor: lit ? theme.mint : theme.cardGlassStrong,
                  borderColor: lit ? theme.mint : theme.border,
                  borderBottomColor: lit ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  paddingVertical: modal ? 6 : 3,
                  paddingHorizontal: modal ? 10 : 6,
                  transform: lit ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              <Text
                style={[
                  styles.monoStrong,
                  { color: lit ? '#FFFFFF' : theme.ink, fontSize: modal ? 13.5 : 9.5 },
                ]}
              >
                {opt}
              </Text>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 10. color-stroop (flexibility-color-stroop)                                */
/* -------------------------------------------------------------------------- */

function ColorStroopScene({ step, modal, theme, pulse }: SceneProps) {
  const matchWord = step >= 2;
  const pressed = step === 1 || step === 3;
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] });
  const jewels = [
    { key: 'CORAL', hex: '#E04D62' },
    { key: 'BLUE', hex: '#3864D8' },
    { key: 'MINT', hex: '#1B9970' },
  ];
  const winnerKey = matchWord ? 'BLUE' : 'CORAL';

  return (
    <View style={[styles.colCenter, { gap: modal ? 11 : 5 }]}>
      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: matchWord ? theme.violet : theme.coralSoft,
            borderWidth: 1,
            borderColor: matchWord ? theme.violet : theme.coral,
            paddingHorizontal: modal ? 11 : 7,
            paddingVertical: modal ? 3.5 : 2,
          },
        ]}
      >
        <Text
          style={[
            styles.badgeText,
            { color: matchWord ? '#FFFFFF' : theme.coralText, fontSize: modal ? 10.5 : 7.5 },
          ]}
        >
          {matchWord ? 'MATCH WORD' : 'MATCH INK'}
        </Text>
      </View>

      <Text
        style={[
          styles.stroopWord,
          { color: '#E04D62', fontSize: modal ? 30 : 18, letterSpacing: 1.5 },
        ]}
      >
        BLUE
      </Text>

      <View style={[styles.rowCenter, { gap: modal ? 10 : 6 }]}>
        {jewels.map((j) => {
          const lit = pressed && j.key === winnerKey;
          return (
            <Animated.View
              key={j.key}
              style={[
                styles.jewelBtn,
                {
                  backgroundColor: j.hex,
                  borderColor: lit ? '#FFFFFF' : 'transparent',
                  borderWidth: lit ? 2 : 0,
                  paddingHorizontal: modal ? 12 : 7,
                  paddingVertical: modal ? 6 : 3,
                  boxShadow: lit ? `0 0 ${modal ? 14 : 8}px ${j.hex}` : undefined,
                  transform: lit ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 10 : 7 }]}>
                {j.key}
              </Text>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 11. reaction-beacon (speed-order-sweep)                                    */
/* -------------------------------------------------------------------------- */

function ReactionBeaconScene({ step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  const orbs = [
    { n: 1, x: modal ? -62 : -38, y: modal ? -18 : -10 },
    { n: 2, x: modal ? -18 : -10, y: modal ? 18 : 11 },
    { n: 3, x: modal ? 24 : 15, y: modal ? -20 : -11 },
    { n: 4, x: modal ? 64 : 40, y: modal ? 14 : 9 },
  ];
  const swept = step + 1;
  const orbSize = modal ? 38 : 23;
  return (
    <View style={[styles.centerStage, { width: '100%', height: modal ? 100 : 60 }]}>
      {orbs.map((o) => {
        const done = o.n <= swept;
        const next = o.n === swept + 1;
        return (
          <Animated.View
            key={o.n}
            style={[
              styles.sculptedCell,
              {
                position: 'absolute',
                width: orbSize,
                height: orbSize,
                borderRadius: 99,
                backgroundColor: done ? theme.mint : theme.cardGlassStrong,
                borderColor: done ? theme.mint : next ? MIRROR_GOLD : world.accent,
                borderWidth: next ? 2 : 1.5,
                borderBottomColor: done ? theme.mintLip : world.lip,
                borderBottomWidth: modal ? 3 : 2,
                transform: [
                  { translateX: o.x },
                  { translateY: o.y },
                  ...(done ? [{ scale: popScale }] : []),
                ],
              },
            ]}
          >
            <Text
              style={[
                styles.monoStrong,
                { color: done ? '#FFFFFF' : theme.ink, fontSize: modal ? 15 : 10 },
              ]}
            >
              {o.n}
            </Text>
          </Animated.View>
        );
      })}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 12. code-cracker (logic-code-cracker, deduction-table, rule-grid)          */
/* -------------------------------------------------------------------------- */

function CodeCrackerScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] });

  if (gameId === 'logic-deduction-table') {
    const cell = modal ? 30 : 18;
    const solved = step >= 1;
    const states = [
      ['×', '✓', '×'],
      ['✓', '×', '×'],
      ['×', '×', solved ? '✓' : '?'],
    ];
    return (
      <View style={[styles.colCenter, { gap: modal ? 5 : 3 }]}>
        {states.map((row, r) => (
          <View key={r} style={[styles.rowCenter, { gap: modal ? 5 : 3 }]}>
            {row.map((val, c) => {
              const isTarget = r === 2 && c === 2;
              const isCheck = val === '✓';
              return (
                <Animated.View
                  key={c}
                  style={[
                    styles.sculptedCell,
                    {
                      width: cell,
                      height: cell,
                      borderRadius: modal ? 7 : 4,
                      backgroundColor:
                        isTarget && solved
                          ? theme.mint
                          : isCheck
                            ? theme.mintSoft
                            : theme.cardGlassStrong,
                      borderColor:
                        isTarget ? (solved ? theme.mint : MIRROR_GOLD) : theme.border,
                      borderWidth: isTarget ? 1.5 : 1,
                      transform: isTarget && solved ? [{ scale: popScale }] : undefined,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.cellNum,
                      {
                        color:
                          isTarget && solved
                            ? '#FFFFFF'
                            : isCheck
                              ? theme.mintText
                              : theme.inkMuted,
                        fontSize: modal ? 13 : 9,
                      },
                    ]}
                  >
                    {val}
                  </Text>
                </Animated.View>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  if (gameId === 'logic-rule-grid') {
    const cell = modal ? 32 : 19;
    const solved = step >= 1;
    const gridShapes: (('circle' | 'triangle' | 'diamond') | null)[][] = [
      ['circle', 'triangle', 'diamond'],
      ['triangle', 'diamond', 'circle'],
      ['diamond', 'circle', solved ? 'triangle' : null],
    ];
    return (
      <View style={[styles.colCenter, { gap: modal ? 5 : 3 }]}>
        {gridShapes.map((row, r) => (
          <View key={r} style={[styles.rowCenter, { gap: modal ? 5 : 3 }]}>
            {row.map((sh, c) => {
              const isTarget = r === 2 && c === 2;
              return (
                <Animated.View
                  key={c}
                  style={[
                    styles.sculptedCell,
                    {
                      width: cell,
                      height: cell,
                      borderRadius: modal ? 8 : 5,
                      backgroundColor:
                        isTarget && solved ? theme.mintSoft : theme.cardGlassStrong,
                      borderColor: isTarget
                        ? solved
                          ? theme.mint
                          : MIRROR_GOLD
                        : theme.border,
                      borderWidth: isTarget ? 1.5 : 1,
                      transform: isTarget && solved ? [{ scale: popScale }] : undefined,
                    },
                  ]}
                >
                  {sh ? (
                    <MiniShapeSvg
                      shape={sh}
                      size={modal ? 16 : 10}
                      fill={isTarget && solved ? theme.mint : world.accent}
                    />
                  ) : (
                    <Text style={[styles.cellNum, { color: MIRROR_GOLD, fontSize: modal ? 14 : 10 }]}>
                      ?
                    </Text>
                  )}
                </Animated.View>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  // Default: logic-code-cracker
  const pegs = ['#E04D62', MIRROR_GOLD, '#149EB0', '#865CE6'];
  const filledCount = step === 0 ? 2 : step === 1 ? 4 : step === 2 ? 3 : 4;
  const exactPins = step === 0 ? 1 : step === 1 ? 3 : step === 2 ? 2 : 4;
  const slotSize = modal ? 34 : 21;

  return (
    <View style={[styles.rowCenter, { gap: modal ? 14 : 8 }]}>
      <View style={[styles.rowCenter, { gap: modal ? 7 : 4 }]}>
        {pegs.map((color, idx) => {
          const placed = idx < filledCount;
          return (
            <Animated.View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: slotSize,
                  height: slotSize,
                  borderRadius: 99,
                  backgroundColor: placed ? color : theme.surfaceAlt,
                  borderColor: placed ? '#FFFFFF' : theme.border,
                  borderWidth: placed ? 1.5 : 1,
                  transform: placed ? [{ scale: popScale }] : undefined,
                },
              ]}
            />
          );
        })}
      </View>

      {/* Feedback pins 2x2 */}
      <View
        style={[
          styles.grid2x2,
          {
            width: modal ? 28 : 18,
            gap: modal ? 5 : 3,
            padding: modal ? 5 : 3,
            borderRadius: modal ? 8 : 5,
            backgroundColor: theme.surfaceAlt,
            borderWidth: 1,
            borderColor: theme.border,
          },
        ]}
      >
        {Array.from({ length: 4 }).map((_, i) => {
          const isExact = i < exactPins;
          const isNear = !isExact && i === exactPins && step < 3;
          return (
            <View
              key={i}
              style={{
                width: modal ? 8 : 5,
                height: modal ? 8 : 5,
                borderRadius: 99,
                backgroundColor: isExact
                  ? theme.mint
                  : isNear
                    ? MIRROR_GOLD
                    : theme.track,
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 13. mental-rotation (spatial-mental-rotation, spatial-grid-nav)            */
/* -------------------------------------------------------------------------- */

function MentalRotationScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const rotAnim = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: step === 0 ? ['0deg', '0deg'] : ['0deg', '90deg'],
  });

  if (gameId === 'spatial-grid-nav') {
    const cell = modal ? 30 : 18;
    const gap = modal ? 5 : 3;
    const pathCells = [6, 3, 4, 5]; // bottom-left -> mid-left -> center -> mid-right
    const activeCell = pathCells[step % 4];
    const reachedGoal = step >= 1;
    return (
      <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
        <View style={[styles.grid3x3, { width: cell * 3 + gap * 2, gap }]}>
          {Array.from({ length: 9 }).map((_, idx) => {
            const isHere = idx === activeCell;
            const visited = pathCells.indexOf(idx) !== -1 && pathCells.indexOf(idx) < (step % 4);
            return (
              <View
                key={idx}
                style={[
                  styles.sculptedCell,
                  {
                    width: cell,
                    height: cell,
                    borderRadius: modal ? 7 : 4,
                    backgroundColor: isHere
                      ? theme.mint
                      : visited
                        ? hexAlpha(world.accent, 0.28)
                        : theme.cardGlassStrong,
                    borderColor: isHere ? theme.mint : theme.border,
                  },
                ]}
              >
                {isHere && (
                  <View
                    style={{
                      width: modal ? 10 : 6,
                      height: modal ? 10 : 6,
                      borderRadius: 99,
                      backgroundColor: '#FFFFFF',
                    }}
                  />
                )}
              </View>
            );
          })}
        </View>
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: reachedGoal ? theme.mint : world.accent,
              paddingHorizontal: modal ? 10 : 6,
              paddingVertical: modal ? 5 : 3,
            },
          ]}
        >
          <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 11 : 8 }]}>
            ↑ → →
          </Text>
        </View>
      </View>
    );
  }

  // Default: spatial-mental-rotation
  const blockSize = modal ? 54 : 34;
  const matched = step === 1 || step === 3;
  return (
    <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
      {/* Reference shape */}
      <View
        style={[
          styles.sculptedCell,
          {
            width: blockSize + (modal ? 14 : 8),
            height: blockSize + (modal ? 14 : 8),
            borderRadius: modal ? 14 : 9,
            backgroundColor: theme.cardGlassStrong,
            borderColor: theme.border,
            borderBottomColor: theme.cardLip,
            borderBottomWidth: modal ? 3 : 2,
          },
        ]}
      >
        <LBlockSvg size={blockSize} fill={world.accent} stroke={world.lip} />
      </View>

      <Text style={[styles.badgeText, { color: theme.inkMuted, fontSize: modal ? 13 : 9 }]}>
        90°
      </Text>

      {/* Rotating candidate shape */}
      <View
        style={[
          styles.sculptedCell,
          {
            width: blockSize + (modal ? 14 : 8),
            height: blockSize + (modal ? 14 : 8),
            borderRadius: modal ? 14 : 9,
            backgroundColor: matched ? theme.mintSoft : theme.cardGlassStrong,
            borderColor: matched ? theme.mint : world.accent,
            borderBottomColor: matched ? theme.mintLip : world.lip,
            borderBottomWidth: modal ? 3 : 2,
          },
        ]}
      >
        <Animated.View style={{ transform: [{ rotate: rotAnim }] }}>
          <LBlockSvg
            size={blockSize}
            fill={matched ? theme.mint : world.accent}
            stroke={matched ? theme.mintLip : world.lip}
          />
        </Animated.View>
      </View>

      {modal && (
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: matched ? theme.mint : theme.surfaceAlt,
              paddingHorizontal: 10,
              paddingVertical: 5,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              { color: matched ? '#FFFFFF' : theme.inkSecondary, fontSize: 10.5 },
            ]}
          >
            {matched ? 'MATCH ✓' : 'ROTATE'}
          </Text>
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 14. odd-one-out (attention-visual-search, attention-symbol-tracker)        */
/* -------------------------------------------------------------------------- */

function OddOneOutScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  if (gameId === 'attention-symbol-tracker') {
    const positions = [
      [
        { x: -42, y: -14 },
        { x: 36, y: 12 },
        { x: -8, y: 16 },
        { x: 18, y: -16 },
      ],
      [
        { x: 24, y: -12 },
        { x: -34, y: 14 },
        { x: 42, y: 12 },
        { x: -16, y: -16 },
      ],
    ];
    const frame = positions[step % 2];
    const mul = modal ? 1.55 : 0.95;
    const orb = modal ? 26 : 16;
    const showTracked = step !== 2;
    return (
      <View style={[styles.centerStage, { width: '100%', height: modal ? 100 : 60 }]}>
        {frame.map((pt, idx) => {
          const isTarget = idx < 2;
          return (
            <Animated.View
              key={idx}
              style={{
                position: 'absolute',
                width: orb,
                height: orb,
                borderRadius: 99,
                backgroundColor:
                  isTarget && showTracked
                    ? step === 3
                      ? theme.mint
                      : MIRROR_GOLD
                    : world.accent,
                borderWidth: isTarget && showTracked ? 2 : 1,
                borderColor: '#FFFFFF',
                boxShadow:
                  isTarget && showTracked
                    ? `0 0 ${modal ? 12 : 7}px rgba(255, 209, 102, 0.8)`
                    : undefined,
                transform: [
                  { translateX: pt.x * mul },
                  { translateY: pt.y * mul },
                  ...(isTarget ? [{ scale: ringScale }] : []),
                ],
              }}
            />
          );
        })}
      </View>
    );
  }

  // Default: attention-visual-search
  const cell = modal ? 31 : 19;
  const gap = modal ? 6 : 4;
  const outlierIdx = 5;
  const locked = step >= 1;

  return (
    <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
      <View style={[styles.grid3x3, { width: cell * 3 + gap * 2, gap }]}>
        {Array.from({ length: 9 }).map((_, idx) => {
          const isSpecial = idx === outlierIdx;
          const highlight = isSpecial && locked;
          return (
            <Animated.View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: cell,
                  height: cell,
                  borderRadius: modal ? 9 : 6,
                  backgroundColor: highlight
                    ? hexAlpha(MIRROR_GOLD, theme.dark ? 0.25 : 0.34)
                    : theme.cardGlassStrong,
                  borderColor: highlight ? MIRROR_GOLD : theme.border,
                  borderWidth: highlight ? 2 : 1,
                  transform: highlight ? [{ scale: ringScale }] : undefined,
                },
              ]}
            >
              <MiniShapeSvg
                shape={isSpecial ? 'triangle' : 'diamond'}
                size={modal ? 16 : 10}
                fill={highlight ? MIRROR_GOLD : world.accent}
              />
            </Animated.View>
          );
        })}
      </View>

      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: locked ? MIRROR_GOLD : theme.surfaceAlt,
            paddingHorizontal: modal ? 10 : 6,
            paddingVertical: modal ? 5 : 3,
          },
        ]}
      >
        <Text
          style={[
            styles.badgeText,
            {
              color: locked ? '#2B1F06' : theme.inkSecondary,
              fontSize: modal ? 11 : 8,
            },
          ]}
        >
          FOUND
        </Text>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 15. number-line (math-number-line-estimation, logic-next-sequence)         */
/* -------------------------------------------------------------------------- */

function NumberLineScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  if (gameId === 'logic-next-sequence') {
    const solved = step >= 1;
    const nums = ['2', '4', '8', solved ? '16' : '?'];
    const stone = modal ? 40 : 25;
    return (
      <View style={[styles.colCenter, { gap: modal ? 10 : 5 }]}>
        <View style={[styles.rowCenter, { gap: modal ? 8 : 4 }]}>
          {nums.map((n, idx) => {
            const isLast = idx === 3;
            return (
              <Animated.View
                key={idx}
                style={[
                  styles.sculptedCell,
                  {
                    width: stone,
                    height: stone,
                    borderRadius: modal ? 10 : 6,
                    backgroundColor:
                      isLast && solved ? theme.mint : theme.cardGlassStrong,
                    borderColor: isLast
                      ? solved
                        ? theme.mint
                        : MIRROR_GOLD
                      : theme.border,
                    borderBottomColor:
                      isLast && solved ? theme.mintLip : theme.cardLip,
                    borderBottomWidth: modal ? 3 : 2,
                    transform: isLast && solved ? [{ scale: popScale }] : undefined,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.monoStrong,
                    {
                      color: isLast && solved ? '#FFFFFF' : theme.ink,
                      fontSize: modal ? 15 : 10,
                    },
                  ]}
                >
                  {n}
                </Text>
              </Animated.View>
            );
          })}
        </View>
        <Text
          style={[
            styles.badgeText,
            { color: solved ? theme.mintText : world.accent, fontSize: modal ? 11 : 8 },
          ]}
        >
          {solved ? 'RULE: ×2 ✓' : 'FIND PATTERN'}
        </Text>
      </View>
    );
  }

  // Default: math-number-line-estimation
  const trackW = modal ? 210 : 124;
  const knobSize = modal ? 18 : 12;
  const locked = step >= 1;
  const targetRatio = step === 0 ? 0.5 : 0.75;
  const knobX = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [trackW * 0.48 - knobSize / 2, trackW * targetRatio - knobSize / 2],
  });

  return (
    <View style={[styles.colCenter, { gap: modal ? 14 : 7 }]}>
      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: locked ? theme.mint : world.accent,
            paddingHorizontal: modal ? 12 : 8,
            paddingVertical: modal ? 4 : 2,
          },
        ]}
      >
        <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 12 : 8.5 }]}>
          {locked ? '75% · SPOT ON' : 'PLACE 75'}
        </Text>
      </View>

      <View style={{ width: trackW }}>
        <View
          style={{
            height: modal ? 6 : 4,
            borderRadius: 99,
            backgroundColor: theme.track,
            justifyContent: 'center',
          }}
        >
          {/* Active fill */}
          <View
            style={{
              width: `${targetRatio * 100}%`,
              height: '100%',
              borderRadius: 99,
              backgroundColor: locked ? theme.mint : world.accent,
            }}
          />
          {/* Sliding pin */}
          <Animated.View
            style={{
              position: 'absolute',
              width: knobSize,
              height: knobSize,
              borderRadius: 99,
              backgroundColor: locked ? theme.mint : MIRROR_GOLD,
              borderWidth: 2,
              borderColor: '#FFFFFF',
              transform: [{ translateX: knobX }],
            }}
          />
        </View>

        <View style={[styles.rowBetween, { marginTop: modal ? 7 : 4 }]}>
          <Text style={[styles.axisText, { color: theme.inkMuted, fontSize: modal ? 11 : 8 }]}>0</Text>
          <Text style={[styles.axisText, { color: theme.inkMuted, fontSize: modal ? 11 : 8 }]}>50</Text>
          <Text style={[styles.axisText, { color: theme.inkMuted, fontSize: modal ? 11 : 8 }]}>100</Text>
        </View>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Archetype Dispatcher & Ambient Architectural Backdrop                      */
/* -------------------------------------------------------------------------- */

function renderArchetypeScene(archetype: PreviewArchetype, props: SceneProps) {
  switch (archetype) {
    case 'grid-recall':
      return <GridRecallScene {...props} />;
    case 'word-connections':
      return <WordConnectionsScene {...props} />;
    case 'prism-sort':
      return <PrismSortScene {...props} />;
    case 'brevity-trim':
      return <BrevityTrimScene {...props} />;
    case 'deal-hunter':
      return <DealHunterScene {...props} />;
    case 'flanker-drift':
      return <FlankerDriftScene {...props} />;
    case 'mirror-mosaic':
      return <MirrorMosaicScene {...props} />;
    case 'symbol-stream':
      return <SymbolStreamScene {...props} />;
    case 'fast-math':
      return <FastMathScene {...props} />;
    case 'color-stroop':
      return <ColorStroopScene {...props} />;
    case 'reaction-beacon':
      return <ReactionBeaconScene {...props} />;
    case 'code-cracker':
      return <CodeCrackerScene {...props} />;
    case 'mental-rotation':
      return <MentalRotationScene {...props} />;
    case 'odd-one-out':
      return <OddOneOutScene {...props} />;
    case 'number-line':
      return <NumberLineScene {...props} />;
  }
}

export interface GamePreviewStageProps {
  gameId: string;
  category: string;
  active: boolean;
  size?: 'tile' | 'modal';
}

export const GamePreviewStage = React.memo(function GamePreviewStage({
  gameId,
  category,
  active,
  size = 'tile',
}: GamePreviewStageProps) {
  const theme = useBrioTheme();
  const world = useMemo(() => getBrioWorldByCategory(category), [category]);
  const { reduceAnimations: reduceMotion } = useReducedMotionSetting();
  const shouldAnimate = active && !reduceMotion;

  const modal = size === 'modal';
  const archetype: PreviewArchetype = GAME_ARCHETYPE_MAP[gameId] ?? 'grid-recall';

  // Still frame defaults to step 1 (clear, unmistakable mid-action showcase).
  const [animStep, setAnimStep] = useState<number>(1);
  const [prevShouldAnimate, setPrevShouldAnimate] = useState<boolean>(shouldAnimate);
  if (shouldAnimate !== prevShouldAnimate) {
    setPrevShouldAnimate(shouldAnimate);
    if (!shouldAnimate) {
      setAnimStep(1);
    }
  }
  const step = shouldAnimate ? animStep : 1;
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!shouldAnimate) {
      pulse.setValue(1);
      return;
    }

    const id = setInterval(() => {
      setAnimStep((prev) => (prev + 1) % 4);
    }, STEP_INTERVAL_MS);

    return () => {
      clearInterval(id);
    };
  }, [shouldAnimate, pulse]);

  useEffect(() => {
    if (!shouldAnimate) {
      pulse.setValue(1);
      return;
    }
    pulse.setValue(0);
    const anim = Animated.timing(pulse, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [step, shouldAnimate, pulse]);

  const stageBg = theme.dark ? world.darkBg : world.pastelBg;
  const stageBorder = hexAlpha(world.accent, theme.dark ? 0.34 : 0.24);
  const archTint = hexAlpha(world.accent, theme.dark ? 0.14 : 0.1);
  const stepCaption = modal ? getStepCaption(gameId, archetype, step) : null;

  return (
    <View
      style={[
        styles.stageContainer,
        {
          height: modal ? 192 : 96,
          borderRadius: modal ? 20 : 14,
          backgroundColor: stageBg,
          borderColor: stageBorder,
          paddingHorizontal: modal ? 18 : 10,
          paddingTop: modal ? 16 : 8,
          paddingBottom: modal ? 36 : 8,
          pointerEvents: 'none',
        },
      ]}
    >
      {/* Subtle Monument Valley architectural arch watermark */}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        <Svg width="100%" height="100%" viewBox="0 0 240 120" preserveAspectRatio="none">
          <Path
            d="M 16 120 L 16 54 A 44 44 0 0 1 104 54 L 104 120 Z"
            fill={archTint}
          />
          <Circle cx="204" cy="28" r="24" fill={hexAlpha(world.glowHex, theme.dark ? 0.14 : 0.16)} />
        </Svg>
      </View>

      {/* Main gameplay visual scene */}
      <View style={styles.sceneWrap}>
        {renderArchetypeScene(archetype, {
          gameId,
          step,
          modal,
          theme,
          world,
          pulse,
        })}
      </View>

      {/* Modal step caption pill */}
      {modal && stepCaption && (
        <View
          style={[
            styles.captionPill,
            {
              backgroundColor: theme.cardGlassStrong,
              borderColor: stageBorder,
            },
          ]}
        >
          <View
            style={[
              styles.captionDot,
              { backgroundColor: shouldAnimate ? theme.mint : world.accent },
            ]}
          />
          <Text numberOfLines={1} style={[styles.captionText, { color: theme.ink }]}>
            {stepCaption}
          </Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  stageContainer: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  sceneWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  colCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid3x3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  grid2x2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  grid2x3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  sculptedCell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cellNum: {
    fontFamily: BrioFonts.display,
    fontWeight: '700',
  },
  monoStrong: {
    fontFamily: BrioFonts.monoBold,
    fontWeight: '700',
  },
  badgePill: {
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: BrioFonts.display,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  subHint: {
    fontFamily: BrioFonts.semibold,
    fontSize: 11,
  },
  wordRow: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'center',
  },
  wordChip: {
    flex: 1,
    borderRadius: 7,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordChipText: {
    fontFamily: BrioFonts.display,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  solvedBanner: {
    width: '100%',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    fontFamily: BrioFonts.display,
    fontWeight: '700',
    color: '#2B1F06',
    letterSpacing: 0.4,
  },
  sortBin: {
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordPill: {
    borderRadius: 9,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordPillText: {
    fontFamily: BrioFonts.semibold,
    fontWeight: '600',
  },
  sentenceText: {
    fontFamily: BrioFonts.semibold,
    fontWeight: '600',
  },
  dealCard: {
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bestStamp: {
    position: 'absolute',
    top: -7,
    right: -5,
    borderRadius: 99,
  },
  rankDot: {
    width: 18,
    height: 18,
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycap: {
    borderRadius: 9,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  equationCard: {
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stroopWord: {
    fontFamily: BrioFonts.display,
    fontWeight: '800',
  },
  jewelBtn: {
    borderRadius: 99,
    alignItems: 'center',
    justifyContent: 'center',
  },
  axisText: {
    fontFamily: BrioFonts.mono,
    fontWeight: '600',
  },
  captionPill: {
    position: 'absolute',
    bottom: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  captionDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  captionText: {
    fontFamily: BrioFonts.semibold,
    fontSize: 11,
  },
});
