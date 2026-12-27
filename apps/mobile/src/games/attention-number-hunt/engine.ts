/**
 * Twin Digits (`attention-number-hunt`) — Unique Duplicate-Pair Visual Scan engine.
 *
 * Each round renders a 3×4 (12 tiles), 4×4 (16 tiles), or 4×5 (20 tiles) code
 * grid containing EXACTLY ONE identical twin pair (`pairIndices: [i, j]`).
 * Every other tile on the board holds a strictly unique code, with upper tiers
 * seeding high-similarity transposed and single-character visual-confusable
 * lures around the twin code.
 *
 * Adaptive mode drives a live 7-level (0..6) 2-up / 1-down staircase via
 * `@/sdk/adaptive`.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import {
  challengeRatingForDifficulty,
  clamp01,
} from '@/components/game-host/studio-persist';

export const GAME_ID = 'attention-number-hunt';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export const PAIR_MATCH_BASE_POINTS = 140;
export const MISMATCH_PENALTY = 20;

export type BoardCols = 3 | 4;
export type BoardRows = 4 | 5;

export type CodeFormat =
  | 'two-digit'
  | 'two-digit-transposed'
  | 'three-digit'
  | 'three-alnum';

export interface CodeTile {
  readonly id: string;
  /** Zero-based flat index in row-major order (`0 .. cols * rows - 1`). */
  readonly index: number;
  readonly row: number;
  readonly col: number;
  readonly code: string;
  readonly isTwin: boolean;
}

export interface TwinDigitsRound {
  readonly index: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly codeFormat: CodeFormat;
  /** Exact duplicate code appearing on exactly two tiles. */
  readonly twinCode: string;
  /** Sorted pair of tile indices `[i, j]` (`i < j`) holding `twinCode`. */
  readonly pairIndices: readonly [number, number];
  /** Transposed permutations of `twinCode` placed on the board as decoys. */
  readonly transposedLures: readonly string[];
  /** Visual-confusable / near-neighbor decoys placed on the board. */
  readonly confusableLures: readonly string[];
  readonly roundLimitMs: number;
  readonly maxMistakes: number;
  readonly tiles: readonly CodeTile[];
}

export interface DifficultyRoundSpec {
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly codeFormat: CodeFormat;
  readonly transposedLureCount: number;
  readonly confusableLureCount: number;
  readonly roundLimitMs: number;
  readonly maxMistakes: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly minTiles: number;
  readonly maxTiles: number;
  readonly roundLimitMs: number;
  readonly maxMistakes: number;
  readonly challengeRating: number;
  readonly roundPlan: readonly DifficultyRoundSpec[];
}

export interface TwinDigitsAdaptiveLevelConfig {
  readonly level: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly codeFormat: CodeFormat;
  readonly transposedLureCount: number;
  readonly confusableLureCount: number;
  readonly roundLimitMs: number;
  readonly maxMistakes: number;
  readonly challengeRating: number;
}

export const TWIN_DIGITS_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level 2-up / 1-down adaptive staircase (levels 0..6, starting at level 2).
 * Scales tile count (`12, 12, 16, 16, 16, 20, 20`), code format, `roundLimitMs`
 * (`14000 → 8500`), and live `challengeRating` (`0.22 → 0.94`).
 */
export const TWIN_DIGITS_ADAPTIVE_LEVELS: readonly TwinDigitsAdaptiveLevelConfig[] =
  Object.freeze([
    {
      level: 0,
      cols: 3,
      rows: 4,
      codeFormat: 'two-digit',
      transposedLureCount: 0,
      confusableLureCount: 2,
      roundLimitMs: 14_000,
      maxMistakes: 3,
      challengeRating: 0.22,
    },
    {
      level: 1,
      cols: 3,
      rows: 4,
      codeFormat: 'two-digit-transposed',
      transposedLureCount: 1,
      confusableLureCount: 3,
      roundLimitMs: 13_000,
      maxMistakes: 3,
      challengeRating: 0.34,
    },
    {
      level: 2,
      cols: 4,
      rows: 4,
      codeFormat: 'two-digit-transposed',
      transposedLureCount: 1,
      confusableLureCount: 4,
      roundLimitMs: 12_000,
      maxMistakes: 3,
      challengeRating: 0.46,
    },
    {
      level: 3,
      cols: 4,
      rows: 4,
      codeFormat: 'three-digit',
      transposedLureCount: 2,
      confusableLureCount: 4,
      roundLimitMs: 11_000,
      maxMistakes: 3,
      challengeRating: 0.58,
    },
    {
      level: 4,
      cols: 4,
      rows: 4,
      codeFormat: 'three-alnum',
      transposedLureCount: 2,
      confusableLureCount: 5,
      roundLimitMs: 10_200,
      maxMistakes: 3,
      challengeRating: 0.7,
    },
    {
      level: 5,
      cols: 4,
      rows: 5,
      codeFormat: 'three-alnum',
      transposedLureCount: 2,
      confusableLureCount: 6,
      roundLimitMs: 9_300,
      maxMistakes: 3,
      challengeRating: 0.82,
    },
    {
      level: 6,
      cols: 4,
      rows: 5,
      codeFormat: 'three-alnum',
      transposedLureCount: 3,
      confusableLureCount: 7,
      roundLimitMs: 8_500,
      maxMistakes: 3,
      challengeRating: 0.94,
    },
  ]);

