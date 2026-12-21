/**
 * GENERATED FILE — do not edit by hand. Regenerate with:
 *   node scripts/generate-game-registry.mjs
 *
 * Sources: game.json files under apps/mobile/src/games/<id>/.
 * Generator version: 1. Deterministic output.
 */
import type { ComponentType } from 'react';
import type { GameDefinition, GameScreenProps } from '@/sdk';

export const registry: readonly GameDefinition[] = [
  {
    id: "attention-flanker-arrows",
    name: "Beacon Drift",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Speed",
    "Flexibility"
  ],
    description: "Lock onto the center sky-glider in a shifting flock and tap the direction it points while ignoring distracting flankers.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "attention-odd-one-out",
    name: "Odd One Out",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Speed"
  ],
    description: "Every board hides exactly one odd item — find it and tap it before the timer runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "attention-sustained-vigilance",
    name: "Signal Watch",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Speed"
  ],
    description: "Numbers stream by one at a time — tap GO on every number, but hold your response when the stop number appears. Stay sharp; it speeds up.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "attention-symbol-tracker",
    name: "Symbol Tracker",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Memory"
  ],
    description: "Track the highlighted orbs as they move across the arena, then pick them out when they stop.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "attention-target-count",
    name: "Target Count",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Speed"
  ],
    description: "A grid briefly shows a mix of symbols. Quickly count how many of the highlighted target symbol appear, then pick the right number. Trains selective attention and numerosity under time pressure.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "attention-visual-search",
    name: "Visual Search",
    primaryCategory: "Attention",
    secondaryDomains: [
    "Speed"
  ],
    description: "Match the target cue card's shape and pattern in the grid — fast, before the clock runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "flexibility-card-sort",
    name: "Card Sort",
    primaryCategory: "Flexibility",
    secondaryDomains: [
    "Attention"
  ],
    description: "Match cards by the active rule — the rule keeps switching, so stay flexible. Some stretches hide the rule entirely: infer it from which sorts keep or reject.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "flexibility-color-stroop",
    name: "Color Stroop",
    primaryCategory: "Flexibility",
    secondaryDomains: [
    "Attention",
    "Speed"
  ],
    description: "Identify the ink color of color words, tracking rule flips between 'ink' and 'word' modes.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "flexibility-must-sort",
    name: "Prism Sort",
    primaryCategory: "Flexibility",
    secondaryDomains: [
    "Speed",
    "Attention"
  ],
    description: "Sort incoming prism relics into the left or right sanctuary — and adapt instantly whenever the Aurora Rule flips.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "flexibility-task-switch",
    name: "Task Switch",
    primaryCategory: "Flexibility",
    secondaryDomains: [
    "Attention"
  ],
    description: "Alternate between micro-tasks using the cue. Switching tasks is the challenge — accuracy and switch cost matter more than speed.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "language-brevity-trim",
    name: "Brevity Trim",
    primaryCategory: "Language",
    secondaryDomains: [
    "Attention"
  ],
    description: "Tap out redundant filler words to sharpen each sentence into crisp, clear prose before time runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: "1.0.0",
    hasTutorial: true,
  },
  {
    id: "language-context-fit",
    name: "Context Fit",
    primaryCategory: "Language",
    description: "Read a short sentence with a blank and pick the one word that fits the context best.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.1.0",
    contentVersion: "2.2.0",
    hasTutorial: true,
  },
  {
    id: "language-sentence-builder",
    name: "Sentence Builder",
    primaryCategory: "Language",
    secondaryDomains: [
    "Attention",
    "Speed"
  ],
    description: "Rebuild scrambled sentences by tapping words in the correct order.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.3.0",
    contentVersion: "1.3.0",
    hasTutorial: true,
  },
  {
    id: "language-word-chain",
    name: "Word Chain",
    primaryCategory: "Language",
    secondaryDomains: [
    "Memory"
  ],
    description: "Complete each word chain: every next word starts with the last letter of the one before it. Pick the missing links before time runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.2.0",
    contentVersion: "1.4.0",
    hasTutorial: true,
  },
  {
    id: "language-word-scramble",
    name: "Word Scramble",
    primaryCategory: "Language",
    secondaryDomains: [
    "Attention"
  ],
    description: "Unscramble the letters to form the correct word using the category hint.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "1.3.0",
    contentVersion: "1.1.0",
    hasTutorial: true,
  },
  {
    id: "logic-code-cracker",
    name: "Code Cracker",
    primaryCategory: "Logic & Problem Solving",
    secondaryDomains: [
    "Attention"
  ],
    description: "Crack a hidden color code using logic and deduction. Get feedback on each guess to narrow down the solution.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "logic-deduction-table",
    name: "Deduction Table",
    primaryCategory: "Logic & Problem Solving",
    description: "Read a table of entities and a set of clues, then deduce the one value the question asks for before time runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.3.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "logic-next-sequence",
    name: "Next in Sequence",
    primaryCategory: "Logic & Problem Solving",
    secondaryDomains: [
    "Math"
  ],
    description: "Spot the pattern in a number sequence, then pick the next term.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "logic-order-path",
    name: "Order Path",
    primaryCategory: "Logic & Problem Solving",
    description: "Use the precedence clues to place every item in the one valid order. Each step has exactly one item that can go next.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "logic-rule-grid",
    name: "Rule Grid",
    primaryCategory: "Logic & Problem Solving",
    secondaryDomains: [
    "Attention"
  ],
    description: "A Latin grid: every row and column contains each symbol exactly once. Several cells are hidden — deduce the asked cell by chaining constraints. Hard and Expert require dependent deduction, not just independent lookups.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "2.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "logic-word-connections",
    name: "Fourfold Links",
    primaryCategory: "Logic & Problem Solving",
    secondaryDomains: [
    "Language",
    "Flexibility"
  ],
    description: "Group the tangled tiles into hidden sets of four linked concepts — watch out for clever red herrings.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: "1.0.0",
    hasTutorial: true,
  },
  {
    id: "math-deal-hunter",
    name: "Deal Hunter",
    primaryCategory: "Math",
    secondaryDomains: [
    "Speed",
    "Logic & Problem Solving"
  ],
    description: "Compare discounts, bundles, and price tags at a glance to spot the better deal before the clock runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "math-equation-builder",
    name: "Equation Builder",
    primaryCategory: "Math",
    secondaryDomains: [
    "Logic & Problem Solving"
  ],
    description: "Build an equation using all the given numbers and operators to reach the target number.",
    sdkVersion: "0.1.0",
    gameVersion: "2.1.0",
    generatorVersion: "2.3.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "math-fast-math",
    name: "Fast Math",
    primaryCategory: "Math",
    secondaryDomains: [
    "Speed"
  ],
    description: "Solve arithmetic problems against the clock — every problem is validated to have an exact, non-negative answer.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.3.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "math-missing-operator",
    name: "Missing Operator",
    primaryCategory: "Math",
    secondaryDomains: [
    "Logic & Problem Solving"
  ],
    description: "Find the operator that makes the equation true — the numbers grow and the clock shrinks.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "math-number-line-estimation",
    name: "Number Line",
    primaryCategory: "Math",
    secondaryDomains: [
    "Spatial"
  ],
    description: "Place the target number on a line. Tap a position, adjust it, then submit your estimate. The correct position appears afterward; closer estimates score more.",
    sdkVersion: "0.1.0",
    gameVersion: "2.2.0",
    generatorVersion: "1.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "math-value-ordering",
    name: "Value Order",
    primaryCategory: "Math",
    secondaryDomains: [
    "Logic & Problem Solving"
  ],
    description: "Tap the values from smallest to largest before time runs out — some hide behind quick expressions.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory",
    name: "Memory",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Watch the constellation path light up, then trace it back across Path, Reverse, Blind, and Timed rounds.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory-grid-recall",
    name: "Grid Recall",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Study a pattern of highlighted cells, then rebuild it from memory after the board is hidden. More cells and bigger grids as you improve.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory-nback-pulse",
    name: "Echo Pulse",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Watch lanterns illuminate one by one on the garden grid and judge whether each pulse matches the lantern from N steps ago.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory-pair-recall",
    name: "Pair Recall",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Learn which partner each shape is paired with, then recall the partners from cued prompts. Shapes come back with NEW partners between rounds, so stale pairings become traps.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory-prospective-cue",
    name: "Cue Keeper",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Memorize which symbols are your signals, then tap SIGNAL the moment one appears in a fast stream — with no on-screen reminders. New signals join between rounds while old ones retire, so stale intentions become traps.",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "memory-running-order",
    name: "Running Order",
    primaryCategory: "Memory",
    secondaryDomains: [
    "Attention"
  ],
    description: "Watch a stream of symbols, then recall the LAST few in order. Older items are just distractors — hold only what matters.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "spatial-coordinate-turn",
    name: "Coordinate Turn",
    primaryCategory: "Spatial",
    secondaryDomains: [
    "Attention",
    "Logic & Problem Solving"
  ],
    description: "Follow relative turn and move instructions, then say which way you end up facing.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "spatial-fold-match",
    name: "Fold Match",
    primaryCategory: "Spatial",
    secondaryDomains: [
    "Logic & Problem Solving"
  ],
    description: "A grid folds along an axis and the two halves merge. Pick the folded result.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "spatial-grid-nav",
    name: "Grid Navigator",
    primaryCategory: "Spatial",
    secondaryDomains: [
    "Attention"
  ],
    description: "Follow a marker through move and turn commands, then tap its final cell on the grid.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "spatial-mental-rotation",
    name: "Mental Rotation",
    primaryCategory: "Spatial",
    secondaryDomains: [
    "Attention"
  ],
    description: "Decide whether the candidate shape is a rotated copy of the target — or a different shape.",
    sdkVersion: "0.1.0",
    gameVersion: "1.2.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "spatial-mirror-mosaic",
    name: "Mirror Mosaic",
    primaryCategory: "Spatial",
    secondaryDomains: [
    "Memory",
    "Attention"
  ],
    description: "Complete the reflected architectural mosaic across the glowing golden mirror axis before the stone courtyard seals.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "speed-order-sweep",
    name: "Order Sweep",
    primaryCategory: "Speed",
    secondaryDomains: [
    "Attention"
  ],
    description: "Every number is on the board at once — sweep them from smallest to largest before the timer drains.",
    sdkVersion: "0.1.0",
    gameVersion: "1.3.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "speed-quick-compare",
    name: "Quick Compare",
    primaryCategory: "Speed",
    secondaryDomains: [
    "Attention"
  ],
    description: "Two values, one fast decision: judge whether they match, which is larger, or which side sums to more — before the clock runs out.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "3.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "speed-reaction-time",
    name: "Reaction Time",
    primaryCategory: "Speed",
    secondaryDomains: [
    "Attention"
  ],
    description: "Watch for the signal and tap as fast as you can — how quick is your reaction?",
    sdkVersion: "0.1.0",
    gameVersion: "1.4.0",
    generatorVersion: "1.2.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "speed-symbol-match",
    name: "Current Match",
    primaryCategory: "Speed",
    secondaryDomains: [
    "Memory",
    "Attention"
  ],
    description: "Judge at lightning speed whether each carved reef emblem matches the one shown right before it to build huge streaks.",
    sdkVersion: "0.1.0",
    gameVersion: "1.1.0",
    generatorVersion: "1.1.0",
    contentVersion: null,
    hasTutorial: true,
  },
  {
    id: "speed-tap-rush",
    name: "Tap Rush",
    primaryCategory: "Speed",
    secondaryDomains: [
    "Attention"
  ],
    description: "Targets pop up one at a time — tap each one before its window closes to keep the streak alive.",
    sdkVersion: "0.1.0",
    gameVersion: "2.0.0",
    generatorVersion: "2.0.0",
    contentVersion: null,
    hasTutorial: true,
  },
];

