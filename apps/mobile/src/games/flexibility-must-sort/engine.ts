/**
 * Prism Sort (`flexibility-must-sort`) — deterministic deck generator,
 * rule-switching evaluator, combo scoring, and session state reducer.
 *
 * Inspired by Peak's Must Sort and Lumosity's Ebb & Flow:
 *  - Incoming prism tablets carry 1–4 glowing geometric relics in a vivid jewel color.
 *  - Players sort each tablet into the LEFT or RIGHT sanctuary according to the
 *    active Aurora Rule (`color`, `shape`, or `count`).
 *  - Whenever the Aurora Rule flips, the deck deliberately biases toward
 *    cross-rule conflict cards so switching genuinely trains cognitive flexibility.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import { clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-must-sort' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const SCORING_VERSION = '1.0.0' as const;

export type PrismRule = 'color' | 'shape' | 'count';
export type PrismColorId = 'coral' | 'teal' | 'gold' | 'orchid';
export type PrismShapeId = 'circle' | 'diamond' | 'triangle' | 'star';
export type PrismCount = 1 | 2 | 3 | 4;
export type SanctuarySide = 'left' | 'right';

export const PRISM_COLORS: readonly PrismColorId[] = ['coral', 'teal', 'gold', 'orchid'];
export const PRISM_SHAPES: readonly PrismShapeId[] = ['circle', 'diamond', 'triangle', 'star'];
export const PRISM_COUNTS: readonly PrismCount[] = [1, 2, 3, 4];

export interface PrismColorSpec {
  readonly id: PrismColorId;
  readonly label: string;
  readonly hex: string;
  readonly deepHex: string;
  readonly highlightHex: string;
  readonly group: 'warm' | 'cool';
}

export const PRISM_COLOR_SPECS: Readonly<Record<PrismColorId, PrismColorSpec>> = {
  coral: {
    id: 'coral',
    label: 'Coral',
    hex: '#E65E47',
    deepHex: '#B23A25',
    highlightHex: '#FFA191',
    group: 'warm',
  },
  gold: {
    id: 'gold',
    label: 'Gold',
    hex: '#E09A24',
    deepHex: '#A66B0B',
    highlightHex: '#FFD57D',
    group: 'warm',
  },
  teal: {
    id: 'teal',
    label: 'Teal',
    hex: '#149EB0',
    deepHex: '#0A6C7A',
    highlightHex: '#6CE4F2',
    group: 'cool',
  },
  orchid: {
    id: 'orchid',
    label: 'Orchid',
    hex: '#865CE6',
    deepHex: '#5A34B3',
    highlightHex: '#C6AEFF',
    group: 'cool',
  },
};

export interface RuleDescriptor {
  readonly id: PrismRule;
  readonly bannerTitle: string;
  readonly shortLabel: string;
  readonly accentHex: string;
  readonly leftTitle: string;
  readonly leftHint: string;
  readonly rightTitle: string;
  readonly rightHint: string;
}

export const RULE_DESCRIPTORS: Readonly<Record<PrismRule, RuleDescriptor>> = {
  color: {
    id: 'color',
    bannerTitle: 'SORT BY COLOR',
    shortLabel: 'Color',
    accentHex: '#E65E47',
    leftTitle: 'Warm',
    leftHint: 'Coral / Gold',
    rightTitle: 'Cool',
    rightHint: 'Teal / Orchid',
  },
  shape: {
    id: 'shape',
    bannerTitle: 'SORT BY SHAPE',
    shortLabel: 'Shape',
    accentHex: '#865CE6',
    leftTitle: 'Curved',
    leftHint: 'Circle / Star',
    rightTitle: 'Angled',
    rightHint: 'Diamond / Triangle',
  },
  count: {
    id: 'count',
    bannerTitle: 'SORT BY COUNT',
    shortLabel: 'Count',
    accentHex: '#149EB0',
    leftTitle: '1–2 Gems',
    leftHint: 'Few',
    rightTitle: '3–4 Gems',
    rightHint: 'Many',
  },
};

export interface PrismDifficultyConfig {
  readonly level: DifficultyLevel;
  readonly totalCards: number;
  readonly rules: readonly PrismRule[];
  readonly switchMin: number;
  readonly switchMax: number;
  readonly speedTargetMs: number;
}

export function getDifficultyConfig(level: DifficultyLevel): PrismDifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        totalCards: 16,
        rules: ['color', 'shape'],
        switchMin: 4,
        switchMax: 5,
        speedTargetMs: 2200,
      };
    case 'normal':
      return {
        level: 'normal',
        totalCards: 20,
        rules: ['color', 'shape'],
        switchMin: 3,
        switchMax: 4,
        speedTargetMs: 1750,
      };
    case 'hard':
      return {
        level: 'hard',
        totalCards: 24,
        rules: ['color', 'shape', 'count'],
        switchMin: 3,
        switchMax: 4,
        speedTargetMs: 1500,
      };
    case 'expert':
      return {
        level: 'expert',
        totalCards: 28,
        rules: ['color', 'shape', 'count'],
        switchMin: 2,
        switchMax: 3,
        speedTargetMs: 1250,
      };
    case 'adaptive':
    default:
      return {
        level: 'adaptive',
        totalCards: 20,
        rules: ['color', 'shape', 'count'],
        switchMin: 3,
        switchMax: 4,
        speedTargetMs: 1650,
      };
  }
}

export interface PrismCard {
  readonly index: number;
  readonly id: string;
  readonly color: PrismColorId;
  readonly shape: PrismShapeId;
  readonly count: PrismCount;
  readonly rule: PrismRule;
  readonly previousRule: PrismRule | null;
  readonly ruleJustFlipped: boolean;
  readonly expectedSide: SanctuarySide;
}

export function evaluatePrismSide(
  card: Pick<PrismCard, 'color' | 'shape' | 'count'>,
  rule: PrismRule,
): SanctuarySide {
  switch (rule) {
    case 'color':
      return card.color === 'coral' || card.color === 'gold' ? 'left' : 'right';
    case 'shape':
      return card.shape === 'circle' || card.shape === 'star' ? 'left' : 'right';
    case 'count':
      return card.count <= 2 ? 'left' : 'right';
  }
}

/**
 * Deterministic seeded deck builder.
 *
 * Guarantees:
 *  - Exact reproducibility for any `(seed, difficulty)`.
 *  - Every rule switch picks a strictly different rule.
 *  - Switch trials prefer cross-rule conflict cards (~70% probability) so the
 *    player must genuinely shift mental set rather than coasting on the old rule.
 *  - No identical consecutive card visual and no streak of >3 identical sides.
 */