export type RoundFeedbackKind = 'matched' | 'timeout' | 'max-mistakes';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly twinCode: string;
  readonly pointsEarned: number;
  readonly roundMistakes: number;
  readonly elapsedMs: number;
}

export interface TwinDigitsSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCleared: number;
  readonly roundsTimedOut: number;
  readonly roundsFailedMistakes: number;
  readonly cleanRounds: number;
  readonly falsePairTaps: number;
  readonly scanTimesMs: readonly number[];
  readonly meanScanMs: number | null;
}

export type TwinDigitsPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface TwinDigitsState {
  readonly phase: TwinDigitsPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly TwinDigitsRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly selectedTileId: string | null;
  readonly matchedTileIds: readonly string[];
  readonly mismatchTileIds: readonly string[];
  readonly mismatchFlashSeq: number;
  readonly roundMistakes: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: TwinDigitsSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type TwinDigitsAction =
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
  | { readonly type: 'tap-tile'; readonly tileId: string; readonly nowMs: number }
  | { readonly type: 'clear-mismatch-flash' }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

const NON_ZERO_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const ALL_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** Crisp alphanumeric symbols excluding `0/O/1/I/L` ambiguity for clean typography. */
const ALNUM_LETTERS = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'K',
  'M',
  'N',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'V',
  'W',
  'X',
  'Z',
] as const;

const ALNUM_DIGITS = ['2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** High-similarity character substitution table for visual-confusable decoys. */
const CONFUSABLE_MAP: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '0': ['8', '6', '9'],
  '1': ['7', '4', '2'],
  '2': ['5', '7', 'Z', '3'],
  '3': ['8', '5', 'B', 'E'],
  '4': ['1', '7', '9', 'A'],
  '5': ['2', '6', '3', 'S'],
  '6': ['9', '8', '5', 'G'],
  '7': ['1', '4', '2', 'T'],
  '8': ['3', '6', '9', 'B'],
  '9': ['6', '8', '4', 'P'],
  A: ['4', 'H', 'V', 'R'],
  B: ['8', 'R', 'P', 'D'],
  C: ['G', 'Q', 'E', '6'],
  D: ['B', 'P', 'Q', 'R'],
  E: ['F', '3', 'C', 'B'],
  F: ['E', 'P', 'T', 'K'],
  G: ['6', 'C', 'Q', '8'],
  H: ['M', 'N', 'A', 'K'],
  K: ['X', 'R', 'H', 'F'],
  M: ['N', 'W', 'H', 'V'],
  N: ['M', 'H', 'W', 'V'],
  P: ['R', 'B', 'F', 'D'],
  Q: ['G', 'C', 'D', '9'],
  R: ['P', 'B', 'K', 'D'],
  S: ['5', '8', 'Z', '3'],
  T: ['7', 'F', 'E', '4'],
  V: ['W', 'M', 'A', 'X'],
  W: ['M', 'V', 'N', 'H'],
  X: ['K', 'V', 'Z', 'H'],
  Z: ['2', 'S', '7', 'X'],
});

export function getTwinDigitsAdaptiveLevel(level: number): TwinDigitsAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(TWIN_DIGITS_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return TWIN_DIGITS_ADAPTIVE_LEVELS[clamped];
}

export function createTwinDigitsStaircase(
  startLevel = TWIN_DIGITS_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, {
    rule: '2-up-1-down',
    maxTier: TWIN_DIGITS_ADAPTIVE_LEVELS.length - 1,
  });
}

