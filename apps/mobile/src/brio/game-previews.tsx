/**
 * Brain Training — Lightweight 60fps Animated Gameplay Preview Engine.
 *
 * Covers all 43 registered games via 16 bespoke visual gameplay archetypes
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

import { useOptionalSettings } from '@/components/settings/settings-provider';

import { getBrioWorldByCategory, type BrioWorldMeta } from './artwork';
import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const STEP_INTERVAL_MS = 850;
const MIRROR_GOLD = '#FFD166';
const MIRROR_GOLD_DARK = '#B88314';

/**
 * Punchy 4–8 word taglines for all 43 registered Brain Training games.
 */
const SHORT_GAME_TAGLINES: Readonly<Record<string, string>> = {
  // Attention (6)
  'attention-flanker-arrows': 'Follow the center glider, ignore flankers',
  'attention-odd-one-out': 'Spot the single odd glyph fast',
  'attention-sustained-vigilance': 'Tap GO on signals, hold on stop',
  'attention-symbol-tracker': 'Track glowing orbs, pick where they stop',
  'attention-target-count': 'Count every matching symbol before time ends',
  'attention-visual-search': 'Find the exact cue glyph in grid',
  // Flexibility (4)
  'flexibility-card-sort': 'Sort cards as hidden rules shift',
  'flexibility-color-stroop': 'Match ink color, resist the word',
  'flexibility-must-sort': 'Sort relics left/right as rules flip',
  'flexibility-task-switch': 'Pivot fast between alternating cue rules',
  // Language (5)
  'language-brevity-trim': 'Tap filler words to sharpen sentences',
  'language-context-fit': 'Pick the word that fits best',
  'language-sentence-builder': 'Tap scrambled words into clean order',
  'language-word-chain': 'Link words by matching end-to-start letters',
  'language-word-scramble': 'Unscramble letter tiles using the clue',
  // Logic & Problem Solving (6)
  'logic-code-cracker': 'Deduce the hidden jewel code fast',
  'logic-deduction-table': 'Cross-check clues to deduce the answer',
  'logic-next-sequence': 'Spot the pattern, pick the next number',
  'logic-order-path': 'Use clues to build the exact order',
  'logic-rule-grid': 'Deduce the missing Latin grid symbol',
  'logic-word-connections': 'Group 16 words into 4 hidden sets',
  // Math (6)
  'math-deal-hunter': 'Spot the better discount or bundle',
  'math-equation-builder': 'Combine numbers and signs to hit target',
  'math-fast-math': 'Solve rapid arithmetic against the clock',
  'math-missing-operator': 'Pick the operator that completes math',
  'math-number-line-estimation': 'Pin the target value on the line',
  'math-value-ordering': 'Tap values from smallest to largest',
  // Memory (6)
  memory: 'Trace the glowing constellation path back',
  'memory-grid-recall': 'Memorize lit tiles, then rebuild grid',
  'memory-nback-pulse': 'Match glowing lanterns N steps back',
  'memory-pair-recall': 'Learn shape pairs, recall fresh partners',
  'memory-prospective-cue': 'Tap SIGNAL whenever remembered emblems appear',
  'memory-running-order': 'Recall the last few stream symbols',
  // Spatial (5)
  'spatial-coordinate-turn': 'Follow turns to find your heading',
  'spatial-fold-match': 'Fold the grid, match merged shapes',
  'spatial-grid-nav': 'Trace moves to tap the end tile',
  'spatial-mental-rotation': 'Judge if rotated shapes truly match',
  'spatial-mirror-mosaic': 'Reflect lit tiles across golden mirror',
  // Speed (5)
  'speed-order-sweep': 'Sweep every number from low to high',
  'speed-quick-compare': 'Judge which value or sum wins',
  'speed-reaction-time': 'Wait for emerald beacon, tap instantly',
  'speed-symbol-match': 'Judge if each reef emblem repeats',
  'speed-tap-rush': 'Hit popping targets before they vanish',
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
  | 'word-chain'
  | 'number-line';

const GAME_ARCHETYPE_MAP: Readonly<Record<string, PreviewArchetype>> = {
  // 1. grid-recall
  'memory-grid-recall': 'grid-recall',
  memory: 'grid-recall',
  'memory-nback-pulse': 'grid-recall',
  'memory-pair-recall': 'grid-recall',
  // 2. word-connections
  'logic-word-connections': 'word-connections',
  // 3. prism-sort
  'flexibility-must-sort': 'prism-sort',
  'flexibility-card-sort': 'prism-sort',
  'flexibility-task-switch': 'prism-sort',
  // 4. brevity-trim
  'language-brevity-trim': 'brevity-trim',
  'language-sentence-builder': 'brevity-trim',
  'language-context-fit': 'brevity-trim',
  // 5. deal-hunter
  'math-deal-hunter': 'deal-hunter',
  'speed-quick-compare': 'deal-hunter',
  'math-value-ordering': 'deal-hunter',
  // 6. flanker-drift
  'attention-flanker-arrows': 'flanker-drift',
  'attention-sustained-vigilance': 'flanker-drift',
  // 7. mirror-mosaic
  'spatial-mirror-mosaic': 'mirror-mosaic',
  'spatial-fold-match': 'mirror-mosaic',
  // 8. symbol-stream
  'speed-symbol-match': 'symbol-stream',
  'memory-running-order': 'symbol-stream',
  'memory-prospective-cue': 'symbol-stream',
  // 9. fast-math
  'math-fast-math': 'fast-math',
  'math-missing-operator': 'fast-math',
  'math-equation-builder': 'fast-math',
  // 10. color-stroop
  'flexibility-color-stroop': 'color-stroop',
  // 11. reaction-beacon
  'speed-reaction-time': 'reaction-beacon',
  'speed-tap-rush': 'reaction-beacon',
  'speed-order-sweep': 'reaction-beacon',
  // 12. code-cracker
  'logic-code-cracker': 'code-cracker',
  'logic-deduction-table': 'code-cracker',
  'logic-rule-grid': 'code-cracker',
  // 13. mental-rotation
  'spatial-mental-rotation': 'mental-rotation',
  'spatial-coordinate-turn': 'mental-rotation',
  'spatial-grid-nav': 'mental-rotation',
  // 14. odd-one-out
  'attention-odd-one-out': 'odd-one-out',
  'attention-visual-search': 'odd-one-out',
  'attention-symbol-tracker': 'odd-one-out',
  'attention-target-count': 'odd-one-out',
  // 15. word-chain
  'language-word-chain': 'word-chain',
  'language-word-scramble': 'word-chain',
  // 16. number-line
  'math-number-line-estimation': 'number-line',
  'logic-next-sequence': 'number-line',
  'logic-order-path': 'number-line',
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
    case 'flexibility-task-switch':
      return ['1. Read active cue', '2. Sort by ODD / EVEN', '3. Cue flips HI / LO', '4. Adapt immediately!'][s];
    case 'language-sentence-builder':
      return ['1. Scan word tiles', '2. Tap first words', '3. Snap final word', '4. Sentence rebuilt!'][s];
    case 'language-context-fit':
      return ['1. Read blank cue', '2. Pick fitting word', '3. Word locks cleanly', '4. Meaning matched!'][s];
    case 'speed-quick-compare':
      return ['1. Scan both sides', '2. Tap larger value', '3. Judge quick sums', '4. Instant compare!'][s];
    case 'math-value-ordering':
      return ['1. Evaluate cards', '2. Tap smallest first', '3. Climb in order', '4. Sequence sorted!'][s];
    case 'attention-sustained-vigilance':
      return ['1. Tap GO on digits', '2. HOLD on stop cue!', '3. Resume on signal', '4. Stay locked in!'][s];
    case 'spatial-fold-match':
      return ['1. Study both halves', '2. Fold across axis', '3. Merge silhouettes', '4. Fold matched!'][s];
    case 'memory-running-order':
      return ['1. Watch stream flow', '2. Drop oldest item', '3. Hold last 3 items', '4. Recall in order!'][s];
    case 'memory-prospective-cue':
      return ['1. Hold target emblem', '2. Tap SIGNAL on match!', '3. Ignore distractors', '4. Catch the cue!'][s];
    case 'math-missing-operator':
      return ['1. Inspect equation', '2. Tap missing sign', '3. Verify product', '4. Equation solved!'][s];
    case 'math-equation-builder':
      return ['1. Check target sum', '2. Combine tiles', '3. Lock operator', '4. Target reached!'][s];
    case 'speed-tap-rush':
      return ['1. Spot live target', '2. Tap before fade!', '3. Track next pop', '4. Keep streak alive!'][s];
    case 'speed-order-sweep':
      return ['1. Find number 1', '2. Sweep 1 → 2 → 3', '3. Stay fast & clean', '4. Board cleared!'][s];
    case 'logic-deduction-table':
      return ['1. Read clue matrix', '2. Rule out conflicts', '3. Lock deduced cell', '4. Clue solved!'][s];
    case 'logic-rule-grid':
      return ['1. Check row & col', '2. Deduce hidden tile', '3. Place lone symbol', '4. Latin grid valid!'][s];
    case 'spatial-coordinate-turn':
      return ['1. Check heading', '2. Apply relative turn', '3. Track compass shift', '4. Heading locked!'][s];
    case 'spatial-grid-nav':
      return ['1. Start at marker', '2. Follow arrows', '3. Step across grid', '4. Tap final tile!'][s];
    case 'attention-visual-search':
      return ['1. Study cue glyph', '2. Scan the grid', '3. Lock exact match', '4. Target found!'][s];
    case 'attention-symbol-tracker':
      return ['1. Lock glowing orbs', '2. Follow movement', '3. Track as they stop', '4. Pick tracked orbs!'][s];
    case 'attention-target-count':
      return ['1. Note target glyph', '2. Scan & tally fast', '3. Confirm count ×3', '4. Count locked!'][s];
    case 'language-word-scramble':
      return ['1. Read category hint', '2. Spot first letters', '3. Snap tiles in place', '4. Word unscrambled!'][s];
    case 'logic-next-sequence':
      return ['1. Study number gap', '2. Spot ×2 rule', '3. Predict next stone', '4. Sequence solved!'][s];
    case 'logic-order-path':
      return ['1. Read order clues', '2. Place earliest node', '3. Chain remaining', '4. Valid path built!'][s];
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
      return ['1. Hold on amber', '2. Tap emerald GO!', '3. Reset & focus', '4. Lightning reflex!'][s];
    case 'code-cracker':
      return ['1. Place jewel pegs', '2. Read feedback pins', '3. Narrow the cipher', '4. Code cracked!'][s];
    case 'mental-rotation':
      return ['1. Inspect L-block', '2. Rotate 90° in mind', '3. Check silhouette', '4. True match!'][s];
    case 'odd-one-out':
      return ['1. Scan glyph grid', '2. Catch the outlier', '3. Tap target ring', '4. Sharp focus!'][s];
    case 'word-chain':
      return ['1. Check last letter', '2. Link matching word', '3. Extend the chain', '4. Chain linked!'][s];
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
/* 3. prism-sort (flexibility-must-sort, card-sort, task-switch)              */
/* -------------------------------------------------------------------------- */

function PrismSortScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const isTaskSwitch = gameId === 'flexibility-task-switch';
  const isCardSort = gameId === 'flexibility-card-sort';
  const ruleFlipped = step >= 2;
  const targetDir = step === 1 ? -1 : step === 3 ? 1 : 0;
  const slideOffset = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0, targetDir * (modal ? 34 : 18)],
  });

  const ruleLabel = isTaskSwitch
    ? ruleFlipped
      ? 'RULE: HI / LO'
      : 'RULE: ODD / EVEN'
    : ruleFlipped
      ? isCardSort
        ? 'HIDDEN RULE'
        : 'RULE: SHAPE'
      : 'RULE: COLOR';

  const leftBinLabel = isTaskSwitch ? (ruleFlipped ? 'LOW' : 'ODD') : 'LEFT';
  const rightBinLabel = isTaskSwitch ? (ruleFlipped ? 'HIGH' : 'EVEN') : 'RIGHT';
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
          {isTaskSwitch ? (
            <Text
              style={[
                styles.cellNum,
                { color: theme.ink, fontSize: modal ? 18 : 12 },
              ]}
            >
              {ruleFlipped ? '8' : '7'}
            </Text>
          ) : (
            <MiniShapeSvg
              shape={ruleFlipped ? 'triangle' : 'diamond'}
              size={modal ? 24 : 15}
              fill={ruleFlipped ? theme.amber : world.accent}
            />
          )}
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
/* 4. brevity-trim (language-brevity-trim, sentence-builder, context-fit)     */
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

  if (gameId === 'language-sentence-builder') {
    const placedCount = step === 0 ? 0 : step === 1 ? 2 : 3;
    const ordered = ['Stars', 'glow', 'bright'];
    return (
      <View style={[styles.colCenter, { width: '100%', gap: modal ? 11 : 6 }]}>
        <View style={[styles.rowCenter, { gap: modal ? 7 : 4 }]}>
          {ordered.map((word, idx) => {
            const placed = idx < placedCount;
            return (
              <Animated.View
                key={word}
                style={[
                  styles.wordPill,
                  {
                    backgroundColor: placed ? theme.mint : theme.surfaceAlt,
                    borderColor: placed ? theme.mint : theme.border,
                    borderBottomColor: placed ? theme.mintLip : theme.cardLip,
                    paddingHorizontal: modal ? 11 : 6,
                    paddingVertical: modal ? 5 : 3,
                    transform: placed ? [{ scale: popScale }] : undefined,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.wordPillText,
                    { color: placed ? '#FFFFFF' : theme.inkMuted, fontSize: modal ? 12 : 8.5 },
                  ]}
                >
                  {placed ? word : `${idx + 1}.`}
                </Text>
              </Animated.View>
            );
          })}
        </View>
        {step < 3 && (
          <View style={[styles.rowCenter, { gap: modal ? 7 : 4 }]}>
            {['bright', 'Stars', 'glow'].map((word) => {
              const used = ordered.indexOf(word) < placedCount;
              return (
                <View
                  key={word}
                  style={[
                    styles.wordPill,
                    {
                      opacity: used ? 0.3 : 1,
                      backgroundColor: theme.cardGlassStrong,
                      borderColor: theme.border,
                      borderBottomColor: theme.cardLip,
                      paddingHorizontal: modal ? 10 : 6,
                      paddingVertical: modal ? 4 : 2,
                    },
                  ]}
                >
                  <Text style={[styles.wordPillText, { color: theme.ink, fontSize: modal ? 11 : 8 }]}>
                    {word}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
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
/* 5. deal-hunter (math-deal-hunter, speed-quick-compare, value-ordering)     */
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

  const isQuickCompare = gameId === 'speed-quick-compare';
  const showSecondPair = step >= 2;
  const winnerIdx = isQuickCompare ? (showSecondPair ? 0 : 1) : showSecondPair ? 0 : 0;
  const hasWinner = step === 1 || step === 3;

  const leftPrimary = isQuickCompare
    ? showSecondPair
      ? '6 × 4'
      : '14 + 8'
    : showSecondPair
      ? '2 for $9'
      : '$80';
  const leftSub = isQuickCompare ? '' : showSecondPair ? '$4.50 ea' : '-25%';

  const rightPrimary = isQuickCompare
    ? showSecondPair
      ? '19 + 3'
      : '25 − 2'
    : showSecondPair
      ? '$5 each'
      : '$70';
  const rightSub = isQuickCompare ? '' : showSecondPair ? 'Reg' : '-10%';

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
                  {isQuickCompare ? 'BIGGER' : 'BEST'}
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
/* 8. symbol-stream (speed-symbol-match, running-order, prospective-cue)      */
/* -------------------------------------------------------------------------- */

function SymbolStreamScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const slideX = pulse.interpolate({ inputRange: [0, 1], outputRange: [modal ? 16 : 9, 0] });

  if (gameId === 'memory-running-order') {
    const stream: ('circle' | 'triangle' | 'diamond' | 'star')[] = [
      'circle',
      'triangle',
      'diamond',
      'star',
    ];
    const box = modal ? 40 : 24;
    return (
      <View style={[styles.colCenter, { gap: modal ? 10 : 5 }]}>
        <View style={[styles.rowCenter, { gap: modal ? 8 : 4 }]}>
          {stream.map((sh, i) => {
            const dropped = i === 0 && step >= 1;
            const keep = i >= 1 && step >= 1;
            return (
              <View
                key={sh}
                style={[
                  styles.sculptedCell,
                  {
                    width: box,
                    height: box,
                    borderRadius: modal ? 10 : 6,
                    opacity: dropped ? 0.28 : 1,
                    backgroundColor: keep ? theme.mintSoft : theme.cardGlassStrong,
                    borderColor: keep ? theme.mint : theme.border,
                    borderBottomColor: keep ? theme.mintLip : theme.cardLip,
                    borderBottomWidth: modal ? 3 : 2,
                  },
                ]}
              >
                <MiniShapeSvg
                  shape={sh}
                  size={modal ? 20 : 12}
                  fill={keep ? theme.mint : world.accent}
                />
              </View>
            );
          })}
        </View>
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: step >= 1 ? theme.mint : world.accent,
              paddingHorizontal: modal ? 10 : 7,
              paddingVertical: modal ? 4 : 2,
            },
          ]}
        >
          <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 10.5 : 7.5 }]}>
            {step >= 1 ? 'KEEP LAST 3' : 'STREAM'}
          </Text>
        </View>
      </View>
    );
  }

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
/* 9. fast-math (math-fast-math, missing-operator, equation-builder)          */
/* -------------------------------------------------------------------------- */

function FastMathScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const solved = step === 1 || step === 3;
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  const isMissingOp = gameId === 'math-missing-operator';
  const isBuilder = gameId === 'math-equation-builder';

  const equation = isMissingOp
    ? solved
      ? '8 × 4 = 32'
      : '8 ? 4 = 32'
    : isBuilder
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

  const options = isMissingOp
    ? ['+', '−', '×', '÷']
    : isBuilder
      ? ['6', '×', '4']
      : step >= 2
        ? ['36', '42', '48']
        : ['21', '23', '25'];

  const activeOpt = isMissingOp ? '×' : isBuilder ? '×' : step >= 2 ? '42' : '23';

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
/* 11. reaction-beacon (speed-reaction-time, tap-rush, order-sweep)           */
/* -------------------------------------------------------------------------- */

function ReactionBeaconScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  if (gameId === 'speed-order-sweep') {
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

  if (gameId === 'speed-tap-rush') {
    const activeIdx = step % 6;
    const pad = modal ? 38 : 22;
    return (
      <View style={[styles.grid3x2, { width: pad * 3 + (modal ? 18 : 10), gap: modal ? 9 : 5 }]}>
        {Array.from({ length: 6 }).map((_, idx) => {
          const hit = idx === activeIdx;
          return (
            <Animated.View
              key={idx}
              style={[
                styles.sculptedCell,
                {
                  width: pad,
                  height: pad,
                  borderRadius: 99,
                  backgroundColor: hit ? theme.mint : theme.surfaceAlt,
                  borderColor: hit ? '#7CF2CA' : theme.border,
                  borderWidth: hit ? 2 : 1,
                  boxShadow: hit ? `0 0 ${modal ? 14 : 8}px rgba(28, 155, 116, 0.7)` : undefined,
                  transform: hit ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              {hit && (
                <View
                  style={{
                    width: modal ? 12 : 7,
                    height: modal ? 12 : 7,
                    borderRadius: 99,
                    backgroundColor: '#FFFFFF',
                  }}
                />
              )}
            </Animated.View>
          );
        })}
      </View>
    );
  }

  // Default: speed-reaction-time
  const isGo = step === 1 || step === 3;
  const beaconSize = modal ? 68 : 42;
  const msText = step === 3 ? '189ms' : '214ms';

  return (
    <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
      <Animated.View
        style={[
          styles.sculptedCell,
          {
            width: beaconSize,
            height: beaconSize,
            borderRadius: 99,
            backgroundColor: isGo ? theme.mint : theme.amber,
            borderColor: isGo ? '#7CF2CA' : MIRROR_GOLD,
            borderWidth: 2,
            borderBottomColor: isGo ? theme.mintLip : theme.amberLip,
            borderBottomWidth: modal ? 4 : 2.5,
            boxShadow: isGo
              ? `0 0 ${modal ? 22 : 12}px rgba(28, 155, 116, 0.72)`
              : `0 0 ${modal ? 14 : 8}px rgba(212, 126, 30, 0.45)`,
            transform: isGo ? [{ scale: popScale }] : undefined,
          },
        ]}
      >
        <Text style={[styles.badgeText, { color: '#FFFFFF', fontSize: modal ? 15 : 10 }]}>
          {isGo ? 'GO!' : 'WAIT'}
        </Text>
      </Animated.View>

      <View style={{ gap: modal ? 4 : 2 }}>
        <Text
          style={[
            styles.monoStrong,
            {
              color: isGo ? theme.mintText : theme.inkSecondary,
              fontSize: modal ? 18 : 11.5,
            },
          ]}
        >
          {isGo ? `GO! · ${msText}` : 'HOLD STEADY'}
        </Text>
        {modal && (
          <Text style={[styles.subHint, { color: theme.inkMuted }]}>
            {isGo ? 'Instant tap!' : 'Wait for emerald'}
          </Text>
        )}
      </View>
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
/* 13. mental-rotation (mental-rotation, coordinate-turn, grid-nav)           */
/* -------------------------------------------------------------------------- */

function MentalRotationScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const rotAnim = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: step === 0 ? ['0deg', '0deg'] : ['0deg', '90deg'],
  });

  if (gameId === 'spatial-coordinate-turn') {
    const compassSize = modal ? 72 : 44;
    const heading = step >= 1 ? 'E' : 'N';
    return (
      <View style={[styles.rowCenter, { gap: modal ? 16 : 10 }]}>
        <View
          style={[
            styles.sculptedCell,
            {
              width: compassSize,
              height: compassSize,
              borderRadius: 99,
              backgroundColor: theme.cardGlassStrong,
              borderColor: step >= 1 ? theme.mint : world.accent,
              borderWidth: 2,
            },
          ]}
        >
          <Animated.View style={{ transform: [{ rotate: rotAnim }] }}>
            <Svg width={modal ? 32 : 20} height={modal ? 32 : 20} viewBox="0 0 24 24">
              <Polygon
                points="12,2 18,19 12,15 6,19"
                fill={step >= 1 ? theme.mint : world.accent}
              />
            </Svg>
          </Animated.View>
        </View>
        <View style={{ gap: modal ? 6 : 3 }}>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: hexAlpha(world.accent, 0.16),
                paddingHorizontal: modal ? 10 : 6,
                paddingVertical: modal ? 4 : 2,
              },
            ]}
          >
            <Text style={[styles.badgeText, { color: world.accent, fontSize: modal ? 10.5 : 8 }]}>
              TURN R 90°
            </Text>
          </View>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: step >= 1 ? theme.mint : theme.surfaceAlt,
                paddingHorizontal: modal ? 10 : 6,
                paddingVertical: modal ? 4 : 2,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: step >= 1 ? '#FFFFFF' : theme.inkSecondary, fontSize: modal ? 11 : 8 },
              ]}
            >
              FACING {heading}
            </Text>
          </View>
        </View>
      </View>
    );
  }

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
/* 14. odd-one-out (odd-one-out, visual-search, symbol-tracker, target-count) */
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

  const isTargetCount = gameId === 'attention-target-count';
  const isVisualSearch = gameId === 'attention-visual-search';
  const cell = modal ? 31 : 19;
  const gap = modal ? 6 : 4;
  const outlierIdx = 5;
  const countMatches = [0, 4, 7];
  const locked = step >= 1;

  return (
    <View style={[styles.rowCenter, { gap: modal ? 16 : 9 }]}>
      <View style={[styles.grid3x3, { width: cell * 3 + gap * 2, gap }]}>
        {Array.from({ length: 9 }).map((_, idx) => {
          const isSpecial = isTargetCount
            ? countMatches.includes(idx)
            : idx === outlierIdx;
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
                shape={
                  isSpecial
                    ? isTargetCount
                      ? 'star'
                      : isVisualSearch
                        ? 'triangle'
                        : 'circle'
                    : 'diamond'
                }
                size={modal ? 16 : 10}
                fill={highlight ? (isTargetCount ? theme.mint : MIRROR_GOLD) : world.accent}
              />
            </Animated.View>
          );
        })}
      </View>

      <View
        style={[
          styles.badgePill,
          {
            backgroundColor: locked
              ? isTargetCount
                ? theme.mint
                : MIRROR_GOLD
              : theme.surfaceAlt,
            paddingHorizontal: modal ? 10 : 6,
            paddingVertical: modal ? 5 : 3,
          },
        ]}
      >
        <Text
          style={[
            styles.badgeText,
            {
              color: locked ? (isTargetCount ? '#FFFFFF' : '#2B1F06') : theme.inkSecondary,
              fontSize: modal ? 11 : 8,
            },
          ]}
        >
          {isTargetCount ? '×3' : isVisualSearch ? 'FOUND' : 'ODD!'}
        </Text>
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 15. word-chain (language-word-chain, language-word-scramble)               */
/* -------------------------------------------------------------------------- */