export function generatePrismDeck(
  seed: string,
  difficulty: DifficultyLevel,
): readonly PrismCard[] {
  const config = getDifficultyConfig(difficulty);
  const rng = createRng(`${seed}::${GAME_ID}::${GENERATOR_VERSION}::${difficulty}`);
  const deck: PrismCard[] = [];

  let activeRule: PrismRule = rng.pick(config.rules);
  let cardsUntilFlip = rng.nextIntRange(config.switchMin, config.switchMax + 1);
  let consecutiveSameSide = 0;
  let lastSide: SanctuarySide | null = null;

  for (let index = 0; index < config.totalCards; index += 1) {
    let previousRule: PrismRule | null = null;
    let ruleJustFlipped = false;

    if (index > 0 && cardsUntilFlip <= 0) {
      const otherRules = config.rules.filter((candidate) => candidate !== activeRule);
      previousRule = activeRule;
      activeRule = rng.pick(otherRules);
      ruleJustFlipped = true;
      cardsUntilFlip = rng.nextIntRange(config.switchMin, config.switchMax + 1);
    }

    const wantConflict = ruleJustFlipped && previousRule !== null && rng.next() < 0.72;
    const forcedSide: SanctuarySide | null =
      consecutiveSameSide >= 3 && lastSide !== null
        ? lastSide === 'left'
          ? 'right'
          : 'left'
        : null;

    const prevCard = index > 0 ? deck[index - 1] : null;
    let chosenColor: PrismColorId = rng.pick(PRISM_COLORS);
    let chosenShape: PrismShapeId = rng.pick(PRISM_SHAPES);
    let chosenCount: PrismCount = rng.pick(PRISM_COUNTS);

    for (let attempt = 0; attempt < 24; attempt += 1) {
      const color = rng.pick(PRISM_COLORS);
      const shape = rng.pick(PRISM_SHAPES);
      const count = rng.pick(PRISM_COUNTS);
      const expected = evaluatePrismSide({ color, shape, count }, activeRule);

      const sameAsPrev =
        prevCard !== null &&
        prevCard.color === color &&
        prevCard.shape === shape &&
        prevCard.count === count;
      if (sameAsPrev) continue;

      if (forcedSide !== null && expected !== forcedSide) continue;

      if (wantConflict && previousRule !== null) {
        const oldExpected = evaluatePrismSide({ color, shape, count }, previousRule);
        if (oldExpected === expected) continue;
      }

      chosenColor = color;
      chosenShape = shape;
      chosenCount = count;
      break;
    }

    const expectedSide = evaluatePrismSide(
      { color: chosenColor, shape: chosenShape, count: chosenCount },
      activeRule,
    );

    if (expectedSide === lastSide) {
      consecutiveSameSide += 1;
    } else {
      lastSide = expectedSide;
      consecutiveSameSide = 1;
    }

    deck.push({
      index,
      id: `prism-${index + 1}`,
      color: chosenColor,
      shape: chosenShape,
      count: chosenCount,
      rule: activeRule,
      previousRule,
      ruleJustFlipped,
      expectedSide,
    });

    cardsUntilFlip -= 1;
  }

  return deck;
}

