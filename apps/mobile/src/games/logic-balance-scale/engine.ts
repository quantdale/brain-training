/**
 * Brass Scales — deterministic Visual Algebraic Gem-Weight Deduction engine.
 *
 * Generates 2-gem and 3-gem balanced linear systems across a 7-level adaptive
 * staircase (2-up / 1-down via `@/sdk/adaptive`), mathematically verifies each
 * system has a non-zero determinant and unique positive integer solution via
 * `verifyUniqueSolution`, and manages pause-safe timing, scoring, and stats.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

type BalanceRng = ReturnType<typeof createRng>;

export const GAME_ID = 'logic-balance-scale';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type GemKind = 'ruby' | 'sapphire' | 'emerald' | 'topaz' | 'amethyst';

export const GEM_KINDS: readonly GemKind[] = [
  'ruby',
  'sapphire',
  'emerald',
  'topaz',
  'amethyst',
] as const;

export interface GemVisualSpec {
  readonly kind: GemKind;
  readonly label: string;
  readonly shape: 'hexagon' | 'diamond' | 'triangle' | 'circle' | 'star';
  readonly fill: string;
  readonly highlight: string;
  readonly rim: string;
}

export const GEM_SPECS: Readonly<Record<GemKind, GemVisualSpec>> = {
  ruby: {
    kind: 'ruby',
    label: 'Ruby',
    shape: 'hexagon',
    fill: '#E11D48',
    highlight: '#FDA4AF',
    rim: '#881337',
  },
  sapphire: {
    kind: 'sapphire',
    label: 'Sapphire',
    shape: 'diamond',
    fill: '#2563EB',
    highlight: '#93C5FD',
    rim: '#1E3A8A',
  },
  emerald: {
    kind: 'emerald',
    label: 'Emerald',
    shape: 'triangle',
    fill: '#059669',
    highlight: '#6EE7B7',
    rim: '#064E3B',
  },
  topaz: {
    kind: 'topaz',
    label: 'Topaz',
    shape: 'circle',
    fill: '#D97706',
    highlight: '#FDE68A',
    rim: '#78350F',
  },
  amethyst: {
    kind: 'amethyst',
    label: 'Amethyst',
    shape: 'star',
    fill: '#7C3AED',
    highlight: '#DDD6FE',
    rim: '#4C1D95',
  },
};

export interface GemTerm {
  readonly gem: GemKind;
  readonly coefficient: number;
}

export interface ScaleEquation {
  readonly id: string;
  readonly terms: readonly GemTerm[];
  readonly total: number;
}

export interface ScaleTarget {
  readonly terms: readonly GemTerm[];
}

export interface UniqueSolutionVerification {
  readonly valid: boolean;
  readonly determinant: number;
  readonly weights: Readonly<Partial<Record<GemKind, number>>> | null;
  readonly targetValue: number | null;
}

export interface BalanceRound {
  readonly index: number;
  readonly tierLevel: number;
  readonly activeGems: readonly GemKind[];
  readonly weights: Readonly<Partial<Record<GemKind, number>>>;
  readonly equations: readonly ScaleEquation[];
  readonly target: ScaleTarget;
  readonly expectedAnswer: number;
  readonly choices: readonly number[];
  readonly isCoupled: boolean;
  readonly isCompositeTarget: boolean;
  readonly timeLimitMs: number;
}

export interface BalanceAdaptiveLevelConfig {
  readonly level: number;
  readonly gemCount: 2 | 3;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
  readonly isCoupled: boolean;
  readonly isCompositeTarget: boolean;
}

export const BALANCE_ADAPTIVE_START_LEVEL = 2;

export const BALANCE_STAIRCASE_CONFIG: StaircaseConfig = {
  rule: '2-up-1-down',
  maxTier: 6,
};

/**
 * 7-step 2-up / 1-down adaptive staircase for Brass Scales.
 * Progresses from 2-gem direct equations through 3-gem chains, mixed
 * coefficients, composite queries, and cyclic coupled linear systems.
 */