/**
 * Advance the 2-up / 1-down staircase: a round passes when the twin pair is
 * matched cleanly (`roundMistakes === 0`) before timeout.
 */
export function stepTwinDigitsAdaptiveStaircase(
  staircase: StaircaseState,
  clearedBeforeTimeout: boolean,
  roundMistakes: number,
): StaircaseState {
  const passed = clearedBeforeTimeout && roundMistakes === 0;
  return stepStaircase(staircase, passed);
}

export function computeTwinDigitsAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getTwinDigitsAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getTwinDigitsAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        minTiles: 12,
        maxTiles: 12,
        roundLimitMs: 13_500,
        maxMistakes: 4,
        challengeRating: challengeRatingForDifficulty('easy'),
        roundPlan: [
          { cols: 3, rows: 4, codeFormat: 'two-digit', transposedLureCount: 0, confusableLureCount: 2, roundLimitMs: 14_000, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit', transposedLureCount: 0, confusableLureCount: 2, roundLimitMs: 14_000, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit', transposedLureCount: 0, confusableLureCount: 2, roundLimitMs: 13_500, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit', transposedLureCount: 0, confusableLureCount: 3, roundLimitMs: 13_500, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 13_500, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 13_000, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 13_000, maxMistakes: 4 },
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 12_500, maxMistakes: 4 },
        ],
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        minTiles: 12,
        maxTiles: 16,
        roundLimitMs: 11_800,
        maxMistakes: 3,
        challengeRating: challengeRatingForDifficulty('normal'),
        roundPlan: [
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 12_500, maxMistakes: 3 },
          { cols: 3, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 3, roundLimitMs: 12_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 4, roundLimitMs: 12_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 4, roundLimitMs: 12_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'two-digit-transposed', transposedLureCount: 1, confusableLureCount: 4, roundLimitMs: 11_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 4, roundLimitMs: 11_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 4, roundLimitMs: 11_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 11_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 11_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 10_500, maxMistakes: 3 },
        ],
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 12,
        minTiles: 16,
        maxTiles: 20,
        roundLimitMs: 10_200,
        maxMistakes: 3,
        challengeRating: challengeRatingForDifficulty('hard'),
        roundPlan: [
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 4, roundLimitMs: 11_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 11_000, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 10_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 10_500, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 5, roundLimitMs: 10_200, maxMistakes: 3 },
          { cols: 4, rows: 4, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 6, roundLimitMs: 10_200, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-digit', transposedLureCount: 2, confusableLureCount: 6, roundLimitMs: 10_000, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-digit', transposedLureCount: 3, confusableLureCount: 6, roundLimitMs: 10_000, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 6, roundLimitMs: 9_800, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 6, roundLimitMs: 9_500, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 9_400, maxMistakes: 3 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 9_200, maxMistakes: 3 },
        ],
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        minTiles: 20,
        maxTiles: 20,
        roundLimitMs: 9_000,
        maxMistakes: 2,
        challengeRating: challengeRatingForDifficulty('expert'),
        roundPlan: [
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 6, roundLimitMs: 9_500, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 2, confusableLureCount: 6, roundLimitMs: 9_400, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 6, roundLimitMs: 9_200, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 6, roundLimitMs: 9_200, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 9_000, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 9_000, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 8_800, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 8_800, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 8_600, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 7, roundLimitMs: 8_600, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 8, roundLimitMs: 8_500, maxMistakes: 2 },
          { cols: 4, rows: 5, codeFormat: 'three-alnum', transposedLureCount: 3, confusableLureCount: 8, roundLimitMs: 8_500, maxMistakes: 2 },
        ],
      };
    case 'adaptive': {
      const start = getTwinDigitsAdaptiveLevel(TWIN_DIGITS_ADAPTIVE_START_LEVEL);
      return {
        level: 'adaptive',
        rounds: 10,
        minTiles: 12,
        maxTiles: 20,
        roundLimitMs: start.roundLimitMs,
        maxMistakes: start.maxMistakes,
        challengeRating: start.challengeRating,
        roundPlan: [],
      };
    }
  }
}