function WordChainScene({ gameId, step, modal, theme, world, pulse }: SceneProps) {
  const popScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  if (gameId === 'language-word-scramble') {
    const solved = step >= 1;
    const letters = solved ? ['R', 'A', 'I', 'N'] : ['I', 'N', 'R', 'A'];
    const box = modal ? 38 : 24;
    return (
      <View style={[styles.colCenter, { gap: modal ? 10 : 5 }]}>
        <View
          style={[
            styles.badgePill,
            {
              backgroundColor: hexAlpha(world.accent, 0.16),
              paddingHorizontal: modal ? 10 : 7,
              paddingVertical: modal ? 3.5 : 2,
            },
          ]}
        >
          <Text style={[styles.badgeText, { color: world.accent, fontSize: modal ? 10 : 7.5 }]}>
            CLUE: WEATHER
          </Text>
        </View>
        <View style={[styles.rowCenter, { gap: modal ? 7 : 4 }]}>
          {letters.map((ch, idx) => (
            <Animated.View
              key={`${ch}-${idx}`}
              style={[
                styles.sculptedCell,
                {
                  width: box,
                  height: box,
                  borderRadius: modal ? 10 : 6,
                  backgroundColor: solved ? theme.mint : theme.cardGlassStrong,
                  borderColor: solved ? theme.mint : theme.border,
                  borderBottomColor: solved ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  transform: solved ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              <Text
                style={[
                  styles.monoStrong,
                  { color: solved ? '#FFFFFF' : theme.ink, fontSize: modal ? 16 : 11 },
                ]}
              >
                {ch}
              </Text>
            </Animated.View>
          ))}
        </View>
      </View>
    );
  }

  // Default: language-word-chain
  const links = ['SUN', 'NET', 'TOP'];
  const linkedCount = step === 0 ? 1 : step === 1 ? 2 : 3;

  return (
    <View style={[styles.rowCenter, { gap: modal ? 7 : 4 }]}>
      {links.map((word, idx) => {
        const active = idx < linkedCount;
        return (
          <React.Fragment key={word}>
            <Animated.View
              style={[
                styles.wordPill,
                {
                  backgroundColor: active ? theme.mint : theme.cardGlassStrong,
                  borderColor: active ? theme.mint : theme.border,
                  borderBottomColor: active ? theme.mintLip : theme.cardLip,
                  borderBottomWidth: modal ? 3 : 2,
                  paddingHorizontal: modal ? 12 : 7,
                  paddingVertical: modal ? 8 : 4.5,
                  transform: active ? [{ scale: popScale }] : undefined,
                },
              ]}
            >
              <Text
                style={[
                  styles.monoStrong,
                  { color: active ? '#FFFFFF' : theme.ink, fontSize: modal ? 14 : 9.5 },
                ]}
              >
                {word}
              </Text>
            </Animated.View>
            {idx < links.length - 1 && (
              <Text style={[styles.badgeText, { color: theme.mint, fontSize: modal ? 14 : 9 }]}>
                →
              </Text>
            )}
          </React.Fragment>
        );
      })}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* 16. number-line (number-line-estimation, next-sequence, order-path)        */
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

  if (gameId === 'logic-order-path') {
    const placed = step === 0 ? 1 : step === 1 ? 2 : 3;
    const nodes = ['A', 'B', 'C'];
    const box = modal ? 38 : 24;
    return (
      <View style={[styles.colCenter, { gap: modal ? 10 : 5 }]}>
        <Text
          style={[
            styles.badgeText,
            { color: world.accent, fontSize: modal ? 11 : 8 },
          ]}
        >
          CLUE: A {'<'} B {'<'} C
        </Text>
        <View style={[styles.rowCenter, { gap: modal ? 8 : 5 }]}>
          {nodes.map((n, i) => {
            const active = i < placed;
            return (
              <React.Fragment key={n}>
                <Animated.View
                  style={[
                    styles.sculptedCell,
                    {
                      width: box,
                      height: box,
                      borderRadius: modal ? 10 : 6,
                      backgroundColor: active ? theme.mint : theme.surfaceAlt,
                      borderColor: active ? theme.mint : theme.border,
                      borderBottomColor: active ? theme.mintLip : theme.cardLip,
                      borderBottomWidth: modal ? 3 : 2,
                      transform: active ? [{ scale: popScale }] : undefined,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.monoStrong,
                      { color: active ? '#FFFFFF' : theme.inkMuted, fontSize: modal ? 15 : 10 },
                    ]}
                  >
                    {active ? n : '?'}
                  </Text>
                </Animated.View>
                {i < nodes.length - 1 && (
                  <Text style={[styles.badgeText, { color: theme.inkMuted, fontSize: modal ? 12 : 8 }]}>
                    →
                  </Text>
                )}
              </React.Fragment>
            );
          })}
        </View>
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
    case 'word-chain':
      return <WordChainScene {...props} />;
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
  const settingsCtx = useOptionalSettings();
  const reduceMotion = settingsCtx?.reduceAnimationsOverride === true;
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
  grid3x2: {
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
