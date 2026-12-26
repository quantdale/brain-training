/**
 * Operator Flip — deterministic Mental Arithmetic Operator-Remapping Inhibition
 * engine (`flexibility-sign-swap`).
 *
 * Each trial displays a brisk integer arithmetic expression while the top
 * Aurora Rule Plaque temporarily remaps one or both operators:
 *  - `normal`        -> NORMAL SIGNS (`+ = +`, `− = −`, `× = ×`)
 *  - `plus-to-minus` -> SWAP: + MEANS − (`+ → −`)
 *  - `minus-to-plus` -> SWAP: − MEANS + (`− → +`)
 *  - `plus-to-times` -> SWAP: + MEANS × (`+ → ×`)
 *  - `full-flip`     -> FULL FLIP: + ↔ − (both `+` and `−` swap simultaneously)
 *
 * Interference Integrity:
 *  - Whenever `literalAnswer !== trueAnswer`, `literalAnswer` is ALWAYS included
 *    among the 4 distinct positive-integer answer choices so players must
 *    genuinely inhibit the literal operator.
 *  - Whenever either the displayed or effective operator is subtraction,
 *    `left > right` (`left >= right + 1`) so both the true answer and any
 *    subtraction literal distractor are clean positive integers (`>= 1`).
 *
 * Telemetry & Adaptive Staircase:
 *  - Tracks `swapAccuracy`, `literalTrapCount` (selecting the un-swapped literal
 *    answer), and Rogers & Monsell `switchCostMs` (`meanSwitchCorrectRt - meanStayCorrectRt`).
 *  - Drives a 7-level discrete `2-up-1-down` adaptive staircase (0..6, starting
 *    at level 2) via `@/sdk/adaptive`.
 */
import {
  assertExhaustive,
  createRng,
  createStaircaseState,
  stepStaircase,
  type DifficultyLevel,
  type Rng,
  type StaircaseState,
} from '@/sdk';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'flexibility-sign-swap';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type ArithmeticOperator = '+' | '-' | '*';

export type SignSwapRuleId =
  | 'normal'
  | 'plus-to-minus'
  | 'minus-to-plus'
  | 'plus-to-times'
  | 'full-flip';

export type TrialKind = 'opening' | 'stay' | 'switch';

export interface RuleDescriptor {
  readonly id: SignSwapRuleId;
  readonly badgeLabel: string;
  readonly mappingPill: string;
  readonly shortRule: string;
  readonly isSwapRule: boolean;
}

export const RULE_DESCRIPTORS: Readonly<Record<SignSwapRuleId, RuleDescriptor>> = Object.freeze({
  normal: {
    id: 'normal',
    badgeLabel: 'NORMAL SIGNS',
    mappingPill: '+ = +  ·  − = −  ·  × = ×',
    shortRule: 'Use every sign as shown',
    isSwapRule: false,
  },
  'plus-to-minus': {
    id: 'plus-to-minus',
    badgeLabel: 'SWAP: + MEANS −',
    mappingPill: '+ → −',
    shortRule: 'Treat + as subtraction',
    isSwapRule: true,
  },
  'minus-to-plus': {
    id: 'minus-to-plus',
    badgeLabel: 'SWAP: − MEANS +',
    mappingPill: '− → +',
    shortRule: 'Treat − as addition',
    isSwapRule: true,
  },
  'plus-to-times': {
    id: 'plus-to-times',
    badgeLabel: 'SWAP: + MEANS ×',
    mappingPill: '+ → ×',
    shortRule: 'Treat + as multiplication',
    isSwapRule: true,
  },
  'full-flip': {
    id: 'full-flip',
    badgeLabel: 'FULL FLIP: + ↔ −',
    mappingPill: '+ ↔ −',
    shortRule: 'Both + and − swap',
    isSwapRule: true,
  },
});