export const BALANCE_ADAPTIVE_LEVELS: readonly BalanceAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    gemCount: 2,
    roundTimeMs: 14000,
    challengeRating: 0.16,
    isCoupled: false,
    isCompositeTarget: false,
  },
  {
    level: 1,
    gemCount: 2,
    roundTimeMs: 13000,
    challengeRating: 0.30,
    isCoupled: false,
    isCompositeTarget: false,
  },
  {
    level: 2,
    gemCount: 3,
    roundTimeMs: 14000,
    challengeRating: 0.46,
    isCoupled: false,
    isCompositeTarget: false,
  },
  {
    level: 3,
    gemCount: 3,
    roundTimeMs: 15000,
    challengeRating: 0.62,
    isCoupled: false,
    isCompositeTarget: false,
  },
  {
    level: 4,
    gemCount: 3,
    roundTimeMs: 15000,
    challengeRating: 0.76,
    isCoupled: false,
    isCompositeTarget: true,
  },
  {
    level: 5,
    gemCount: 3,
    roundTimeMs: 16000,
    challengeRating: 0.88,
    isCoupled: true,
    isCompositeTarget: false,
  },
  {
    level: 6,
    gemCount: 3,
    roundTimeMs: 15000,
    challengeRating: 1.0,
    isCoupled: true,
    isCompositeTarget: true,
  },
]);

export function getBalanceAdaptiveLevel(level: number): BalanceAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(BALANCE_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return BALANCE_ADAPTIVE_LEVELS[clamped];
}

export function createInitialBalanceStaircase(
  startLevel = BALANCE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, BALANCE_STAIRCASE_CONFIG);
}

export function stepBalanceStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeBalanceAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getBalanceAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getBalanceAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tierSchedule: readonly number[];
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundTimeMs: 14000,
        tierSchedule: [0, 0, 0, 1, 1, 1, 2, 2],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundTimeMs: 14500,
        tierSchedule: [0, 1, 1, 2, 2, 2, 3, 3, 4, 4],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        roundTimeMs: 15000,
        tierSchedule: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundTimeMs: 15000,
        tierSchedule: [3, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundTimeMs: getBalanceAdaptiveLevel(BALANCE_ADAPTIVE_START_LEVEL).roundTimeMs,
        tierSchedule: [BALANCE_ADAPTIVE_START_LEVEL],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

/** Exact integer determinant for 1x1, 2x2, or 3x3 integer matrices. */
function determinantSmall(matrix: readonly (readonly number[])[]): number {
  const n = matrix.length;
  if (n === 1) {
    return matrix[0][0];
  }
  if (n === 2) {
    return matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0];
  }
  if (n === 3) {
    const [a, b, c] = matrix[0];
    const [d, e, f] = matrix[1];
    const [g, h, i] = matrix[2];
    return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  }
  // Fallback cofactor expansion for higher dimensions if ever introduced.
  let det = 0;
  for (let col = 0; col < n; col += 1) {
    const coeff = matrix[0][col];
    if (coeff === 0) continue;
    const minor = matrix.slice(1).map((row) => row.filter((_, c) => c !== col));
    det += (col % 2 === 0 ? 1 : -1) * coeff * determinantSmall(minor);
  }
  return det;
}

/**
 * Deterministic exact linear-algebra solver that verifies an equation system
 * has a non-zero determinant, yields unique positive integer weights for every
 * gem, and reproduces the exact integer target value.
 */
export function verifyUniqueSolution(
  equations: readonly ScaleEquation[],
  target: ScaleTarget,
): UniqueSolutionVerification {
  const vars: GemKind[] = [];
  const varIndex = new Map<GemKind, number>();

  for (const eq of equations) {
    for (const term of eq.terms) {
      if (!varIndex.has(term.gem)) {
        varIndex.set(term.gem, vars.length);
        vars.push(term.gem);
      }
    }
  }

  const n = vars.length;
  if (n === 0 || equations.length !== n) {
    return { valid: false, determinant: 0, weights: null, targetValue: null };
  }

  // Every target gem must belong to the solved equation system.
  for (const term of target.terms) {
    if (!varIndex.has(term.gem) || !Number.isInteger(term.coefficient) || term.coefficient <= 0) {
      return { valid: false, determinant: 0, weights: null, targetValue: null };
    }
  }

  const matrix: number[][] = equations.map((eq) => {
    const row = new Array<number>(n).fill(0);
    for (const term of eq.terms) {
      const idx = varIndex.get(term.gem);
      if (idx !== undefined) {
        row[idx] += term.coefficient;
      }
    }
    return row;
  });

  const rhs = equations.map((eq) => eq.total);
  const det = determinantSmall(matrix);
  if (det === 0) {
    return { valid: false, determinant: 0, weights: null, targetValue: null };
  }

  // Exact Cramer's rule solution ensures zero floating-point drift.
  const solvedWeights: Partial<Record<GemKind, number>> = {};
  for (let col = 0; col < n; col += 1) {
    const substituted = matrix.map((row, rIdx) =>
      row.map((val, cIdx) => (cIdx === col ? rhs[rIdx] : val)),
    );
    const detCol = determinantSmall(substituted);
    if (detCol % det !== 0) {
      return { valid: false, determinant: det, weights: null, targetValue: null };
    }
    const weight = detCol / det;
    if (!Number.isInteger(weight) || weight <= 0) {
      return { valid: false, determinant: det, weights: null, targetValue: null };
    }
    solvedWeights[vars[col]] = weight;
  }

  // Independently verify every equation against the solved weights.
  for (let r = 0; r < n; r += 1) {
    let lhsSum = 0;
    for (const term of equations[r].terms) {
      lhsSum += term.coefficient * (solvedWeights[term.gem] ?? 0);
    }
    if (lhsSum !== equations[r].total) {
      return { valid: false, determinant: det, weights: null, targetValue: null };
    }
  }

  let targetValue = 0;
  for (const term of target.terms) {
    targetValue += term.coefficient * (solvedWeights[term.gem] ?? 0);
  }
  if (!Number.isInteger(targetValue) || targetValue <= 0) {
    return { valid: false, determinant: det, weights: null, targetValue: null };
  }

  return {
    valid: true,
    determinant: det,
    weights: solvedWeights,
    targetValue,
  };
}