/** Deterministic tutorial sample card (Coral Star under SORT BY COLOR → LEFT / Warm). */
export const TUTORIAL_SAMPLE_CARD: Readonly<PrismCard> = Object.freeze({
  index: 0,
  id: 'tutorial-prism',
  color: 'coral',
  shape: 'star',
  count: 2,
  rule: 'color',
  previousRule: null,
  ruleJustFlipped: false,
  expectedSide: 'left',
});

export function multiplierForStreak(streak: number): number {
  if (streak >= 10) return 4;
  if (streak >= 6) return 3;
  if (streak >= 3) return 2;
  return 1;
}

export interface SortOutcome {
  readonly correct: boolean;
  readonly pointsEarned: number;
  readonly nextStreak: number;
  readonly nextMultiplier: number;
  readonly reactionMs: number;
  readonly chosenSide: SanctuarySide;
  readonly expectedSide: SanctuarySide;
}

export function evaluateSortAction(
  card: PrismCard,
  chosenSide: SanctuarySide,
  reactionMs: number,
  currentStreak: number,
  speedTargetMs: number,
): SortOutcome {
  const safeReactionMs = Math.max(80, Math.round(Number.isFinite(reactionMs) ? reactionMs : speedTargetMs));
  const correct = chosenSide === card.expectedSide;

  if (!correct) {
    return {
      correct: false,
      pointsEarned: 0,
      nextStreak: 0,
      nextMultiplier: 1,
      reactionMs: safeReactionMs,
      chosenSide,
      expectedSide: card.expectedSide,
    };
  }

  const nextStreak = currentStreak + 1;
  const nextMultiplier = multiplierForStreak(nextStreak);
  const speedRatio = clamp01(1 - safeReactionMs / (speedTargetMs * 1.4));
  const basePoints = 100 + Math.round(speedRatio * 50);
  const switchBonus = card.ruleJustFlipped ? 35 : 0;
  const pointsEarned = basePoints * nextMultiplier + switchBonus;

  return {
    correct: true,
    pointsEarned,
    nextStreak,
    nextMultiplier,
    reactionMs: safeReactionMs,
    chosenSide,
    expectedSide: card.expectedSide,
  };
}

export interface PrismSortStats {
  readonly score: number;
  readonly correct: number;
  readonly wrong: number;
  readonly totalAnswered: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly multiplier: number;
  readonly switchAttempts: number;
  readonly switchCorrect: number;
  readonly totalReactionMs: number;
  readonly correctReactionMs: number;
  readonly lastReactionMs: number | null;
}

export const INITIAL_STATS: PrismSortStats = Object.freeze({
  score: 0,
  correct: 0,
  wrong: 0,
  totalAnswered: 0,
  streak: 0,
  bestStreak: 0,
  multiplier: 1,
  switchAttempts: 0,
  switchCorrect: 0,
  totalReactionMs: 0,
  correctReactionMs: 0,
  lastReactionMs: null,
});

export interface PrismSessionSummary {
  readonly accuracy: number;
  readonly switchAccuracy: number;
  readonly avgReactionMs: number;
  readonly speedScore: number;
  readonly normalizedResult: number;
  readonly score: number;
  readonly correct: number;
  readonly wrong: number;
  readonly totalCards: number;
  readonly bestStreak: number;
  readonly switchAttempts: number;
  readonly switchCorrect: number;
}