export interface SignSwapRound {
  readonly index: number;
  readonly ruleId: SignSwapRuleId;
  readonly left: number;
  readonly right: number;
  readonly displayedOperator: ArithmeticOperator;
  readonly effectiveOperator: ArithmeticOperator;
  readonly expressionLabel: string;
  readonly trueAnswer: number;
  readonly literalAnswer: number;
  /** True when the un-swapped literal value differs from the rule-true answer. */
  readonly hasLiteralTrap: boolean;
  /** True when the active rule remapped the operator shown in this expression. */
  readonly isSwapTrial: boolean;
  /** 4 strictly distinct positive integers (>= 1), always including trueAnswer (and literalAnswer if different). */
  readonly choices: readonly number[];
  /** Whether the active rule changed from the immediately preceding trial. */
  readonly trialKind: TrialKind;
  readonly isRuleSwitch: boolean;
  readonly isRuleStay: boolean;
  readonly timeLimitMs: number;
}

export interface SignSwapAdaptiveLevelConfig {
  readonly level: number;
  readonly allowedRules: readonly SignSwapRuleId[];
  readonly includeNormalRule: boolean;
  /** Minimum rounds on a rule before switching when interval-scheduled (0 if probabilistic). */
  readonly switchIntervalMin: number;
  /** Maximum rounds on a rule before switching when interval-scheduled (0 if probabilistic). */
  readonly switchIntervalMax: number;
  /** Direct per-trial switch probability for high-tempo mixed switches, or null for interval blocks. */
  readonly switchProbability: number | null;
  readonly minOperand: number;
  readonly maxOperand: number;
  readonly roundTimeMs: number;
  readonly closeLures: boolean;
  readonly challengeRating: number;
}

export const SIGN_SWAP_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level discrete `2-up-1-down` adaptive staircase (0..6, starting at level 2).
 */
export const SIGN_SWAP_ADAPTIVE_LEVELS: readonly SignSwapAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    allowedRules: ['plus-to-minus', 'minus-to-plus'],
    includeNormalRule: true,
    switchIntervalMin: 6,
    switchIntervalMax: 6,
    switchProbability: null,
    minOperand: 2,
    maxOperand: 9,
    roundTimeMs: 7000,
    closeLures: false,
    challengeRating: 0.16,
  },
  {
    level: 1,
    allowedRules: ['plus-to-minus', 'minus-to-plus'],
    includeNormalRule: true,
    switchIntervalMin: 5,
    switchIntervalMax: 5,
    switchProbability: null,
    minOperand: 3,
    maxOperand: 12,
    roundTimeMs: 6500,
    closeLures: false,
    challengeRating: 0.30,
  },
  {
    level: 2,
    allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times'],
    includeNormalRule: true,
    switchIntervalMin: 4,
    switchIntervalMax: 4,
    switchProbability: null,
    minOperand: 3,
    maxOperand: 12,
    roundTimeMs: 6000,
    closeLures: false,
    challengeRating: 0.46,
  },
  {
    level: 3,
    allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times'],
    includeNormalRule: true,
    switchIntervalMin: 3,
    switchIntervalMax: 3,
    switchProbability: null,
    minOperand: 3,
    maxOperand: 12,
    roundTimeMs: 5500,
    closeLures: false,
    challengeRating: 0.62,
  },
  {
    level: 4,
    allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times', 'full-flip'],
    includeNormalRule: true,
    switchIntervalMin: 3,
    switchIntervalMax: 3,
    switchProbability: null,
    minOperand: 4,
    maxOperand: 15,
    roundTimeMs: 5200,
    closeLures: false,
    challengeRating: 0.76,
  },
  {
    level: 5,
    allowedRules: ['full-flip', 'plus-to-times'],
    includeNormalRule: true,
    switchIntervalMin: 2,
    switchIntervalMax: 3,
    switchProbability: null,
    minOperand: 4,
    maxOperand: 15,
    roundTimeMs: 4800,
    closeLures: true,
    challengeRating: 0.88,
  },
  {
    level: 6,
    allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times', 'full-flip'],
    includeNormalRule: true,
    switchIntervalMin: 0,
    switchIntervalMax: 0,
    switchProbability: 0.55,
    minOperand: 4,
    maxOperand: 15,
    roundTimeMs: 4200,
    closeLures: true,
    challengeRating: 1.0,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly minOperand: number;
  readonly maxOperand: number;
  readonly allowedRules: readonly SignSwapRuleId[];
  readonly includeNormalRule: boolean;
  readonly switchIntervalMin: number;
  readonly switchIntervalMax: number;
  readonly switchProbability: number | null;
  readonly closeLures: boolean;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenAnswer: number | null;
  readonly expectedAnswer: number;
  readonly fellForLiteralTrap: boolean;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface SignSwapSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly swapCorrect: number;
  readonly swapTotal: number;
  readonly normalCorrect: number;
  readonly normalTotal: number;
  readonly literalTrapCount: number;
  readonly switchCorrect: number;
  readonly switchTotal: number;
  readonly stayCorrect: number;
  readonly stayTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
  readonly switchCorrectReactionTimesMs: readonly number[];
  readonly stayCorrectReactionTimesMs: readonly number[];
}