function evalTerms(
  terms: readonly GemTerm[],
  weights: Readonly<Partial<Record<GemKind, number>>>,
): number {
  let sum = 0;
  for (const term of terms) {
    sum += term.coefficient * (weights[term.gem] ?? 0);
  }
  return sum;
}

function makeEquation(
  id: string,
  terms: readonly GemTerm[],
  weights: Readonly<Partial<Record<GemKind, number>>>,
): ScaleEquation {
  return {
    id,
    terms,
    total: evalTerms(terms, weights),
  };
}

function pickDistinctWeights(
  rng: BalanceRng,
  count: number,
  minWeight: number,
  maxWeight: number,
): number[] {
  const pool: number[] = [];
  for (let w = minWeight; w <= maxWeight; w += 1) {
    pool.push(w);
  }
  const shuffled = rng.shuffle(pool);
  return shuffled.slice(0, count);
}

/**
 * Construct 4 strictly positive, distinct integer choices including the exact
 * expected answer alongside plausible off-by-1..3 and single-step trap values.
 */
export function buildAnswerChoices(
  rng: BalanceRng,
  expectedAnswer: number,
  trapCandidates: readonly number[],
): readonly number[] {
  const nearOffsets = rng.shuffle([-3, -2, -1, 1, 2, 3]);
  const trapPool = rng.shuffle(
    trapCandidates.filter(
      (n) =>
        Number.isInteger(n) &&
        n >= 1 &&
        n !== expectedAnswer &&
        Math.abs(n - expectedAnswer) <= Math.max(6, Math.round(expectedAnswer * 0.45)),
    ),
  );

  const distractors: number[] = [];
  const used = new Set<number>([expectedAnswer]);

  // Include at most 1 plausible algebraic slip trap first so distractors feel smart.
  for (const trap of trapPool) {
    if (distractors.length >= 1) break;
    if (!used.has(trap)) {
      used.add(trap);
      distractors.push(trap);
    }
  }

  // Fill remaining slots with close ±1, ±2, ±3 integers.
  for (const delta of nearOffsets) {
    if (distractors.length >= 3) break;
    const candidate = expectedAnswer + delta;
    if (candidate >= 1 && !used.has(candidate)) {
      used.add(candidate);
      distractors.push(candidate);
    }
  }

  // Deterministic upward fallback if expectedAnswer is near 1.
  let fallbackStep = 4;
  while (distractors.length < 3) {
    const candidate = expectedAnswer + fallbackStep;
    if (!used.has(candidate)) {
      used.add(candidate);
      distractors.push(candidate);
    }
    fallbackStep += 1;
  }

  return rng.shuffle([expectedAnswer, ...distractors]);
}

/**
 * Generate a single deterministic, mathematically verified Brass Scales round
 * at the requested tier level (0..6).
 */
