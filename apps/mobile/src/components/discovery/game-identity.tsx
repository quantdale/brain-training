/**
 * Catalog-wide game identity language.
 *
 * The library has one identity vocabulary for all games: a small family
 * motif, a mechanic verb, and one sentence that tells a player what they do.
 * This is deliberately presentation-only. Stable game ids, registry metadata,
 * scoring, and session records remain owned by the SDK and game modules.
 */

import { StyleSheet, View } from 'react-native';

import type { GameDefinition } from '@/sdk';
import { Radii, Spacing } from '@/theme/tokens';
import { GameCoverArtwork } from './game-cover-artwork';

/** The eight mechanic families used by the catalog-wide identity system. */
export type GameIdentityFamily =
  | 'attention-visual-search'
  | 'memory-recall'
  | 'speed-reaction'
  | 'math-structured-input'
  | 'language-association-context'
  | 'logic-deduction'
  | 'flexibility-rule-switching'
  | 'spatial-transformation';

/** Internal motif shape; the shape is decorative and never replaces text. */
export type IdentityMotif =
  | 'search'
  | 'recall'
  | 'reaction'
  | 'input'
  | 'association'
  | 'deduction'
  | 'switching'
  | 'transformation';

export interface GameIdentity {
  readonly family: GameIdentityFamily;
  readonly motif: IdentityMotif;
  /** A short imperative that can lead a card or detail screen. */
  readonly verb: string;
  /** One concise sentence describing the player interaction. */
  readonly interaction: string;
}

export const IDENTITY_FAMILY_LABELS: Readonly<Record<GameIdentityFamily, string>> = {
  'attention-visual-search': 'Visual search',
  'memory-recall': 'Recall',
  'speed-reaction': 'Reaction',
  'math-structured-input': 'Structured input',
  'language-association-context': 'Association & context',
  'logic-deduction': 'Deduction',
  'flexibility-rule-switching': 'Rule switching',
  'spatial-transformation': 'Transformation',
};

const FAMILY_MOTIFS: Readonly<Record<GameIdentityFamily, IdentityMotif>> = {
  'attention-visual-search': 'search',
  'memory-recall': 'recall',
  'speed-reaction': 'reaction',
  'math-structured-input': 'input',
  'language-association-context': 'association',
  'logic-deduction': 'deduction',
  'flexibility-rule-switching': 'switching',
  'spatial-transformation': 'transformation',
};

/**
 * Stable presentational metadata for every generated catalog id.
 *
 * Keep this map keyed by ids rather than names: names are player-facing copy
 * and can be localized later, while ids are the catalog's durable identity.
 */