export type SignSwapPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface SignSwapState {
  readonly phase: SignSwapPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly SignSwapRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: SignSwapSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type SignSwapAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
    }
  | { readonly type: 'answer'; readonly choice: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function operatorGlyph(op: ArithmeticOperator): '+' | '−' | '×' {
  switch (op) {
    case '+':
      return '+';
    case '-':
      return '−';
    case '*':
      return '×';
  }
}

export function applyOperator(left: number, right: number, op: ArithmeticOperator): number {
  switch (op) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
  }
}

export function effectiveOperatorFor(
  displayedOperator: ArithmeticOperator,
  ruleId: SignSwapRuleId,
): ArithmeticOperator {
  switch (ruleId) {
    case 'normal':
      return displayedOperator;
    case 'plus-to-minus':
      return displayedOperator === '+' ? '-' : displayedOperator;
    case 'minus-to-plus':
      return displayedOperator === '-' ? '+' : displayedOperator;
    case 'plus-to-times':
      return displayedOperator === '+' ? '*' : displayedOperator;
    case 'full-flip':
      if (displayedOperator === '+') return '-';
      if (displayedOperator === '-') return '+';
      return displayedOperator;
  }
}

export function createSignSwapStaircase(
  initialLevel = SIGN_SWAP_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: SIGN_SWAP_ADAPTIVE_LEVELS.length - 1,
  });
}

export function getSignSwapAdaptiveLevel(level: number): SignSwapAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(SIGN_SWAP_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return SIGN_SWAP_ADAPTIVE_LEVELS[clamped];
}

export function stepSignSwapStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeSignSwapAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getSignSwapAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getSignSwapAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 12,
        roundTimeMs: 7000,
        minOperand: 2,
        maxOperand: 9,
        allowedRules: ['plus-to-minus', 'minus-to-plus'],
        includeNormalRule: true,
        switchIntervalMin: 5,
        switchIntervalMax: 5,
        switchProbability: null,
        closeLures: false,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 14,
        roundTimeMs: 6000,
        minOperand: 3,
        maxOperand: 12,
        allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times'],
        includeNormalRule: true,
        switchIntervalMin: 4,
        switchIntervalMax: 4,
        switchProbability: null,
        closeLures: false,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 16,
        roundTimeMs: 5200,
        minOperand: 4,
        maxOperand: 15,
        allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times', 'full-flip'],
        includeNormalRule: true,
        switchIntervalMin: 3,
        switchIntervalMax: 3,
        switchProbability: null,
        closeLures: false,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 18,
        roundTimeMs: 4400,
        minOperand: 4,
        maxOperand: 15,
        allowedRules: ['plus-to-minus', 'minus-to-plus', 'plus-to-times', 'full-flip'],
        includeNormalRule: true,
        switchIntervalMin: 0,
        switchIntervalMax: 0,
        switchProbability: 0.5,
        closeLures: true,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startCfg = getSignSwapAdaptiveLevel(SIGN_SWAP_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 14,
        roundTimeMs: startCfg.roundTimeMs,
        minOperand: startCfg.minOperand,
        maxOperand: startCfg.maxOperand,
        allowedRules: startCfg.allowedRules,
        includeNormalRule: startCfg.includeNormalRule,
        switchIntervalMin: startCfg.switchIntervalMin,
        switchIntervalMax: startCfg.switchIntervalMax,
        switchProbability: startCfg.switchProbability,
        closeLures: startCfg.closeLures,
        challengeRating: startCfg.challengeRating,
      };
    }
  }
}