export function computeSessionSummary(
  stats: PrismSortStats,
  totalCards: number,
  speedTargetMs: number,
): PrismSessionSummary {
  const denom = Math.max(1, totalCards);
  const accuracy = clamp01(stats.correct / denom);
  const switchAccuracy =
    stats.switchAttempts > 0 ? clamp01(stats.switchCorrect / stats.switchAttempts) : accuracy;
  const avgReactionMs =
    stats.totalAnswered > 0 ? Math.round(stats.totalReactionMs / stats.totalAnswered) : 0;
  const avgCorrectReactionMs =
    stats.correct > 0 ? stats.correctReactionMs / stats.correct : speedTargetMs * 2;

  // Speed contributes up to 1.0 when average correct RT is <= 55% of target,
  // smoothly tapering to 0 at 2.2x target, and scaled by accuracy so fast
  // random tapping never inflates normalized score.
  const rawSpeed =
    stats.correct > 0
      ? clamp01(1 - (avgCorrectReactionMs - speedTargetMs * 0.45) / (speedTargetMs * 1.75))
      : 0;
  const speedScore = rawSpeed * accuracy;

  const normalizedResult = clamp01(
    accuracy * 0.55 + switchAccuracy * 0.2 + speedScore * 0.25,
  );

  return {
    accuracy,
    switchAccuracy,
    avgReactionMs,
    speedScore,
    normalizedResult,
    score: stats.score,
    correct: stats.correct,
    wrong: stats.wrong,
    totalCards,
    bestStreak: stats.bestStreak,
    switchAttempts: stats.switchAttempts,
    switchCorrect: stats.switchCorrect,
  };
}

export interface PrismSortFeedback {
  readonly cardIndex: number;
  readonly correct: boolean;
  readonly chosenSide: SanctuarySide;
  readonly pointsEarned: number;
  readonly streak: number;
  readonly multiplier: number;
  readonly reactionMs: number;
}

export type PrismSortPhase = 'intro' | 'playing' | 'results';

export interface PrismSortState {
  readonly phase: PrismSortPhase;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly difficulty: DifficultyLevel;
  readonly sessionId: string | null;
  readonly seed: string;
  readonly startedAtMs: number | null;
  readonly deck: readonly PrismCard[];
  readonly currentIndex: number;
  readonly stats: PrismSortStats;
  readonly feedback: PrismSortFeedback | null;
  readonly forced: boolean;
  readonly persistState: 'idle' | 'started' | 'succeeded' | 'failed';
  readonly lastError: string | null;
  readonly rewardXp: number;
  readonly rewardCoins: number;
}

export function createInitialPrismSortState(
  initialDifficulty: DifficultyLevel = 'normal',
): PrismSortState {
  return {
    phase: 'intro',
    paused: false,
    tutorialOpen: false,
    difficulty: initialDifficulty,
    sessionId: null,
    seed: '',
    startedAtMs: null,
    deck: [],
    currentIndex: 0,
    stats: INITIAL_STATS,
    feedback: null,
    forced: false,
    persistState: 'idle',
    lastError: null,
    rewardXp: 0,
    rewardCoins: 0,
  };
}

export type PrismSortAction =
  | { type: 'select-difficulty'; difficulty: DifficultyLevel }
  | { type: 'tutorial-open' }
  | { type: 'tutorial-close' }
  | {
      type: 'start-session';
      sessionId: string;
      seed: string;
      startedAtMs: number;
      difficulty: DifficultyLevel;
    }
  | { type: 'answer'; side: SanctuarySide; reactionMs: number }
  | { type: 'advance' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'quit' }
  | { type: 'force-finish'; outcome: 'win' | 'lose' }
  | { type: 'persist-start' }
  | { type: 'persist-success'; xp: number; coins: number }
  | { type: 'persist-fail'; error: string };