export const GAME_IDENTITIES = {
  'attention-sustained-vigilance': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Watch',
    interaction: 'Watch the stream and respond to signals while holding on the stop cue.',
  },
  'attention-symbol-tracker': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Track',
    interaction: 'Track the named symbols as the board scrambles, then pick them out.',
  },
  'attention-visual-search': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Find',
    interaction: 'Find the matching target or odd glyph and tap it before the clock runs out.',
  },

  memory: {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Repeat',
    interaction: 'Watch the tiles light up, then repeat the sequence from memory.',
  },
  'memory-grid-recall': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Rebuild',
    interaction: 'Study the highlighted cells, then rebuild the hidden pattern.',
  },
  'memory-pair-recall': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Pair',
    interaction: "Learn each shape's partner, then recall the matching partner from a cue.",
  },
  'memory-prospective-cue': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Remember',
    interaction: 'Remember your signal symbols, then tap SIGNAL when one appears.',
  },

  'speed-order-sweep': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Sweep',
    interaction: 'Sweep the numbers from smallest to largest before the timer drains.',
  },

  'math-equation-builder': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Build',
    interaction: 'Build an equation from the given numbers and operators to reach the target.',
  },
  'math-fast-math': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Solve',
    interaction: 'Solve each arithmetic problem against the clock.',
  },
  'math-number-line-estimation': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Estimate',
    interaction: 'Estimate where the value belongs on the number line, then tap your best spot.',
  },
  'math-value-ordering': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Order',
    interaction: 'Order the values from smallest to largest before time runs out.',
  },

  'language-context-fit': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Connect',
    interaction: 'Connect the sentence to the word that fits its context.',
  },

  'logic-code-cracker': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Deduce',
    interaction: 'Deduce the hidden color code from feedback on each guess.',
  },
  'logic-deduction-table': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Infer',
    interaction: 'Infer the requested value by chaining clues in the table.',
  },
  'logic-next-sequence': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Predict',
    interaction: 'Predict the next term by spotting the sequence pattern.',
  },
  'logic-rule-grid': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Solve',
    interaction: 'Solve the hidden grid cell by chaining row and column constraints.',
  },

  'flexibility-card-sort': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Sort',
    interaction: 'Sort each card by the active rule as the rule keeps changing.',
  },
  'flexibility-color-stroop': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Switch',
    interaction: 'Switch between ink and word rules while naming the ink color.',
  },

  'spatial-fold-match': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Fold',
    interaction: 'Fold the grid mentally and choose the result of the merge.',
  },
  'spatial-grid-nav': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Navigate',
    interaction: "Follow the move and turn commands to find the marker's final cell.",
  },
  'spatial-mental-rotation': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Rotate',
    interaction: 'Rotate the candidate mentally and decide whether it matches.',
  },
  'spatial-mirror-mosaic': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Mirror',
    interaction: 'Reflect the illuminated pattern across the golden mirror axis to complete the mosaic.',
  },
  'flexibility-must-sort': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Sort',
    interaction: 'Sort each incoming prism relic left or right as the Aurora Rule shifts.',
  },
  'language-brevity-trim': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Trim',
    interaction: 'Tap redundant filler words out of each sentence to sharpen the prose.',
  },
  'math-deal-hunter': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Compare',
    interaction: 'Compare discounts, bundles, and price tags at a glance to pick the better deal.',
  },
  'memory-nback-pulse': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Echo',
    interaction: 'Track the lantern sequence and decide if each pulse matches N steps back.',
  },
  'logic-word-connections': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Connect',
    interaction: 'Group the tiles into hidden sets of four linked concepts while dodging red herrings.',
  },
  'speed-symbol-match': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Match',
    interaction: 'Judge at lightning speed whether each reef emblem matches the previous one.',
  },
  'attention-flanker-arrows': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Aim',
    interaction: 'Tap the direction of the center sky-glider while ignoring distracting flankers.',
  },
  'memory-digit-span': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Key',
    interaction: 'Memorize each flashing digit span, then key it back forward or in reverse.',
  },
  'memory-card-flip': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Uncover',
    interaction: 'Preview the courtyard lantern tiles, then uncover matching pairs in minimum flips.',
  },
  'attention-dual-signal': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Monitor',
    interaction: 'Monitor a shape beacon and a number dial at once to judge if both match.',
  },
  'attention-trail-connect': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Connect',
    interaction: 'Connect scattered starlight nodes in ascending or alternating number-letter order.',
  },
  'speed-parity-dash': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Classify',
    interaction: 'Classify surging numbers and quick expressions as Odd or Even at top speed.',
  },
  'speed-arrow-reflex': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Steer',
    interaction: 'Tap each arrow heading on calm rings, or turn 90 degrees clockwise on eddy rings.',
  },
  'math-fraction-compare': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Weigh',
    interaction: 'Weigh fractions, percentages, and decimals to pick the greater side or Equal.',
  },
  'math-make-sum': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Forge',
    interaction: 'Select numbered ingots on the grid whose values sum to the furnace target.',
  },
  'language-synonym-snap': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Match',
    interaction: 'Pick the closest synonym or exact opposite of each scroll headword before time fades.',
  },
  'language-analogy-bridge': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Bridge',
    interaction: 'Spot the hidden relationship between paired words to complete each verbal analogy.',
  },
  'logic-balance-scale': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Balance',
    interaction: 'Deduce each foundry gem weight from balanced equations to solve the target value.',
  },
  'logic-truth-knights': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Judge',
    interaction: 'Analyze statements from Truth-Tellers and Tricksters to deduce who speaks the truth.',
  },
  'flexibility-number-letter': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Shift',
    interaction: 'Judge letters in the top row and numbers in the bottom row as pairs hop across quadrants.',
  },
  'flexibility-simon-arrow': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Resist',
    interaction: 'Tap arrow direction on ARROW rounds or shelf position on SIDE rounds as rules flip.',
  },
  'spatial-cube-net': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Fold',
    interaction: 'Fold each unfolded cube net mentally and pick the face opposite the golden star.',
  },
  'spatial-block-count': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Count',
    interaction: 'Count every cube in each isometric stack, including hidden supporting base blocks.',
  },
  'memory-word-list': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Recall',
    interaction: 'Memorize the scroll word list, then spot every remembered word while dodging lures.',
  },
  'memory-missing-item': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Spot',
    interaction: 'Study the courtyard relics, then identify which relic vanished after the curtain lifts.',
  },
  'memory-color-chord': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Echo',
    interaction: 'Watch and listen to the lantern chime pads, then repeat the growing melody in order.',
  },
  'memory-path-trace': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Trace',
    interaction: 'Memorize the glowing safe path across the hidden briars, then trace it step by step.',
  },
  'attention-letter-cancel': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Sweep',
    interaction: 'Scan the glyph grid and cancel every target letter while leaving decoys untouched.',
  },
  'attention-rapid-count': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Count',
    interaction: 'Subitize the briefly flashed starfield and choose the exact target glyph count.',
  },
  'attention-spot-diff': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Compare',
    interaction: 'Inspect twin geometric murals and tap the exact cells where the bottom mural differs.',
  },
  'attention-focus-filter': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Filter',
    interaction: 'Focus on the giant outer shape or tiny inner glyphs while blocking out the competing layer.',
  },
  'speed-pair-snap': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Verify',
    interaction: 'Verify side-by-side reef codes at top speed and judge if they are identical or altered.',
  },
  'speed-high-low': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Judge',
    interaction: 'Chain lightning-fast Higher or Lower judgments against the previous tide card.',
  },
  'speed-mirror-tap': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Strike',
    interaction: 'Tap the glowing reef lane or press both lanes together on double-pearl signals.',
  },
  'speed-category-dash': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Sort',
    interaction: 'Classify flashing nouns into the matching semantic bucket before the sprint clock runs dry.',
  },
  'math-percent-tip': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Compute',
    interaction: 'Calculate percentages, tips, discounts, and even splits on exact café receipts.',
  },
  'math-clock-delta': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Shift',
    interaction: 'Read the brass analog clock and add or subtract time intervals to pick the target time.',
  },
  'math-factor-craft': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Factor',
    interaction: 'Select two gear numbers whose product hits the target while obeying prime or pair rules.',
  },
  'math-unit-convert': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Convert',
    interaction: 'Convert exact length, mass, volume, time, and speed measurements across units.',
  },
  'language-odd-word': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Eliminate',
    interaction: 'Spot the semantic intruder among four words that breaks the hidden bond shared by three.',
  },
  'language-root-craft': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Decode',
    interaction: 'Decode classical Latin and Greek roots to match the exact meaning or derived word.',
  },
  'language-grammar-polish': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Polish',
    interaction: 'Choose the cleanest grammatical phrase to fix agreement, tense, and usage flaws.',
  },
  'language-idiom-sense': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Interpret',
    interaction: 'Interpret figurative idioms and proverbs cleanly without falling for literal decoys.',
  },
  'logic-venn-probe': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Classify',
    interaction: 'Place values into the exact Venn ring region or pick the sole candidate that fits a shaded zone.',
  },
  'logic-syllogism-check': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Verify',
    interaction: 'Test whether a formal conclusion follows necessarily from two logical premises.',
  },
  'logic-matrix-pattern': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Complete',
    interaction: 'Deduce the missing ninth glyph in a 3×3 Raven matrix by tracking row and column rules.',
  },
  'logic-circuit-switch': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Wire',
    interaction: 'Trace logic gates and flip input switches until the circuit output bulb illuminates.',
  },
  'flexibility-size-value': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Compare',
    interaction: 'Pick the larger number or larger printed size as the rule flips between VALUE and SIZE.',
  },
  'flexibility-sign-swap': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Remap',
    interaction: 'Evaluate arithmetic under a swapped operator rule that remaps + and − mid-session.',
  },
  'flexibility-mirror-keys': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Invert',
    interaction: 'Tap the orb side on SAME rounds or the opposite side on OPPOSITE rounds as polarity flips.',
  },
  'flexibility-category-shift': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Switch',
    interaction: 'Judge whether two relic cards match on shape, count, or fill as the active facet shifts.',
  },
  'spatial-tangram-fit': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Fit',
    interaction: 'Rotate polyomino pieces mentally to pick the sole tile that seals the stone cavity.',
  },
  'spatial-shadow-cast': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Project',
    interaction: 'Project a 3D isometric voxel sculpture onto its top, front, or side silhouette shadow.',
  },
  'spatial-angle-match': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Measure',
    interaction: 'Estimate uncalibrated compass wedge angles or match an identical rotated wedge.',
  },
  'spatial-path-mirror': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Reflect',
    interaction: 'Reflect a directed constellation path across a vertical, horizontal, or diagonal mirror.',
  },
  'memory-spatial-order': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Order',
    interaction: 'Memorize numbered lantern positions all at once, then tap them in ascending order after they mask.',
  },
  'memory-story-facts': {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Recall',
    interaction: 'Study structured travel chronicle facts, then match each traveler to their city, relic, or vessel.',
  },
  'attention-change-flicker': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Spot',
    interaction: 'Watch alternating mosaic frames separated by a brief flicker mask and tap the sole changing tile.',
  },
  'attention-number-hunt': {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Find',
    interaction: 'Scan a crowded code board to find and tap the lone identical duplicate pair while dodging transposed lures.',
  },
  'speed-color-match-fast': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Match',
    interaction: 'Judge at sprint speed whether each glowing reef swatch matches the neutral color label below it.',
  },
  'speed-vowel-sprint': {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'Classify',
    interaction: 'Classify surging letters as Vowel or Consonant and rapid words as real English or pseudowords.',
  },
  'math-ratio-mix': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Scale',
    interaction: 'Scale two-part, total-batch, and three-part potion recipes to compute the exact ingredient drop count.',
  },
  'math-median-mean': {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Compute',
    interaction: 'Compute the exact Mean, Median, or Range of numbered brass stones while avoiding statistical trap lures.',
  },
  'language-compound-forge': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Bridge',
    interaction: 'Find the single linking word that forms a familiar compound or phrase with all three clue words.',
  },
  'language-prefix-sense': {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Transform',
    interaction: 'Attach the exact prefix or suffix to transform each base word into the requested meaning or form.',
  },
  'logic-set-trio': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Complete',
    interaction: 'Inspect two sculpted prism cards and choose the unique third card that completes a valid SET.',
  },
  'logic-rank-order': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Rank',
    interaction: 'Chain comparative height, speed, and adjacency clues to deduce the unique order and target rank.',
  },
  'flexibility-odd-even-rule': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Switch',
    interaction: 'Switch between Less/Greater than 50 and Odd/Even rules on shared dual-labeled paddles.',
  },
  'flexibility-go-reverse': {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Reverse',
    interaction: 'Tap stepping stones Low-to-High or High-to-Low as the active direction cue flips unpredictably.',
  },
  'spatial-compass-turn': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Turn',
    interaction: 'Apply chained clockwise and counterclockwise turns from a starting compass heading to find the final bearing.',
  },
  'spatial-slice-view': {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Slice',
    interaction: 'Inspect a glowing cutting plane slicing a 3D geometric solid and choose the exact 2D cross section.',
  },
} as const satisfies Readonly<Record<string, GameIdentity>>;