interface RuleScheduleProfile {
  readonly allowedRules: readonly SignSwapRuleId[];
  readonly includeNormalRule: boolean;
  readonly switchIntervalMin: number;
  readonly switchIntervalMax: number;
  readonly switchProbability: number | null;
  readonly minOperand: number;
  readonly maxOperand: number;
  readonly closeLures: boolean;
}

/**
 * Determine the next active Aurora Rule based on the current schedule profile
 * and previous round history. Guarantees clean stay/switch alternation for
 * switch-cost telemetry and ensures switches always change the active rule.
 */
function pickNextRule(
  rng: Rng,
  roundIndex: number,
  profile: RuleScheduleProfile,
  previousRounds: readonly SignSwapRound[],
): SignSwapRuleId {
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  if (roundIndex === 0 || prev === null) {
    return rng.pick(profile.allowedRules);
  }

  let shouldSwitch: boolean;
  if (profile.switchProbability !== null) {
    // Cap >3 consecutive identical transitions so probabilistic runs always
    // yield both switch and stay trials for switchCostMs telemetry.
    let sameTransitionRun = 0;
    const lastKind = prev.trialKind;
    if (lastKind !== 'opening') {
      for (let i = previousRounds.length - 1; i >= 1; i -= 1) {
        if (previousRounds[i].trialKind === lastKind) {
          sameTransitionRun += 1;
        } else {
          break;
        }
      }
    }
    shouldSwitch = rng.next() < profile.switchProbability;
    if (sameTransitionRun >= 3) {
      shouldSwitch = lastKind === 'stay';
    }
  } else {
    let sameRuleRun = 1;
    for (let i = previousRounds.length - 2; i >= 0; i -= 1) {
      if (previousRounds[i].ruleId === prev.ruleId) {
        sameRuleRun += 1;
      } else {
        break;
      }
    }
    if (sameRuleRun < profile.switchIntervalMin) {
      shouldSwitch = false;
    } else if (sameRuleRun >= profile.switchIntervalMax) {
      shouldSwitch = true;
    } else {
      shouldSwitch = rng.next() < 0.5;
    }
  }

  // If the current rule is no longer permitted at a lower tier (except 'normal'),
  // or if it's time to switch, pick a fresh rule distinct from `prev.ruleId`.
  if (!shouldSwitch) {
    return prev.ruleId;
  }

  const swapCandidates = profile.allowedRules.filter((rule) => rule !== prev.ruleId);

  // Returning from normal always re-engages a swap rule.
  if (prev.ruleId === 'normal') {
    return swapCandidates.length > 0 ? rng.pick(swapCandidates) : profile.allowedRules[0];
  }

  // ~20% chance of a brief NORMAL SIGNS release block so players must also
  // inhibit stale swap habits when signs revert to literal.
  if (profile.includeNormalRule && rng.next() < 0.2) {
    return 'normal';
  }

  if (swapCandidates.length > 0) {
    return rng.pick(swapCandidates);
  }
  return profile.includeNormalRule ? 'normal' : prev.ruleId;
}

function pickDisplayedOperator(rng: Rng, ruleId: SignSwapRuleId): ArithmeticOperator {
  switch (ruleId) {
    case 'normal': {
      const roll = rng.next();
      if (roll < 0.45) return '+';
      if (roll < 0.85) return '-';
      return '*';
    }
    case 'plus-to-minus':
      return '+';
    case 'minus-to-plus':
      return '-';
    case 'plus-to-times':
      return '+';
    case 'full-flip':
      return rng.next() < 0.5 ? '+' : '-';
  }
}

/**
 * Draw clean integer operands honoring:
 *  - subtraction safety: whenever displayed OR effective operator is `'-'`,
 *    `left >= right + 1` so both true and literal results are `>= 1`.
 *  - multiplication clarity: keep factors brisk (`<= 9` when possible while
 *    staying within `[minOperand, maxOperand]`) and avoid `2 + 2 === 2 * 2`.
 *  - no immediate back-to-back identical expressions.
 */