export function generateBalanceRound(
  seed: string,
  roundIndex: number,
  tierLevel: number,
  namespace: string = 'fixed',
): BalanceRound {
  const stepCfg = getBalanceAdaptiveLevel(tierLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const shuffledGems = rng.shuffle(GEM_KINDS);
  const activeGems = shuffledGems.slice(0, stepCfg.gemCount);
  const [gemA, gemB, gemC] = activeGems;

  const maxWeight = stepCfg.level <= 1 ? 12 : stepCfg.level <= 4 ? 15 : 18;
  const rawWeights = pickDistinctWeights(rng, stepCfg.gemCount, 2, maxWeight);
  const weights: Partial<Record<GemKind, number>> = {
    [gemA]: rawWeights[0],
    [gemB]: rawWeights[1],
  };
  if (gemC) {
    weights[gemC] = rawWeights[2];
  }

  const wA = rawWeights[0];
  const wB = rawWeights[1];
  const wC = rawWeights[2] ?? 0;

  let equations: ScaleEquation[];
  let target: ScaleTarget;
  let isCoupled = false;
  let isCompositeTarget = false;
  const trapCandidates: number[] = [];

  switch (stepCfg.level) {
    case 0: {
      // 2 gems: direct A + A = n, A + B = m, ask B
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemA, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = { terms: [{ gem: gemB, coefficient: 1 }] };
      trapCandidates.push(wA, wB + 2, Math.abs(wB - wA) || wB + 1);
      break;
    }

    case 1: {
      // 2 gems: 2A = n, A + 2B = m (or A + B = m), ask B
      const useDoubleB = rng.next() < 0.65;
      equations = [
        makeEquation('eq-0', [{ gem: gemA, coefficient: 2 }], weights),
        makeEquation(
          'eq-1',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: useDoubleB ? 2 : 1 },
          ],
          weights,
        ),
      ];
      target = { terms: [{ gem: gemB, coefficient: 1 }] };
      trapCandidates.push(wA, useDoubleB ? wB * 2 : wA + wB, wB + 2);
      break;
    }

    case 2: {
      // 3 gems chained: A + A = n, A + B = m, B + C = k, ask C
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemA, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-2',
          [
            { gem: gemB, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = { terms: [{ gem: gemC, coefficient: 1 }] };
      trapCandidates.push(wB, wA, wC + 2, wC - 2);
      break;
    }

    case 3: {
      // 3 gems with mixed coefficients & bottom anchor: 2A + B = m, B + C = k (or A + C = k), A + A = n, ask C
      const useBridgeB = rng.next() < 0.7;
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 2 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: useBridgeB ? gemB : gemA, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-2',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemA, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = { terms: [{ gem: gemC, coefficient: 1 }] };
      trapCandidates.push(wB, wC + wA, Math.abs(wC - 2), wC + 2);
      break;
    }

    case 4: {
      // 3 gems chained, ask composite A + C = ? (or 2 × C = ?)
      const askDoubleC = rng.next() < 0.25;
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemA, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-2',
          [
            { gem: gemB, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = askDoubleC
        ? { terms: [{ gem: gemC, coefficient: 2 }] }
        : {
            terms: [
              { gem: gemA, coefficient: 1 },
              { gem: gemC, coefficient: 1 },
            ],
          };
      isCompositeTarget = true;
      trapCandidates.push(wB + wC, wA + wB, wC, wA + wC + 2);
      break;
    }

    case 5: {
      // 3 gems coupled (cyclic sum): A + B = n, B + C = m, A + C = k, ask C or A + B + C
      const askSumAll = rng.next() < 0.4;
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: gemB, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-2',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = askSumAll
        ? {
            terms: [
              { gem: gemA, coefficient: 1 },
              { gem: gemB, coefficient: 1 },
              { gem: gemC, coefficient: 1 },
            ],
          }
        : { terms: [{ gem: gemC, coefficient: 1 }] };
      isCoupled = true;
      isCompositeTarget = askSumAll;
      trapCandidates.push(
        askSumAll ? wA + wB + wC + 2 : wB,
        askSumAll ? wA + wB + wC - 2 : wA,
        askSumAll ? wA + wB + wC + 1 : wC + 2,
      );
      break;
    }

    default: {
      // Level 6: 3 gems coupled + composite target B + 2C = ?
      equations = [
        makeEquation(
          'eq-0',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemB, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-1',
          [
            { gem: gemB, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
        makeEquation(
          'eq-2',
          [
            { gem: gemA, coefficient: 1 },
            { gem: gemC, coefficient: 1 },
          ],
          weights,
        ),
      ];
      target = {
        terms: [
          { gem: gemB, coefficient: 1 },
          { gem: gemC, coefficient: 2 },
        ],
      };
      isCoupled = true;
      isCompositeTarget = true;
      trapCandidates.push(wB + wC, wA + 2 * wC, 2 * wB + wC, wB + 2 * wC + 2);
      break;
    }
  }

  const verified = verifyUniqueSolution(equations, target);
  if (!verified.valid || verified.targetValue === null) {
    throw new Error(
      `${GAME_ID}: generated non-unique linear system at tier ${stepCfg.level} (det=${verified.determinant})`,
    );
  }

  const expectedAnswer = verified.targetValue;
  const choices = buildAnswerChoices(rng, expectedAnswer, trapCandidates);

  return {
    index: roundIndex,
    tierLevel: stepCfg.level,
    activeGems,
    weights,
    equations,
    target,
    expectedAnswer,
    choices,
    isCoupled,
    isCompositeTarget,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveBalanceRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): BalanceRound {
  return generateBalanceRound(seed, roundIndex, adaptiveLevel, 'adaptive');
}

/**
 * Deterministic seeded generator for a full non-adaptive Brass Scales session.
 */
export function generateBalanceSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly BalanceRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: BalanceRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    const tier =
      config.tierSchedule[Math.min(i, config.tierSchedule.length - 1)] ??
      BALANCE_ADAPTIVE_START_LEVEL;
    rounds.push(generateBalanceRound(seed, i, tier, level));
  }
  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenAnswer: number | null;
  readonly expectedAnswer: number;
  readonly pointsEarned: number;
  readonly solveTimeMs: number | null;
}

export interface BalanceSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly coupledCorrect: number;
  readonly coupledTotal: number;
  readonly compositeCorrect: number;
  readonly compositeTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
}

export type BrassScalesPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface BrassScalesState {
  readonly phase: BrassScalesPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly BalanceRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: BalanceSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type BrassScalesAction =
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

export function createEmptyStats(): BalanceSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    coupledCorrect: 0,
    coupledTotal: 0,
    compositeCorrect: 0,
    compositeTotal: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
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
  round: BalanceRound,
  solveTimeMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - solveTimeMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const tierBonus = round.tierLevel * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface BalanceSessionSummary {
  readonly accuracy: number;
  readonly coupledAccuracy: number | null;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: BalanceSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): BalanceSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const coupledAccuracy =
    stats.coupledTotal > 0 ? stats.coupledCorrect / stats.coupledTotal : null;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      coupledAccuracy,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanSolveMs === null
      ? 0
      : clamp01(1 - (meanSolveMs - 1500) / Math.max(2000, config.roundTimeMs - 1500));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const normalizedResult = clamp01(accuracy * 0.75 + speedScore * 0.15 + streakScore * 0.1);

  return {
    accuracy,
    coupledAccuracy,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialBrassScalesState(): BrassScalesState {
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
    staircase: createInitialBalanceStaircase(BALANCE_ADAPTIVE_START_LEVEL),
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
  stats: BalanceSessionStats,
  round: BalanceRound,
  correct: boolean,
  timedOut: boolean,
  solveTimeMs: number | null,
  pointsEarned: number,
): BalanceSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const solveTimesMs =
    solveTimeMs !== null ? [...stats.solveTimesMs, solveTimeMs] : stats.solveTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    coupledCorrect: stats.coupledCorrect + (round.isCoupled && correct ? 1 : 0),
    coupledTotal: stats.coupledTotal + (round.isCoupled ? 1 : 0),
    compositeCorrect: stats.compositeCorrect + (round.isCompositeTarget && correct ? 1 : 0),
    compositeTotal: stats.compositeTotal + (round.isCompositeTarget ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    solveTimesMs,
  };
}

export function brassScalesReducer(
  state: BrassScalesState,
  action: BrassScalesAction,
): BrassScalesState {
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
      const startStaircase = createInitialBalanceStaircase(BALANCE_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly BalanceRound[];
      if (isAdaptive) {
        const startStep = getBalanceAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveBalanceRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateBalanceSession(action.seed, state.difficulty);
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
        staircase: startStaircase,
        adaptiveLevelsHistory: isAdaptive ? [startStaircase.level] : [],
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
      const solveTimeMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expectedAnswer;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, solveTimeMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepBalanceStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getBalanceAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeBalanceAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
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
          solveTimeMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenAnswer: action.choice,
          expectedAnswer: round.expectedAnswer,
          pointsEarned,
          solveTimeMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepBalanceStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getBalanceAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeBalanceAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenAnswer: null,
          expectedAnswer: round.expectedAnswer,
          pointsEarned: 0,
          solveTimeMs: null,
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
        const nextAdaptiveRound = generateAdaptiveBalanceRound(
          state.seed,
          nextIndex,
          state.staircase.level,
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: BalanceSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 210 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        coupledCorrect: isWin ? 2 : 0,
        coupledTotal: 2,
        compositeCorrect: isWin ? 3 : 0,
        compositeTotal: 3,
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [3100, 3400, 2900] : [9800, 11200],
      };
      const forcedLevel = isWin ? BALANCE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getBalanceAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase:
          state.difficulty === 'adaptive'
            ? createInitialBalanceStaircase(forcedLevel)
            : state.staircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.16,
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
      return assertExhaustive(action, `${GAME_ID}:brassScalesReducer`);
  }
}