const FALLBACK_BY_CATEGORY: Readonly<Record<string, GameIdentity>> = {
  Memory: {
    family: 'memory-recall',
    motif: 'recall',
    verb: 'Recall',
    interaction: 'Remember the pattern, then reproduce what you saw.',
  },
  Attention: {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Focus',
    interaction: 'Scan the challenge and select the target before time runs out.',
  },
  Speed: {
    family: 'speed-reaction',
    motif: 'reaction',
    verb: 'React',
    interaction: 'Make the right decision quickly while the clock is running.',
  },
  Math: {
    family: 'math-structured-input',
    motif: 'input',
    verb: 'Solve',
    interaction: 'Work through the structured problem and enter the right answer.',
  },
  Language: {
    family: 'language-association-context',
    motif: 'association',
    verb: 'Connect',
    interaction: 'Connect the prompt to the word or phrase that fits.',
  },
  'Logic & Problem Solving': {
    family: 'logic-deduction',
    motif: 'deduction',
    verb: 'Deduce',
    interaction: 'Use the clues to work out the one correct answer.',
  },
  Flexibility: {
    family: 'flexibility-rule-switching',
    motif: 'switching',
    verb: 'Switch',
    interaction: 'Adapt your response as the active rule changes.',
  },
  Spatial: {
    family: 'spatial-transformation',
    motif: 'transformation',
    verb: 'Transform',
    interaction: 'Change the view mentally, then choose the matching result.',
  },
};