function pickOperands(
  rng: Rng,
  displayedOperator: ArithmeticOperator,
  effectiveOperator: ArithmeticOperator,
  minOperand: number,
  maxOperand: number,
  prev: SignSwapRound | null,
): { readonly left: number; readonly right: number } {
  const involvesSub = displayedOperator === '-' || effectiveOperator === '-';
  const involvesMul = displayedOperator === '*' || effectiveOperator === '*';
  const low = Math.max(1, minOperand);
  const high = Math.max(low + 1, maxOperand);

  for (let attempt = 0; attempt < 24; attempt += 1) {
    let left: number;
    let right: number;

    if (involvesMul) {
      const mulHigh = Math.max(low + 1, Math.min(high, 9));
      left = rng.nextIntRange(low, mulHigh + 1);
      right = rng.nextIntRange(low, mulHigh + 1);
      // Avoid 2 + 2 === 2 * 2 so literalAnswer !== trueAnswer on + -> ×.
      if (left === 2 && right === 2) {
        left = Math.min(mulHigh, 3);
      }
    } else if (involvesSub) {
      // Ensure left > right (left >= right + 1) so left - right >= 1.
      left = rng.nextIntRange(low + 1, high + 1);
      right = rng.nextIntRange(low, left);
    } else {
      left = rng.nextIntRange(low, high + 1);
      right = rng.nextIntRange(low, high + 1);
    }

    const isSameAsPrev =
      prev !== null &&
      prev.left === left &&
      prev.right === right &&
      prev.displayedOperator === displayedOperator;
    if (!isSameAsPrev) {
      return { left, right };
    }
  }

  // Deterministic fallback guaranteed to satisfy all invariants.
  if (involvesMul) {
    return { left: Math.max(3, low), right: Math.max(2, Math.min(high, low + 1)) };
  }
  if (involvesSub) {
    return { left: high, right: low };
  }
  return { left: low, right: high };
}

/**
 * Build 4 strictly distinct positive-integer answer choices (>= 1).
 * ALWAYS includes `trueAnswer`, and ALWAYS includes `literalAnswer` whenever
 * `literalAnswer !== trueAnswer` (Interference Integrity).
 */
function buildChoices(
  rng: Rng,
  left: number,
  right: number,
  effectiveOperator: ArithmeticOperator,
  trueAnswer: number,
  literalAnswer: number,
  closeLures: boolean,
): readonly number[] {
  const chosen = new Set<number>([trueAnswer]);
  if (literalAnswer !== trueAnswer && literalAnswer >= 1) {
    chosen.add(literalAnswer);
  }

  const candidatePool: number[] = [];

  if (closeLures) {
    candidatePool.push(
      trueAnswer + 1,
      trueAnswer - 1,
      trueAnswer + 2,
      trueAnswer - 2,
      trueAnswer + 3,
      trueAnswer - 3,
    );
    if (literalAnswer !== trueAnswer) {
      candidatePool.push(literalAnswer + 1, literalAnswer - 1, literalAnswer + 2);
    }
  } else {
    candidatePool.push(
      trueAnswer + 1,
      trueAnswer - 1,
      trueAnswer + 2,
      trueAnswer - 2,
      trueAnswer + 3,
      trueAnswer - 3,
      trueAnswer + 4,
      trueAnswer - 4,
    );
  }

  // Plausible off-by-one operand arithmetic slips.
  if (effectiveOperator === '*') {
    candidatePool.push(
      trueAnswer + left,
      trueAnswer - left,
      trueAnswer + right,
      trueAnswer - right,
    );
  } else {
    candidatePool.push(trueAnswer + 5, trueAnswer - 5, trueAnswer + 10, trueAnswer - 10);
  }

  const shuffledPool = rng.shuffle(candidatePool);
  for (let i = 0; i < shuffledPool.length && chosen.size < 4; i += 1) {
    const val = shuffledPool[i];
    if (Number.isInteger(val) && val >= 1 && !chosen.has(val)) {
      chosen.add(val);
    }
  }

  // Guaranteed deterministic fill if trueAnswer is very small (e.g. 1 or 2).
  let offset = 1;
  while (chosen.size < 4) {
    const up = trueAnswer + offset;
    if (up >= 1 && !chosen.has(up)) {
      chosen.add(up);
    }
    if (chosen.size < 4) {
      const down = trueAnswer - offset;
      if (down >= 1 && !chosen.has(down)) {
        chosen.add(down);
      }
    }
    offset += 1;
  }

  return rng.shuffle(Array.from(chosen));
}