export function prismSortReducer(
  state: PrismSortState,
  action: PrismSortAction,
): PrismSortState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return { ...state, difficulty: action.difficulty };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const deck = generatePrismDeck(action.seed, action.difficulty);
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        difficulty: action.difficulty,
        sessionId: action.sessionId,
        seed: action.seed,
        startedAtMs: action.startedAtMs,
        deck,
        currentIndex: 0,
        stats: INITIAL_STATS,
        feedback: null,
        forced: false,
        persistState: 'idle',
        lastError: null,
        rewardXp: 0,
        rewardCoins: 0,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused || state.feedback !== null) {
        return state;
      }
      const card = state.deck[state.currentIndex];
      if (!card) return state;

      const config = getDifficultyConfig(state.difficulty);
      const outcome = evaluateSortAction(
        card,
        action.side,
        action.reactionMs,
        state.stats.streak,
        config.speedTargetMs,
      );

      const nextStats: PrismSortStats = {
        score: state.stats.score + outcome.pointsEarned,
        correct: state.stats.correct + (outcome.correct ? 1 : 0),
        wrong: state.stats.wrong + (outcome.correct ? 0 : 1),
        totalAnswered: state.stats.totalAnswered + 1,
        streak: outcome.nextStreak,
        bestStreak: Math.max(state.stats.bestStreak, outcome.nextStreak),
        multiplier: outcome.nextMultiplier,
        switchAttempts: state.stats.switchAttempts + (card.ruleJustFlipped ? 1 : 0),
        switchCorrect:
          state.stats.switchCorrect + (card.ruleJustFlipped && outcome.correct ? 1 : 0),
        totalReactionMs: state.stats.totalReactionMs + outcome.reactionMs,
        correctReactionMs:
          state.stats.correctReactionMs + (outcome.correct ? outcome.reactionMs : 0),
        lastReactionMs: outcome.reactionMs,
      };

      return {
        ...state,
        stats: nextStats,
        feedback: {
          cardIndex: state.currentIndex,
          correct: outcome.correct,
          chosenSide: outcome.chosenSide,
          pointsEarned: outcome.pointsEarned,
          streak: outcome.nextStreak,
          multiplier: outcome.nextMultiplier,
          reactionMs: outcome.reactionMs,
        },
      };
    }

    case 'advance': {
      if (state.phase !== 'playing' || state.paused) return state;
      const nextIndex = state.currentIndex + 1;
      if (nextIndex >= state.deck.length) {
        return {
          ...state,
          phase: 'results',
          feedback: null,
        };
      }
      return {
        ...state,
        currentIndex: nextIndex,
        feedback: null,
      };
    }

    case 'pause':
      if (state.phase !== 'playing' || state.paused) return state;
      return { ...state, paused: true };

    case 'resume':
      if (state.phase !== 'playing' || !state.paused) return state;
      return { ...state, paused: false };

    case 'quit':
      return {
        ...createInitialPrismSortState(state.difficulty),
      };

    case 'force-finish': {
      if (state.phase !== 'playing') return state;
      const config = getDifficultyConfig(state.difficulty);
      const total = Math.max(1, state.deck.length || config.totalCards);
      const switchCount = Math.max(
        1,
        state.deck.filter((card) => card.ruleJustFlipped).length,
      );
      if (action.outcome === 'win') {
        const fastRt = Math.round(config.speedTargetMs * 0.48);
        return {
          ...state,
          phase: 'results',
          paused: false,
          feedback: null,
          forced: true,
          stats: {
            score: total * 340,
            correct: total,
            wrong: 0,
            totalAnswered: total,
            streak: total,
            bestStreak: total,
            multiplier: multiplierForStreak(total),
            switchAttempts: switchCount,
            switchCorrect: switchCount,
            totalReactionMs: fastRt * total,
            correctReactionMs: fastRt * total,
            lastReactionMs: fastRt,
          },
        };
      }
      const slowRt = Math.round(config.speedTargetMs * 1.9);
      return {
        ...state,
        phase: 'results',
        paused: false,
        feedback: null,
        forced: true,
        stats: {
          score: 0,
          correct: 0,
          wrong: total,
          totalAnswered: total,
          streak: 0,
          bestStreak: 0,
          multiplier: 1,
          switchAttempts: switchCount,
          switchCorrect: 0,
          totalReactionMs: slowRt * total,
          correctReactionMs: 0,
          lastReactionMs: slowRt,
        },
      };
    }

    case 'persist-start':
      return { ...state, persistState: 'started', lastError: null };

    case 'persist-success':
      return {
        ...state,
        persistState: 'succeeded',
        lastError: null,
        rewardXp: action.xp,
        rewardCoins: action.coins,
      };

    case 'persist-fail':
      return {
        ...state,
        persistState: 'failed',
        lastError: action.error,
      };
  }
}