function generateTwinCode(
  format: CodeFormat,
  rng: ReturnType<typeof createRng>,
): string {
  switch (format) {
    case 'two-digit':
    case 'two-digit-transposed': {
      // Pick two distinct non-zero digits so transposing `ab` -> `ba` is always a valid 2-digit code.
      const digits = rng.shuffle([...NON_ZERO_DIGITS]);
      return `${digits[0]}${digits[1]}`;
    }
    case 'three-digit': {
      // Pick three distinct non-zero digits so every permutation is a valid distinct 3-digit code.
      const digits = rng.shuffle([...NON_ZERO_DIGITS]);
      return `${digits[0]}${digits[1]}${digits[2]}`;
    }
    case 'three-alnum': {
      // Structured Letter-Digit-Letter (e.g. `B8M`) with distinct characters so
      // transpositions (`8BM`, `BM8`, `M8B`) and confusable swaps (`B3M`, `B8N`) are crisp.
      const letters = rng.shuffle([...ALNUM_LETTERS]);
      const digit = ALNUM_DIGITS[rng.nextInt(ALNUM_DIGITS.length)];
      return `${letters[0]}${digit}${letters[1]}`;
    }
  }
}

function buildTransposedCandidates(
  twinCode: string,
  format: CodeFormat,
  rng: ReturnType<typeof createRng>,
): string[] {
  if (format === 'two-digit' || format === 'two-digit-transposed') {
    const rev = `${twinCode[1]}${twinCode[0]}`;
    return rev !== twinCode ? [rev] : [];
  }

  const [a, b, c] = twinCode.split('');
  const candidates = [
    `${b}${a}${c}`,
    `${a}${c}${b}`,
    `${c}${b}${a}`,
    `${b}${c}${a}`,
    `${c}${a}${b}`,
  ].filter((code) => code !== twinCode && (format === 'three-alnum' || code[0] !== '0'));

  return rng.shuffle(Array.from(new Set(candidates)));
}