function buildRound(
  rng: Rng,
  roundIndex: number,
  ruleId: SignSwapRuleId,
  minOperand: number,
  maxOperand: number,
  timeLimitMs: number,
  closeLures: boolean,
  prev: SignSwapRound | null,
): SignSwapRound {
  const displayedOperator = pickDisplayedOperator(rng, ruleId);
  const effectiveOperator = effectiveOperatorFor(displayedOperator, ruleId);
  const { left, right } = pickOperands(
    rng,
    displayedOperator,
    effectiveOperator,
    minOperand,
    maxOperand,
    prev,
  );

  const trueAnswer = applyOperator(left, right, effectiveOperator);
  const literalAnswer = applyOperator(left, right, displayedOperator);
  const hasLiteralTrap = literalAnswer !== trueAnswer;
  const isSwapTrial = effectiveOperator !== displayedOperator;
  const choices = buildChoices(
    rng,
    left,
    right,
    effectiveOperator,
    trueAnswer,
    literalAnswer,
    closeLures,
  );
  const trialKind: TrialKind =
    prev === null ? 'opening' : prev.ruleId === ruleId ? 'stay' : 'switch';

  return {
    index: roundIndex,
    ruleId,
    left,
    right,
    displayedOperator,
    effectiveOperator,
    expressionLabel: `${left} ${operatorGlyph(displayedOperator)} ${right}`,
    trueAnswer,
    literalAnswer,
    hasLiteralTrap,
    isSwapTrial,
    choices,
    trialKind,
    isRuleSwitch: trialKind === 'switch',
    isRuleStay: trialKind === 'stay',
    timeLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveSignSwapRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  previousRounds: readonly SignSwapRound[],
): SignSwapRound {
  const stepCfg = getSignSwapAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );
  const prev = previousRounds[previousRounds.length - 1] ?? null;
  const ruleId = pickNextRule(rng, roundIndex, stepCfg, previousRounds);
  return buildRound(
    rng,
    roundIndex,
    ruleId,
    stepCfg.minOperand,
    stepCfg.maxOperand,
    stepCfg.roundTimeMs,
    stepCfg.closeLures,
    prev,
  );
}

/**
 * Deterministic seeded generator for a full session of Operator Flip rounds.
 */
export function generateSignSwapSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly SignSwapRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: SignSwapRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const prev = rounds[rounds.length - 1] ?? null;
    const ruleId = pickNextRule(rng, i, config, rounds);
    const paceScale = level === 'hard' || level === 'expert' ? 1 - progress * 0.08 : 1;
    const timeLimitMs = Math.max(3200, Math.round(config.roundTimeMs * paceScale));
    rounds.push(
      buildRound(
        rng,
        i,
        ruleId,
        config.minOperand,
        config.maxOperand,
        timeLimitMs,
        config.closeLures,
        prev,
      ),
    );
  }

  return { config, rounds };
}

export function createEmptyStats(): SignSwapSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    swapCorrect: 0,
    swapTotal: 0,
    normalCorrect: 0,
    normalTotal: 0,
    literalTrapCount: 0,
    switchCorrect: 0,
    switchTotal: 0,
    stayCorrect: 0,
    stayTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
    switchCorrectReactionTimesMs: [],
    stayCorrectReactionTimesMs: [],
  };
}

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function computePointsForCorrectRound(
  round: SignSwapRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const swapBonus = round.isSwapTrial ? 20 : 0;
  const switchBonus = round.isRuleSwitch ? 30 : 0;
  return base + speedBonus + streakBonus + swapBonus + switchBonus;
}