export type GameIdentitySource = Pick<
  GameDefinition,
  'id' | 'name' | 'primaryCategory' | 'description'
>;

/** Resolve stable identity metadata with a category-safe fallback for fixtures. */
export function getGameIdentity(game: GameIdentitySource): GameIdentity {
  const identity = (GAME_IDENTITIES as Readonly<Record<string, GameIdentity>>)[game.id];
  if (identity) {
    return identity;
  }

  const fallback = FALLBACK_BY_CATEGORY[game.primaryCategory];
  if (fallback) {
    return game.description ? { ...fallback, interaction: game.description } : fallback;
  }

  return {
    family: 'attention-visual-search',
    motif: 'search',
    verb: 'Play',
    interaction: game.description ?? 'Scan the challenge and choose your answer.',
  };
}

export interface IdentityMarkProps {
  family: GameIdentityFamily;
  size?: number;
  color?: string;
  testID?: string;
}

interface MotifProps {
  motif: IdentityMotif;
  color: string;
  size: number;
}

/** Decorative, code-native family motif. Text beside it remains authoritative. */
function Motif({ motif, color, size }: MotifProps) {
  const stroke = Math.max(1.5, Math.round(size * 0.08));
  const dot = Math.max(3, Math.round(size * 0.18));
  const bar = Math.max(2, Math.round(size * 0.12));

  switch (motif) {
    case 'search':
      return (
        <View style={styles.motifCenter}>
          <View
            style={[
              styles.searchLens,
              {
                width: size * 0.38,
                height: size * 0.38,
                borderRadius: size * 0.19,
                borderWidth: stroke,
                borderColor: color,
              },
            ]}
          />
          <View
            style={[
              styles.searchHandle,
              {
                width: size * 0.28,
                height: stroke,
                backgroundColor: color,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
        </View>
      );
    case 'recall':
      return (
        <View style={styles.motifCenter}>
          <View style={[styles.recallBar, { width: size * 0.46, height: bar, backgroundColor: color }]} />
          <View style={[styles.recallBar, { width: size * 0.34, height: bar, backgroundColor: color }]} />
          <View style={[styles.recallBar, { width: size * 0.22, height: bar, backgroundColor: color }]} />
        </View>
      );
    case 'reaction':
      return (
        <View style={styles.reactionRow}>
          <View style={[styles.reactionBar, { width: bar, height: size * 0.25, backgroundColor: color }]} />
          <View style={[styles.reactionBar, { width: bar, height: size * 0.55, backgroundColor: color }]} />
          <View style={[styles.reactionBar, { width: bar, height: size * 0.8, backgroundColor: color }]} />
          <View style={[styles.reactionBar, { width: bar, height: size * 0.4, backgroundColor: color }]} />
        </View>
      );
    case 'input':
      return (
        <View style={styles.keypad}>
          {[0, 1, 2, 3].map((key) => (
            <View
              key={key}
              style={[styles.key, { width: dot, height: dot, borderRadius: dot * 0.3, backgroundColor: color }]}
            />
          ))}
        </View>
      );
    case 'association':
      return (
        <View style={styles.associationRow}>
          <View style={[styles.node, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]} />
          <View style={[styles.connector, { height: stroke, backgroundColor: color }]} />
          <View style={[styles.node, { width: dot * 1.25, height: dot * 1.25, borderRadius: dot, backgroundColor: color }]} />
          <View style={[styles.connector, { height: stroke, backgroundColor: color }]} />
          <View style={[styles.node, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]} />
        </View>
      );
    case 'deduction':
      return (
        <View style={styles.deductionTree}>
          <View style={[styles.node, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]} />
          <View style={[styles.treeBranch, { width: size * 0.48, height: stroke, backgroundColor: color }]} />
          <View style={styles.treeLeaves}>
            <View style={[styles.node, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]} />
            <View style={[styles.node, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }]} />
          </View>
        </View>
      );
    case 'switching':
      return (
        <View style={styles.switchingRows}>
          <View style={styles.switchingRow}>
            <View style={[styles.switchBar, { width: size * 0.38, height: stroke, backgroundColor: color }]} />
            <View style={[styles.chevron, { width: size * 0.18, height: size * 0.18, borderTopWidth: stroke, borderRightWidth: stroke, borderColor: color, transform: [{ rotate: '45deg' }] }]} />
          </View>
          <View style={styles.switchingRow}>
            <View style={[styles.chevron, { width: size * 0.18, height: size * 0.18, borderBottomWidth: stroke, borderLeftWidth: stroke, borderColor: color, transform: [{ rotate: '45deg' }] }]} />
            <View style={[styles.switchBar, { width: size * 0.38, height: stroke, backgroundColor: color }]} />
          </View>
        </View>
      );
    case 'transformation':
      return (
        <View style={styles.motifCenter}>
          <View
            style={[
              styles.transformOuter,
              {
                width: size * 0.58,
                height: size * 0.58,
                borderWidth: stroke,
                borderColor: color,
                transform: [{ rotate: '45deg' }],
              },
            ]}
          />
          <View style={[styles.transformInner, { width: size * 0.2, height: size * 0.2, backgroundColor: color }]} />
        </View>
      );
  }
}

/**
 * A compact, decorative identity mark shared by cards and detail surfaces.
 * It is intentionally not accessible on its own: the adjacent family label,
 * verb, and interaction sentence provide the semantic channel.
 */
export function IdentityMark({ family, size = 36, color = '#1D4ED8', testID }: IdentityMarkProps) {
  const motif = FAMILY_MOTIFS[family];
  const radius = size <= 36 ? Radii.small : Radii.medium;

  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.mark, { width: size, height: size, borderRadius: radius, borderColor: color }]}>
      <Motif motif={motif} color={color} size={size} />
    </View>
  );
}