/**
 * Lazy loaders from game id to the module that exports the game screen as
 * its default export. The `app/game/[id].tsx` route resolves the screen
 * through this map; games never hand-edit this file.
 *
 * The loader is typed with `GameScreenProps` (Change 074) rather than a bare
 * `ComponentType`, which is `ComponentType<{}>` and therefore erases the props
 * a game screen actually accepts. Carrying the real type here means a screen
 * that stops accepting `tutorialStore` fails to type-check at the boundary
 * instead of being handed a prop it silently ignores.
 */
export const gameScreenLoaders: Record<
  string,
  () => Promise<{ default: ComponentType<GameScreenProps> }>
> = {
  'attention-flanker-arrows': () => import('@/games/attention-flanker-arrows'),
  'attention-odd-one-out': () => import('@/games/attention-odd-one-out'),
  'attention-sustained-vigilance': () => import('@/games/attention-sustained-vigilance'),
  'attention-symbol-tracker': () => import('@/games/attention-symbol-tracker'),
  'attention-target-count': () => import('@/games/attention-target-count'),
  'attention-visual-search': () => import('@/games/attention-visual-search'),
  'flexibility-card-sort': () => import('@/games/flexibility-card-sort'),
  'flexibility-color-stroop': () => import('@/games/flexibility-color-stroop'),
  'flexibility-must-sort': () => import('@/games/flexibility-must-sort'),
  'flexibility-task-switch': () => import('@/games/flexibility-task-switch'),
  'language-brevity-trim': () => import('@/games/language-brevity-trim'),
  'language-context-fit': () => import('@/games/language-context-fit'),
  'language-sentence-builder': () => import('@/games/language-sentence-builder'),
  'language-word-chain': () => import('@/games/language-word-chain'),
  'language-word-scramble': () => import('@/games/language-word-scramble'),
  'logic-code-cracker': () => import('@/games/logic-code-cracker'),
  'logic-deduction-table': () => import('@/games/logic-deduction-table'),
  'logic-next-sequence': () => import('@/games/logic-next-sequence'),
  'logic-order-path': () => import('@/games/logic-order-path'),
  'logic-rule-grid': () => import('@/games/logic-rule-grid'),
  'logic-word-connections': () => import('@/games/logic-word-connections'),
  'math-deal-hunter': () => import('@/games/math-deal-hunter'),
  'math-equation-builder': () => import('@/games/math-equation-builder'),
  'math-fast-math': () => import('@/games/math-fast-math'),
  'math-missing-operator': () => import('@/games/math-missing-operator'),
  'math-number-line-estimation': () => import('@/games/math-number-line-estimation'),
  'math-value-ordering': () => import('@/games/math-value-ordering'),
  'memory': () => import('@/games/memory'),
  'memory-grid-recall': () => import('@/games/memory-grid-recall'),
  'memory-nback-pulse': () => import('@/games/memory-nback-pulse'),
  'memory-pair-recall': () => import('@/games/memory-pair-recall'),
  'memory-prospective-cue': () => import('@/games/memory-prospective-cue'),
  'memory-running-order': () => import('@/games/memory-running-order'),
  'spatial-coordinate-turn': () => import('@/games/spatial-coordinate-turn'),
  'spatial-fold-match': () => import('@/games/spatial-fold-match'),
  'spatial-grid-nav': () => import('@/games/spatial-grid-nav'),
  'spatial-mental-rotation': () => import('@/games/spatial-mental-rotation'),
  'spatial-mirror-mosaic': () => import('@/games/spatial-mirror-mosaic'),
  'speed-order-sweep': () => import('@/games/speed-order-sweep'),
  'speed-quick-compare': () => import('@/games/speed-quick-compare'),
  'speed-reaction-time': () => import('@/games/speed-reaction-time'),
  'speed-symbol-match': () => import('@/games/speed-symbol-match'),
  'speed-tap-rush': () => import('@/games/speed-tap-rush'),
};