export interface SignSwapSessionSummary {
  readonly accuracy: number;
  readonly swapAccuracy: number | null;
  readonly switchAccuracy: number | null;
  readonly stayAccuracy: number | null;
  readonly literalTrapCount: number;
  readonly meanReactionMs: number | null;
  readonly meanSwitchCorrectRtMs: number | null;
  readonly meanStayCorrectRtMs: number | null;
  /** Rogers & Monsell switch cost: `meanSwitchCorrectRt - meanStayCorrectRt`. */
  readonly switchCostMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: SignSwapSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): SignSwapSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const swapAccuracy = stats.swapTotal > 0 ? stats.swapCorrect / stats.swapTotal : null;
  const switchAccuracy = stats.switchTotal > 0 ? stats.switchCorrect / stats.switchTotal : null;
  const stayAccuracy = stats.stayTotal > 0 ? stats.stayCorrect / stats.stayTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);
  const meanSwitchCorrectRtMs = meanOf(stats.switchCorrectReactionTimesMs);
  const meanStayCorrectRtMs = meanOf(stats.stayCorrectReactionTimesMs);
  const switchCostMs =
    meanSwitchCorrectRtMs !== null && meanStayCorrectRtMs !== null
      ? meanSwitchCorrectRtMs - meanStayCorrectRtMs
      : null;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      swapAccuracy,
      switchAccuracy,
      stayAccuracy,
      literalTrapCount: stats.literalTrapCount,
      meanReactionMs,
      meanSwitchCorrectRtMs,
      meanStayCorrectRtMs,
      switchCostMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 700) / Math.max(1200, config.roundTimeMs - 700));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const swapScore = swapAccuracy ?? accuracy;

  const normalizedResult = clamp01(
    accuracy * 0.56 + swapScore * 0.2 + speedScore * 0.14 + streakScore * 0.1,
  );

  return {
    accuracy,
    swapAccuracy,
    switchAccuracy,
    stayAccuracy,
    literalTrapCount: stats.literalTrapCount,
    meanReactionMs,
    meanSwitchCorrectRtMs,
    meanStayCorrectRtMs,
    switchCostMs,
    normalizedResult,
  };
}

export function createInitialSignSwapState(): SignSwapState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createSignSwapStaircase(),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordRoundOutcome(
  stats: SignSwapSessionStats,
  round: SignSwapRound,
  correct: boolean,
  timedOut: boolean,
  fellForLiteralTrap: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): SignSwapSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const switchCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isRuleSwitch
      ? [...stats.switchCorrectReactionTimesMs, reactionMs]
      : stats.switchCorrectReactionTimesMs;
  const stayCorrectReactionTimesMs =
    correct && reactionMs !== null && round.isRuleStay
      ? [...stats.stayCorrectReactionTimesMs, reactionMs]
      : stats.stayCorrectReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    swapCorrect: stats.swapCorrect + (round.isSwapTrial && correct ? 1 : 0),
    swapTotal: stats.swapTotal + (round.isSwapTrial ? 1 : 0),
    normalCorrect: stats.normalCorrect + (!round.isSwapTrial && correct ? 1 : 0),
    normalTotal: stats.normalTotal + (!round.isSwapTrial ? 1 : 0),
    literalTrapCount: stats.literalTrapCount + (fellForLiteralTrap ? 1 : 0),
    switchCorrect: stats.switchCorrect + (round.isRuleSwitch && correct ? 1 : 0),
    switchTotal: stats.switchTotal + (round.isRuleSwitch ? 1 : 0),
    stayCorrect: stats.stayCorrect + (round.isRuleStay && correct ? 1 : 0),
    stayTotal: stats.stayTotal + (round.isRuleStay ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
    switchCorrectReactionTimesMs,
    stayCorrectReactionTimesMs,
  };
}

function adaptiveConfigFromLevel(
  baseConfig: DifficultyConfig,
  level: number,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getSignSwapAdaptiveLevel(level);
  return {
    ...baseConfig,
    roundTimeMs: stepCfg.roundTimeMs,
    minOperand: stepCfg.minOperand,
    maxOperand: stepCfg.maxOperand,
    allowedRules: stepCfg.allowedRules,
    includeNormalRule: stepCfg.includeNormalRule,
    switchIntervalMin: stepCfg.switchIntervalMin,
    switchIntervalMax: stepCfg.switchIntervalMax,
    switchProbability: stepCfg.switchProbability,
    closeLures: stepCfg.closeLures,
    challengeRating: computeSignSwapAdaptiveChallengeRating(level, levelsHistory),
  };
}