function isDigitChar(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function buildConfusableCandidates(
  twinCode: string,
  format: CodeFormat,
  rng: ReturnType<typeof createRng>,
): string[] {
  const chars = twinCode.split('');
  const numericOnly = format !== 'three-alnum';
  const candidates: string[] = [];

  for (let pos = 0; pos < chars.length; pos += 1) {
    const base = chars[pos];
    const confusables = CONFUSABLE_MAP[base] ?? [];
    for (const replacement of confusables) {
      if (numericOnly && !isDigitChar(replacement)) continue;
      if (numericOnly && pos === 0 && replacement === '0') continue;
      const mutated = [...chars];
      mutated[pos] = replacement;
      const joined = mutated.join('');
      if (joined !== twinCode) {
        candidates.push(joined);
      }
    }
  }

  // Add close numeric neighbors for 2-digit & 3-digit formats so confusable pool is rich.
  if (numericOnly) {
    const numericVal = Number(twinCode);
    const minVal = format === 'three-digit' ? 100 : 10;
    const maxVal = format === 'three-digit' ? 999 : 99;
    for (const delta of [-1, 1, -2, 2, -10, 10]) {
      const next = numericVal + delta;
      if (next >= minVal && next <= maxVal) {
        const str = String(next);
        if (str !== twinCode) {
          candidates.push(str);
        }
      }
    }
  }

  return rng.shuffle(Array.from(new Set(candidates)));
}

function generateRandomDecoy(
  format: CodeFormat,
  rng: ReturnType<typeof createRng>,
): string {
  switch (format) {
    case 'two-digit':
    case 'two-digit-transposed': {
      const first = NON_ZERO_DIGITS[rng.nextInt(NON_ZERO_DIGITS.length)];
      const second = ALL_DIGITS[rng.nextInt(ALL_DIGITS.length)];
      return `${first}${second}`;
    }
    case 'three-digit': {
      const first = NON_ZERO_DIGITS[rng.nextInt(NON_ZERO_DIGITS.length)];
      const second = ALL_DIGITS[rng.nextInt(ALL_DIGITS.length)];
      const third = ALL_DIGITS[rng.nextInt(ALL_DIGITS.length)];
      return `${first}${second}${third}`;
    }
    case 'three-alnum': {
      const pattern = rng.nextInt(3);
      const l1 = ALNUM_LETTERS[rng.nextInt(ALNUM_LETTERS.length)];
      const l2 = ALNUM_LETTERS[rng.nextInt(ALNUM_LETTERS.length)];
      const d1 = ALNUM_DIGITS[rng.nextInt(ALNUM_DIGITS.length)];
      if (pattern === 0) return `${l1}${d1}${l2}`;
      if (pattern === 1) return `${d1}${l1}${l2}`;
      return `${l1}${l2}${d1}`;
    }
  }
}

/**
 * Deterministic generator for one Twin Digits board.
 *
 * Mathematical guarantees:
 * - `tiles.length === cols * rows` (12, 16, or 20).
 * - Exactly ONE token (`twinCode`) has count === 2, located at `pairIndices`.
 * - Every other tile token on the board has count === 1 (`uniqueCodes === totalCells - 1`).
 * - Upper tiers seed transposed permutations and visual-confusable lures of `twinCode`.
 */
export function generateTwinDigitsRound(options: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly cols: BoardCols;
  readonly rows: BoardRows;
  readonly codeFormat: CodeFormat;
  readonly transposedLureCount: number;
  readonly confusableLureCount: number;
  readonly roundLimitMs: number;
  readonly maxMistakes: number;
  readonly streamKey: string;
}): TwinDigitsRound {
  const {
    seed,
    roundIndex,
    cols,
    rows,
    codeFormat,
    transposedLureCount,
    confusableLureCount,
    roundLimitMs,
    maxMistakes,
    streamKey,
  } = options;

  const totalCells = cols * rows;
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${streamKey}::${seed}::r${roundIndex}`,
  );

  const twinCode = generateTwinCode(codeFormat, rng);
  const usedCodes = new Set<string>([twinCode]);
  const decoyCodes: string[] = [];
  const transposedLures: string[] = [];
  const confusableLures: string[] = [];

  const targetDecoyCount = totalCells - 2;

  // 1. Seed transposed lures first (e.g. `47` -> `74`, `B8M` -> `8BM`, `BM8`).
  if (transposedLureCount > 0) {
    const transposedPool = buildTransposedCandidates(twinCode, codeFormat, rng);
    for (const candidate of transposedPool) {
      if (
        transposedLures.length >= transposedLureCount ||
        decoyCodes.length >= targetDecoyCount
      ) {
        break;
      }
      if (!usedCodes.has(candidate)) {
        usedCodes.add(candidate);
        decoyCodes.push(candidate);
        transposedLures.push(candidate);
      }
    }
  }

  // 2. Seed visual-confusable single-character lures (e.g. `47` -> `41`, `B8M` -> `B3M`, `B8N`).
  if (confusableLureCount > 0) {
    const confusablePool = buildConfusableCandidates(twinCode, codeFormat, rng);
    for (const candidate of confusablePool) {
      if (
        confusableLures.length >= confusableLureCount ||
        decoyCodes.length >= targetDecoyCount
      ) {
        break;
      }
      if (!usedCodes.has(candidate)) {
        usedCodes.add(candidate);
        decoyCodes.push(candidate);
        confusableLures.push(candidate);
      }
    }
  }

  // 3. Fill remaining slots with strictly unique random codes in the same format.
  let guard = 0;
  while (decoyCodes.length < targetDecoyCount && guard < 2_000) {
    guard += 1;
    const candidate = generateRandomDecoy(codeFormat, rng);
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      decoyCodes.push(candidate);
    }
  }

  // Deterministic fallback sweep guarantees termination even on tiny code spaces.
  if (decoyCodes.length < targetDecoyCount) {
    for (let n = 10; n <= 999 && decoyCodes.length < targetDecoyCount; n += 1) {
      const fallback = String(n);
      if (!usedCodes.has(fallback)) {
        usedCodes.add(fallback);
        decoyCodes.push(fallback);
      }
    }
  }

  const slotEntries: { code: string; isTwin: boolean }[] = [
    { code: twinCode, isTwin: true },
    { code: twinCode, isTwin: true },
    ...decoyCodes.map((code) => ({ code, isTwin: false })),
  ];

  const shuffled = rng.shuffle(slotEntries);
  const foundTwinPositions: number[] = [];
  const tiles: CodeTile[] = shuffled.map((entry, idx) => {
    if (entry.isTwin) {
      foundTwinPositions.push(idx);
    }
    return {
      id: `td-${roundIndex}-${idx}`,
      index: idx,
      row: Math.floor(idx / cols),
      col: idx % cols,
      code: entry.code,
      isTwin: entry.isTwin,
    };
  });

  const pairIndices: readonly [number, number] = [
    foundTwinPositions[0] ?? 0,
    foundTwinPositions[1] ?? 1,
  ];

  return {
    index: roundIndex,
    cols,
    rows,
    codeFormat,
    twinCode,
    pairIndices,
    transposedLures,
    confusableLures,
    roundLimitMs,
    maxMistakes,
    tiles,
  };
}

/** Generate a single deterministic adaptive round at the live staircase level. */
export function generateAdaptiveTwinDigitsRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): TwinDigitsRound {
  const stepCfg = getTwinDigitsAdaptiveLevel(adaptiveLevel);
  return generateTwinDigitsRound({
    seed,
    roundIndex,
    cols: stepCfg.cols,
    rows: stepCfg.rows,
    codeFormat: stepCfg.codeFormat,
    transposedLureCount: stepCfg.transposedLureCount,
    confusableLureCount: stepCfg.confusableLureCount,
    roundLimitMs: stepCfg.roundLimitMs,
    maxMistakes: stepCfg.maxMistakes,
    streamKey: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Generate a deterministic full session for a difficulty profile. */
export function generateTwinDigitsSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly TwinDigitsRound[] } {
  const config = difficultyConfigFor(level);
  if (level === 'adaptive') {
    const rounds = Array.from({ length: config.rounds }, (_, idx) =>
      generateAdaptiveTwinDigitsRound(seed, idx, TWIN_DIGITS_ADAPTIVE_START_LEVEL),
    );
    return { config, rounds };
  }

  const rounds = config.roundPlan.map((spec, idx) =>
    generateTwinDigitsRound({
      seed,
      roundIndex: idx,
      cols: spec.cols,
      rows: spec.rows,
      codeFormat: spec.codeFormat,
      transposedLureCount: spec.transposedLureCount,
      confusableLureCount: spec.confusableLureCount,
      roundLimitMs: spec.roundLimitMs,
      maxMistakes: spec.maxMistakes,
      streamKey: level,
    }),
  );
  return { config, rounds };
}

export function createEmptyStats(): TwinDigitsSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCleared: 0,
    roundsTimedOut: 0,
    roundsFailedMistakes: 0,
    cleanRounds: 0,
    falsePairTaps: 0,
    scanTimesMs: [],
    meanScanMs: null,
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

export function computeRoundPoints(
  round: TwinDigitsRound,
  elapsedMs: number,
  roundMistakes: number,
): number {
  const remainingRatio = clamp01(1 - elapsedMs / Math.max(1, round.roundLimitMs));
  const speedBonus = Math.round(remainingRatio * 140);
  const cleanBonus = roundMistakes === 0 ? 60 : roundMistakes === 1 ? 20 : 0;
  const formatBonus =
    round.codeFormat === 'three-alnum'
      ? 50
      : round.codeFormat === 'three-digit'
        ? 30
        : round.codeFormat === 'two-digit-transposed'
          ? 15
          : 0;
  const sizeBonus = round.tiles.length >= 20 ? 40 : round.tiles.length >= 16 ? 20 : 0;
  return PAIR_MATCH_BASE_POINTS + speedBonus + cleanBonus + formatBonus + sizeBonus;
}

export interface TwinDigitsSessionSummary {
  readonly completionRate: number;
  readonly pairPrecision: number;
  /** Normalized `[0, 1]` session accuracy combining round clearance and pair precision. */
  readonly accuracy: number;
  readonly meanScanMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: TwinDigitsSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): TwinDigitsSessionSummary {
  const completionRate =
    stats.roundsPlayed > 0 ? clamp01(stats.roundsCleared / stats.roundsPlayed) : 0;
  const totalPairSubmissions = stats.roundsCleared + stats.falsePairTaps;
  const pairPrecision =
    totalPairSubmissions > 0 ? clamp01(stats.roundsCleared / totalPairSubmissions) : 0;
  const accuracy =
    stats.roundsPlayed > 0
      ? clamp01(completionRate * 0.6 + pairPrecision * 0.4)
      : 0;
  const meanScanMs = stats.meanScanMs ?? meanOf(stats.scanTimesMs);

  if (forcedNormalized !== null) {
    return {
      completionRate,
      pairPrecision,
      accuracy,
      meanScanMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const idealScanMs = Math.max(1_400, config.roundLimitMs * 0.24);
  const speedScore =
    meanScanMs === null
      ? 0
      : clamp01(
          1 -
            (meanScanMs - idealScanMs) /
              Math.max(3_000, config.roundLimitMs - idealScanMs),
        );

  const normalizedResult = clamp01(
    completionRate * 0.5 + pairPrecision * 0.35 + speedScore * 0.15,
  );

  return {
    completionRate,
    pairPrecision,
    accuracy,
    meanScanMs,
    normalizedResult,
  };
}

export function createInitialTwinDigitsState(): TwinDigitsState {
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
    selectedTileId: null,
    matchedTileIds: [],
    mismatchTileIds: [],
    mismatchFlashSeq: 0,
    roundMistakes: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createTwinDigitsStaircase(TWIN_DIGITS_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function withAdaptiveStepConfig(
  config: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getTwinDigitsAdaptiveLevel(nextStaircase.level);
  return {
    ...config,
    roundLimitMs: stepCfg.roundLimitMs,
    maxMistakes: stepCfg.maxMistakes,
    challengeRating: computeTwinDigitsAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function twinDigitsReducer(
  state: TwinDigitsState,
  action: TwinDigitsAction,
): TwinDigitsState {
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
      const initialStaircase = createTwinDigitsStaircase(
        TWIN_DIGITS_ADAPTIVE_START_LEVEL,
      );
      let config: DifficultyConfig;
      let rounds: readonly TwinDigitsRound[];

      if (isAdaptive) {
        const startStep = getTwinDigitsAdaptiveLevel(initialStaircase.level);
        config = {
          ...difficultyConfigFor('adaptive'),
          roundLimitMs: startStep.roundLimitMs,
          maxMistakes: startStep.maxMistakes,
          challengeRating: startStep.challengeRating,
        };
        rounds = [
          generateAdaptiveTwinDigitsRound(action.seed, 0, initialStaircase.level),
        ];
      } else {
        const generated = generateTwinDigitsSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstLimit = rounds[0]?.roundLimitMs ?? config.roundLimitMs;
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
        selectedTileId: null,
        matchedTileIds: [],
        mismatchTileIds: [],
        mismatchFlashSeq: 0,
        roundMistakes: 0,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: initialStaircase,
        adaptiveLevelsHistory: isAdaptive ? [initialStaircase.level] : [],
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

    case 'clear-mismatch-flash':
      if (state.mismatchTileIds.length === 0) return state;
      return {
        ...state,
        mismatchTileIds: [],
      };

    case 'tap-tile': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) return state;

      const tile = round.tiles.find((entry) => entry.id === action.tileId);
      if (!tile) return state;

      const remainingMs = Math.max(0, state.roundDeadlineMs - action.nowMs);

      // Tapping the currently selected tile deselects it without penalty.
      if (state.selectedTileId === tile.id) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          selectedTileId: null,
        };
      }

      // First tile tap selects the candidate tile.
      if (state.selectedTileId === null) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          selectedTileId: tile.id,
          mismatchTileIds: [],
        };
      }

      const firstTile = round.tiles.find((entry) => entry.id === state.selectedTileId);
      if (!firstTile) {
        return {
          ...state,
          roundRemainingMs: remainingMs,
          selectedTileId: tile.id,
          mismatchTileIds: [],
        };
      }

      // Second tile matches the first tile's code -> twin pair found!
      if (firstTile.code === tile.code) {
        const elapsedMs = Math.max(150, Math.round(action.nowMs - state.roundStartedAtMs));
        const roundPoints = computeRoundPoints(round, elapsedMs, state.roundMistakes);
        const nextScanTimes = [...state.stats.scanTimesMs, elapsedMs];

        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepTwinDigitsAdaptiveStaircase(state.staircase, true, state.roundMistakes)
            : state.staircase;
        const nextConfig =
          state.difficulty === 'adaptive'
            ? withAdaptiveStepConfig(
                state.config,
                nextStaircase,
                state.adaptiveLevelsHistory,
              )
            : state.config;

        return {
          ...state,
          phase: 'feedback',
          config: nextConfig,
          staircase: nextStaircase,
          roundRemainingMs: remainingMs,
          selectedTileId: null,
          matchedTileIds: [firstTile.id, tile.id],
          mismatchTileIds: [],
          stats: {
            ...state.stats,
            score: state.stats.score + roundPoints,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsCleared: state.stats.roundsCleared + 1,
            cleanRounds: state.stats.cleanRounds + (state.roundMistakes === 0 ? 1 : 0),
            scanTimesMs: nextScanTimes,
            meanScanMs: meanOf(nextScanTimes),
          },
          lastFeedback: {
            kind: 'matched',
            twinCode: round.twinCode,
            pointsEarned: roundPoints,
            roundMistakes: state.roundMistakes,
            elapsedMs,
          },
        };
      }

      // Non-matching second tile -> crimson mismatch flash & reset selection.
      const nextRoundMistakes = state.roundMistakes + 1;
      const nextScore = Math.max(0, state.stats.score - MISMATCH_PENALTY);
      const nextFalsePairTaps = state.stats.falsePairTaps + 1;

      if (nextRoundMistakes >= round.maxMistakes) {
        const elapsedMs = Math.max(150, Math.round(action.nowMs - state.roundStartedAtMs));
        const nextStaircase =
          state.difficulty === 'adaptive'
            ? stepTwinDigitsAdaptiveStaircase(state.staircase, false, nextRoundMistakes)
            : state.staircase;
        const nextConfig =
          state.difficulty === 'adaptive'
            ? withAdaptiveStepConfig(
                state.config,
                nextStaircase,
                state.adaptiveLevelsHistory,
              )
            : state.config;

        return {
          ...state,
          phase: 'feedback',
          config: nextConfig,
          staircase: nextStaircase,
          roundRemainingMs: remainingMs,
          selectedTileId: null,
          mismatchTileIds: [firstTile.id, tile.id],
          mismatchFlashSeq: state.mismatchFlashSeq + 1,
          roundMistakes: nextRoundMistakes,
          stats: {
            ...state.stats,
            score: nextScore,
            roundsPlayed: state.stats.roundsPlayed + 1,
            roundsFailedMistakes: state.stats.roundsFailedMistakes + 1,
            falsePairTaps: nextFalsePairTaps,
          },
          lastFeedback: {
            kind: 'max-mistakes',
            twinCode: round.twinCode,
            pointsEarned: 0,
            roundMistakes: nextRoundMistakes,
            elapsedMs,
          },
        };
      }

      return {
        ...state,
        roundRemainingMs: remainingMs,
        selectedTileId: null,
        mismatchTileIds: [firstTile.id, tile.id],
        mismatchFlashSeq: state.mismatchFlashSeq + 1,
        roundMistakes: nextRoundMistakes,
        stats: {
          ...state.stats,
          score: nextScore,
          falsePairTaps: nextFalsePairTaps,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepTwinDigitsAdaptiveStaircase(state.staircase, false, state.roundMistakes)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? withAdaptiveStepConfig(
              state.config,
              nextStaircase,
              state.adaptiveLevelsHistory,
            )
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        selectedTileId: null,
        mismatchTileIds: [],
        stats: {
          ...state.stats,
          roundsPlayed: state.stats.roundsPlayed + 1,
          roundsTimedOut: state.stats.roundsTimedOut + 1,
        },
        lastFeedback: {
          kind: 'timeout',
          twinCode: round.twinCode,
          pointsEarned: 0,
          roundMistakes: state.roundMistakes,
          elapsedMs: round.roundLimitMs,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          selectedTileId: null,
          matchedTileIds: [],
          mismatchTileIds: [],
          lastFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      let nextConfig = state.config;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveTwinDigitsRound(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
        nextConfig = withAdaptiveStepConfig(state.config, state.staircase, nextHistory);
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          selectedTileId: null,
          matchedTileIds: [],
          mismatchTileIds: [],
          lastFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'playing',
        config: nextConfig,
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.roundLimitMs,
        roundRemainingMs: nextRound.roundLimitMs,
        selectedTileId: null,
        matchedTileIds: [],
        mismatchTileIds: [],
        roundMistakes: 0,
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
        const elapsedBeforePause = Math.max(0, round.roundLimitMs - state.roundRemainingMs);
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
      const cleared = isWin ? total : Math.max(0, Math.floor(total * 0.2));
      const syntheticScanTimes = isWin ? [2_600, 2_900, 3_100] : [9_800, 10_400];
      const syntheticStats: TwinDigitsSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 320 : 140,
        roundsPlayed: total,
        roundsCleared: cleared,
        roundsTimedOut: total - cleared,
        roundsFailedMistakes: 0,
        cleanRounds: isWin ? total : 0,
        falsePairTaps: isWin ? 0 : 7,
        scanTimesMs: syntheticScanTimes,
        meanScanMs: meanOf(syntheticScanTimes),
      };
      const forcedLevel = isWin ? TWIN_DIGITS_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase = createTwinDigitsStaircase(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: getTwinDigitsAdaptiveLevel(forcedLevel).roundLimitMs,
              maxMistakes: getTwinDigitsAdaptiveLevel(forcedLevel).maxMistakes,
              challengeRating: getTwinDigitsAdaptiveLevel(forcedLevel).challengeRating,
            }
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: state.difficulty === 'adaptive' ? forcedStaircase : state.staircase,
        selectedTileId: null,
        matchedTileIds: [],
        mismatchTileIds: [],
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.14,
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
      return assertExhaustive(action, `${GAME_ID}:twinDigitsReducer`);
  }
}