/** Size presets for the code-native world illustration. */
export type GameWorldArtSize = 'card' | 'hero' | 'stage' | 'thumbnail';

export interface GameWorldArtProps {
  /** Game metadata only; no game logic or registry mutation is involved. */
  game: GameIdentitySource;
  size?: GameWorldArtSize;
  testID?: string;
}

/** Same per-game identity in every presentation surface; no domain substitution. */
export function GameWorldArt({ game, size = 'card', testID }: GameWorldArtProps) {
  const height = size === 'thumbnail' ? 64 : size === 'stage' ? 180 : size === 'hero' ? 120 : 112;
  return <GameCoverArtwork gameId={game.id} height={height} testID={testID} />;
}

const styles = StyleSheet.create({
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    backgroundColor: 'transparent',
  },
  motifCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchLens: {
    position: 'absolute',
  },
  searchHandle: {
    position: 'absolute',
    left: 2,
    top: 9,
    borderRadius: Radii.pill,
  },
  recallBar: {
    borderRadius: Radii.pill,
    marginVertical: Spacing.half,
  },
  reactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  reactionBar: {
    borderRadius: Radii.pill,
  },
  keypad: {
    width: 18,
    height: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  key: {},
  associationRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  node: {},
  connector: {
    width: 5,
  },
  deductionTree: {
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  treeBranch: {
    transform: [{ rotate: '90deg' }],
    marginVertical: 2,
  },
  treeLeaves: {
    width: 22,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  switchingRows: {
    gap: 3,
  },
  switchingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  switchBar: {
    borderRadius: Radii.pill,
  },
  chevron: {
    borderRadius: 1,
  },
  transformOuter: {
    position: 'absolute',
    borderRadius: Radii.extraSmall,
  },
  transformInner: {
    borderRadius: Radii.extraSmall,
  },
  boardStillCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