export function signSwapReducer(state: SignSwapState, action: SignSwapAction): SignSwapState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return {
        ...state,
        difficulty: action.level,
        config: difficultyConfigFor(action.level),
      };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const isAdaptive = state.difficulty === 'adaptive';
      const baseConfig = difficultyConfigFor(state.difficulty);
      const freshStaircase = createSignSwapStaircase(SIGN_SWAP_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly SignSwapRound[];
      if (isAdaptive) {
        const startStep = getSignSwapAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          minOperand: startStep.minOperand,
          maxOperand: startStep.maxOperand,
          allowedRules: startStep.allowedRules,
          includeNormalRule: startStep.includeNormalRule,
          switchIntervalMin: startStep.switchIntervalMin,
          switchIntervalMax: startStep.switchIntervalMax,
          switchProbability: startStep.switchProbability,
          closeLures: startStep.closeLures,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveSignSwapRound(action.seed, 0, freshStaircase.level, []),
        ];
      } else {
        const generated = generateSignSwapSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }
      const firstRound = rounds[0];
      const firstLimit = firstRound?.timeLimitMs ?? config.roundTimeMs;
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: freshStaircase,
        adaptiveLevelsHistory: isAdaptive ? [freshStaircase.level] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick': {
      if (state.phase !== 'playing' || state.paused) return state;
      const remaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
      if (remaining === state.roundRemainingMs) return state;
      return {
        ...state,
        roundRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }
      const reactionMs = Math.max(60, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.trueAnswer;
      const fellForLiteralTrap =
        !isCorrect && round.hasLiteralTrap && action.choice === round.literalAnswer;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepSignSwapStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          fellForLiteralTrap,
          reactionMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenAnswer: action.choice,
          expectedAnswer: round.trueAnswer,
          fellForLiteralTrap,
          pointsEarned,
          reactionMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepSignSwapStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(
              state.config,
              nextStaircase.level,
              state.adaptiveLevelsHistory,
            )
          : state.config;
      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, false, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenAnswer: null,
          expectedAnswer: round.trueAnswer,
          fellForLiteralTrap: false,
          pointsEarned: 0,
          reactionMs: null,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      const totalPlanned = state.config.rounds;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }
      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveSignSwapRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.rounds,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }
      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }
      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.roundDeadlineMs - action.nowMs)
          : state.roundRemainingMs;
      return {
        ...state,
        paused: true,
        roundRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && round) {
        const elapsedBeforePause = Math.max(0, round.timeLimitMs - state.roundRemainingMs);
        return {
          ...state,
          paused: false,
          roundStartedAtMs: action.nowMs - elapsedBeforePause,
          roundDeadlineMs: action.nowMs + state.roundRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.rounds;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.15));
      const swapTotal = Math.max(2, Math.floor(total * 0.8));
      const normalTotal = Math.max(0, total - swapTotal);
      const swapCorrect = isWin ? swapTotal : 0;
      const normalCorrect = isWin ? normalTotal : Math.min(normalTotal, correct);
      const switchTotal = Math.max(2, Math.floor((total - 1) / 3));
      const stayTotal = Math.max(1, total - 1 - switchTotal);
      const switchCorrect = isWin ? switchTotal : 0;
      const stayCorrect = isWin ? stayTotal : Math.min(stayTotal, correct);
      const syntheticStats: SignSwapSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 195 : correct * 105,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        swapCorrect,
        swapTotal,
        normalCorrect,
        normalTotal,
        literalTrapCount: isWin ? 0 : Math.max(1, Math.floor((total - correct) * 0.6)),
        switchCorrect,
        switchTotal,
        stayCorrect,
        stayTotal,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [940, 1080, 1180] : [2680, 3120],
        switchCorrectReactionTimesMs: isWin ? [1260, 1300] : [3200],
        stayCorrectReactionTimesMs: isWin ? [960, 1000] : [2600],
      };
      const forcedAdaptiveLevel = isWin ? SIGN_SWAP_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createSignSwapStaircase(forcedAdaptiveLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? adaptiveConfigFromLevel(state.config, forcedAdaptiveLevel, [])
          : state.config;
      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.15,
      };
    }

    case 'persist-started':
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };

    case 'persist-succeeded':
      return {
        ...state,
        persistState: 'succeeded',
        persistedXp: action.xp,
        persistedCoins: action.coins,
        lastError: null,
      };

    case 'persist-failed':
      return {
        ...state,
        persistState: 'failed',
        persistedXp: action.xp,
        persistedCoins: 0,
        lastError: action.error,
      };

    default:
      return assertExhaustive(action, `${GAME_ID}:signSwapReducer`);
  }
}
