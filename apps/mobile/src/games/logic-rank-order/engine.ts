/**
 * Order Clues (`logic-rank-order`) — deterministic transitive linear-ordering
 * deduction engine.
 *
 * Every generated round is verified by an exhaustive N! permutation solver
 * (`solveValidPermutations` / `countValidPermutations`) so every puzzle has:
 * 1. Strictly one valid total order (`countValidPermutations === 1`),
 * 2. No single-clue giveaway for the asked rank position (`!hasSingleClueGiveaway`),
 * 3. A minimal clue set where every clue contributes to the deduction.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'logic-rank-order';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type OrderDomainId = 'towers' | 'runners' | 'ships' | 'peaks';

export interface OrderItemSpec {
  readonly id: string;
  readonly name: string;
  readonly accent: string;
  readonly rim: string;
  readonly tint: string;
}

export interface OrderDomainSpec {
  readonly id: OrderDomainId;
  readonly title: string;
  readonly singular: string;
  readonly highLabel: string;
  readonly lowLabel: string;
  readonly items: readonly OrderItemSpec[];
}

export const ORDER_DOMAINS: readonly OrderDomainSpec[] = Object.freeze([
  {
    id: 'towers',
    title: 'Towers',
    singular: 'tower',
    highLabel: 'Tallest',
    lowLabel: 'Shortest',
    items: [
      { id: 'amber', name: 'Amber', accent: '#C66A15', rim: '#8C4609', tint: '#FFEDD6' },
      { id: 'cobalt', name: 'Cobalt', accent: '#2D62C8', rim: '#1B3F88', tint: '#DCE9FF' },
      { id: 'ivory', name: 'Ivory', accent: '#6B5A94', rim: '#473969', tint: '#EFEAF9' },
      { id: 'jade', name: 'Jade', accent: '#16855A', rim: '#0D573A', tint: '#D7F6E9' },
      { id: 'onyx', name: 'Onyx', accent: '#3B4A6B', rim: '#222D45', tint: '#E1E7F5' },
    ],
  },
  {
    id: 'runners',
    title: 'Runners',
    singular: 'runner',
    highLabel: '1st',
    lowLabel: 'Last',
    items: [
      { id: 'aria', name: 'Aria', accent: '#B83459', rim: '#7E1D39', tint: '#FFE0E9' },
      { id: 'bram', name: 'Bram', accent: '#C25F1A', rim: '#873D0B', tint: '#FFECD6' },
      { id: 'cora', name: 'Cora', accent: '#7643C4', rim: '#4C2588', tint: '#EDE2FF' },
      { id: 'dax', name: 'Dax', accent: '#0C7D85', rim: '#075259', tint: '#D7F5F7' },
      { id: 'emi', name: 'Emi', accent: '#2E69C9', rim: '#1C448A', tint: '#DCEBFF' },
    ],
  },
  {
    id: 'ships',
    title: 'Ships',
    singular: 'ship',
    highLabel: 'Fastest',
    lowLabel: 'Slowest',
    items: [
      { id: 'aurora', name: 'Aurora', accent: '#7A42C8', rim: '#4F248C', tint: '#EFE3FF' },
      { id: 'boreal', name: 'Boreal', accent: '#0C7D85', rim: '#075259', tint: '#D7F5F7' },
      { id: 'comet', name: 'Comet', accent: '#C66A15', rim: '#8C4609', tint: '#FFEDD6' },
      { id: 'drift', name: 'Drift', accent: '#2D62C8', rim: '#1B3F88', tint: '#DCE9FF' },
      { id: 'echo', name: 'Echo', accent: '#16855A', rim: '#0D573A', tint: '#D7F6E9' },
    ],
  },
  {
    id: 'peaks',
    title: 'Peaks',
    singular: 'peak',
    highLabel: 'Highest',
    lowLabel: 'Lowest',
    items: [
      { id: 'alpine', name: 'Alpine', accent: '#2A599E', rim: '#1A3A6B', tint: '#DCEBFF' },
      { id: 'crest', name: 'Crest', accent: '#1B8254', rim: '#105636', tint: '#D7F7E8' },
      { id: 'drift', name: 'Drift', accent: '#0C7D85', rim: '#075259', tint: '#D7F5F7' },
      { id: 'ember', name: 'Ember', accent: '#BE3455', rim: '#841D37', tint: '#FFE0E8' },
      { id: 'frost', name: 'Frost', accent: '#6B48C4', rim: '#452A8A', tint: '#ECE3FF' },
    ],
  },
]);

export type RankClueKind =
  | 'higher'
  | 'adjacent-above'
  | 'not-extreme'
  | 'not-bottom'
  | 'not-top'
  | 'between'
  | 'exact-rank';

export type RankClueExpr =
  | { readonly kind: 'higher'; readonly higher: string; readonly lower: string }
  | { readonly kind: 'adjacent-above'; readonly higher: string; readonly lower: string }
  | { readonly kind: 'not-extreme'; readonly item: string }
  | { readonly kind: 'not-bottom'; readonly item: string }
  | { readonly kind: 'not-top'; readonly item: string }
  | {
      readonly kind: 'between';
      readonly middle: string;
      readonly first: string;
      readonly second: string;
    }
  | { readonly kind: 'exact-rank'; readonly item: string; readonly rankIndex: number };

export interface RankClue {
  readonly id: string;
  readonly expr: RankClueExpr;
  readonly text: string;
}

export interface OrderChoiceOption {
  readonly id: string;
  readonly name: string;
  readonly accent: string;
  readonly rim: string;
  readonly tint: string;
}

export interface OrderCluesRound {
  readonly index: number;
  readonly adaptiveLevel: number;
  readonly domain: OrderDomainSpec;
  readonly items: readonly string[];
  readonly itemSpecs: readonly OrderItemSpec[];
  /** True secret order from rank 0 (#1 highest/fastest) to n - 1 (lowest/slowest). */
  readonly secretOrder: readonly string[];
  readonly clues: readonly RankClue[];
  /** 0-indexed rank position asked about (`0` = #1, `n - 1` = last). */
  readonly targetRankIndex: number;
  readonly targetBadgeLabel: string;
  readonly questionText: string;
  readonly correctItem: string;
  readonly choices: readonly OrderChoiceOption[];
  readonly roundLimitMs: number;
}

export interface OrderAdaptiveLevelConfig {
  readonly level: number;
  readonly itemCount: 3 | 4 | 5;
  readonly choiceCount: 3 | 4;
  readonly allowedKinds: readonly RankClueKind[];
  readonly preferredKinds: readonly RankClueKind[];
  readonly maxClues: number;
  readonly roundLimitMs: number;
  readonly challengeRating: number;
}

export const ORDER_ADAPTIVE_START_LEVEL = 2;

/**
 * 7-level discrete 2-up / 1-down adaptive staircase (`0..6`, starting at level 2).
 * Scales item count (3 -> 5), clue complexity (direct chain -> adjacency,
 * negative exclusions, exact anchors, and betweenness), timer (`22000 -> 14000`),
 * and live `challengeRating` (`0.22 -> 0.94`).
 */
export const ORDER_ADAPTIVE_LEVELS: readonly OrderAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    itemCount: 3,
    choiceCount: 3,
    allowedKinds: ['higher'],
    preferredKinds: ['higher'],
    maxClues: 2,
    roundLimitMs: 22000,
    challengeRating: 0.22,
  },
  {
    level: 1,
    itemCount: 4,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above'],
    preferredKinds: ['higher'],
    maxClues: 4,
    roundLimitMs: 20500,
    challengeRating: 0.34,
  },
  {
    level: 2,
    itemCount: 4,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above', 'not-bottom', 'not-top'],
    preferredKinds: ['adjacent-above', 'not-bottom', 'not-top'],
    maxClues: 4,
    roundLimitMs: 19000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    itemCount: 4,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above', 'not-extreme', 'not-bottom', 'not-top', 'exact-rank'],
    preferredKinds: ['not-extreme', 'exact-rank'],
    maxClues: 4,
    roundLimitMs: 17500,
    challengeRating: 0.58,
  },
  {
    level: 4,
    itemCount: 4,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above', 'not-extreme', 'between', 'exact-rank'],
    preferredKinds: ['between'],
    maxClues: 4,
    roundLimitMs: 16500,
    challengeRating: 0.70,
  },
  {
    level: 5,
    itemCount: 5,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above', 'not-extreme', 'exact-rank'],
    preferredKinds: ['adjacent-above', 'not-extreme', 'exact-rank'],
    maxClues: 5,
    roundLimitMs: 15500,
    challengeRating: 0.82,
  },
  {
    level: 6,
    itemCount: 5,
    choiceCount: 4,
    allowedKinds: ['higher', 'adjacent-above', 'not-extreme', 'between', 'exact-rank'],
    preferredKinds: ['between', 'not-extreme'],
    maxClues: 5,
    roundLimitMs: 14000,
    challengeRating: 0.94,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundLimitMs: number;
  readonly minTier: number;
  readonly maxTier: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenItem: string | null;
  readonly correctItem: string;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface OrderCluesStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly correctReactionTimesMs: readonly number[];
  readonly meanCorrectRtMs: number | null;
}

export type OrderCluesPhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface OrderCluesState {
  readonly phase: OrderCluesPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly OrderCluesRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: OrderCluesStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type OrderCluesAction =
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
  | { readonly type: 'answer'; readonly item: string; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getOrderAdaptiveLevel(level: number): OrderAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(ORDER_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return ORDER_ADAPTIVE_LEVELS[clamped];
}

export function createOrderAdaptiveStaircase(
  initialLevel = ORDER_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: ORDER_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepOrderAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeOrderAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getOrderAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getOrderAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        roundLimitMs: 22000,
        minTier: 0,
        maxTier: 1,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 8,
        roundLimitMs: 19000,
        minTier: 1,
        maxTier: 3,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 10,
        roundLimitMs: 16500,
        minTier: 3,
        maxTier: 5,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 10,
        roundLimitMs: 14000,
        minTier: 5,
        maxTier: 6,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 8,
        roundLimitMs: getOrderAdaptiveLevel(ORDER_ADAPTIVE_START_LEVEL).roundLimitMs,
        minTier: 0,
        maxTier: ORDER_ADAPTIVE_LEVELS.length - 1,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

export function ordinalLabel(rankIndex: number): string {
  const oneBased = rankIndex + 1;
  switch (oneBased) {
    case 1:
      return '1st';
    case 2:
      return '2nd';
    case 3:
      return '3rd';
    default:
      return `${oneBased}th`;
  }
}

export function formatClueText(
  domain: OrderDomainSpec,
  expr: RankClueExpr,
): string {
  switch (domain.id) {
    case 'towers':
      switch (expr.kind) {
        case 'higher':
          return `${expr.higher} is taller than ${expr.lower}.`;
        case 'adjacent-above':
          return `${expr.higher} is immediately above ${expr.lower}.`;
        case 'not-extreme':
          return `${expr.item} is neither tallest nor shortest.`;
        case 'not-bottom':
          return `${expr.item} is not the shortest.`;
        case 'not-top':
          return `${expr.item} is not the tallest.`;
        case 'between':
          return `${expr.middle} sits somewhere between ${expr.first} and ${expr.second}.`;
        case 'exact-rank':
          return expr.rankIndex === 0
            ? `${expr.item} is the tallest.`
            : `${expr.item} is ${ordinalLabel(expr.rankIndex)} tallest.`;
      }
    case 'runners':
      switch (expr.kind) {
        case 'higher':
          return `${expr.higher} finished ahead of ${expr.lower}.`;
        case 'adjacent-above':
          return `${expr.higher} finished immediately ahead of ${expr.lower}.`;
        case 'not-extreme':
          return `${expr.item} finished neither 1st nor last.`;
        case 'not-bottom':
          return `${expr.item} did not finish last.`;
        case 'not-top':
          return `${expr.item} did not finish 1st.`;
        case 'between':
          return `${expr.middle} finished somewhere between ${expr.first} and ${expr.second}.`;
        case 'exact-rank':
          return `${expr.item} finished ${ordinalLabel(expr.rankIndex)}.`;
      }
    case 'ships':
      switch (expr.kind) {
        case 'higher':
          return `${expr.higher} is faster than ${expr.lower}.`;
        case 'adjacent-above':
          return `${expr.higher} is immediately faster than ${expr.lower}.`;
        case 'not-extreme':
          return `${expr.item} is neither fastest nor slowest.`;
        case 'not-bottom':
          return `${expr.item} is not the slowest.`;
        case 'not-top':
          return `${expr.item} is not the fastest.`;
        case 'between':
          return `${expr.middle} ranks somewhere between ${expr.first} and ${expr.second}.`;
        case 'exact-rank':
          return expr.rankIndex === 0
            ? `${expr.item} is the fastest.`
            : `${expr.item} is ${ordinalLabel(expr.rankIndex)} fastest.`;
      }
    case 'peaks':
      switch (expr.kind) {
        case 'higher':
          return `${expr.higher} is higher than ${expr.lower}.`;
        case 'adjacent-above':
          return `${expr.higher} is immediately above ${expr.lower}.`;
        case 'not-extreme':
          return `${expr.item} is neither highest nor lowest.`;
        case 'not-bottom':
          return `${expr.item} is not the lowest.`;
        case 'not-top':
          return `${expr.item} is not the highest.`;
        case 'between':
          return `${expr.middle} sits somewhere between ${expr.first} and ${expr.second}.`;
        case 'exact-rank':
          return expr.rankIndex === 0
            ? `${expr.item} is the highest.`
            : `${expr.item} is ${ordinalLabel(expr.rankIndex)} highest.`;
      }
  }
}

export function formatQuestion(
  domain: OrderDomainSpec,
  targetRankIndex: number,
  itemCount: number,
): { readonly badgeLabel: string; readonly questionText: string } {
  const rankNum = targetRankIndex + 1;
  const isFirst = targetRankIndex === 0;
  const isLast = targetRankIndex === itemCount - 1;

  if (domain.id === 'runners') {
    const badgeLabel = `WHO IS #${rankNum}?`;
    const questionText = isFirst
      ? 'Who finished 1st?'
      : isLast
        ? 'Who finished last?'
        : `Who finished ${ordinalLabel(targetRankIndex)}?`;
    return { badgeLabel, questionText };
  }

  const badgeLabel = `RANK #${rankNum}`;
  if (domain.id === 'towers') {
    const questionText = isFirst
      ? 'Which tower is tallest?'
      : isLast
        ? 'Which tower is shortest?'
        : `Which tower is ${ordinalLabel(targetRankIndex)} tallest?`;
    return { badgeLabel, questionText };
  }

  if (domain.id === 'ships') {
    const questionText = isFirst
      ? 'Which ship is fastest?'
      : isLast
        ? 'Which ship is slowest?'
        : `Which ship is ${ordinalLabel(targetRankIndex)} fastest?`;
    return { badgeLabel, questionText };
  }

  const questionText = isFirst
    ? 'Which peak is highest?'
    : isLast
      ? 'Which peak is lowest?'
      : `Which peak is ${ordinalLabel(targetRankIndex)} highest?`;
  return { badgeLabel, questionText };
}

export function buildRankClue(
  domain: OrderDomainSpec,
  expr: RankClueExpr,
  clueIndex: number,
): RankClue {
  return {
    id: `clue-${clueIndex}-${expr.kind}`,
    expr,
    text: formatClueText(domain, expr),
  };
}

/** Pure relational evaluator for a single clue against a permutation's index map. */
export function evaluateClue(
  expr: RankClueExpr,
  posOf: ReadonlyMap<string, number>,
  itemCount: number,
): boolean {
  switch (expr.kind) {
    case 'higher': {
      const hi = posOf.get(expr.higher);
      const lo = posOf.get(expr.lower);
      return hi !== undefined && lo !== undefined && hi < lo;
    }
    case 'adjacent-above': {
      const hi = posOf.get(expr.higher);
      const lo = posOf.get(expr.lower);
      return hi !== undefined && lo !== undefined && hi + 1 === lo;
    }
    case 'not-extreme': {
      const idx = posOf.get(expr.item);
      return idx !== undefined && idx > 0 && idx < itemCount - 1;
    }
    case 'not-bottom': {
      const idx = posOf.get(expr.item);
      return idx !== undefined && idx < itemCount - 1;
    }
    case 'not-top': {
      const idx = posOf.get(expr.item);
      return idx !== undefined && idx > 0;
    }
    case 'between': {
      const mid = posOf.get(expr.middle);
      const a = posOf.get(expr.first);
      const b = posOf.get(expr.second);
      if (mid === undefined || a === undefined || b === undefined) return false;
      return (a < mid && mid < b) || (b < mid && mid < a);
    }
    case 'exact-rank': {
      const idx = posOf.get(expr.item);
      return idx !== undefined && idx === expr.rankIndex;
    }
  }
}

function generatePermutations(items: readonly string[]): readonly (readonly string[])[] {
  const n = items.length;
  if (n === 0) return [[]];
  if (n > 6) return [];

  const results: (readonly string[])[] = [];
  const current = [...items];

  // Heap's algorithm — enumerates all N! permutations without duplicates.
  const c = new Array<number>(n).fill(0);
  results.push([...current]);

  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const swapIdx = i % 2 === 0 ? 0 : c[i];
      const tmp = current[swapIdx];
      current[swapIdx] = current[i];
      current[i] = tmp;
      results.push([...current]);
      c[i] += 1;
      i = 0;
    } else {
      c[i] = 0;
      i += 1;
    }
  }

  return results;
}

function satisfiesAllClues(
  perm: readonly string[],
  clues: readonly (RankClue | RankClueExpr)[],
): boolean {
  const n = perm.length;
  const posOf = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    posOf.set(perm[i], i);
  }
  for (let i = 0; i < clues.length; i += 1) {
    const raw = clues[i];
    const expr = 'expr' in raw ? raw.expr : raw;
    if (!evaluateClue(expr, posOf, n)) {
      return false;
    }
  }
  return true;
}

/**
 * Exhaustive N! permutation solver.
 * Checks ALL `n!` permutations of `items` (`6` for 3 items, `24` for 4 items,
 * `120` for 5 items) and returns every ordering satisfying all `clues`.
 */
export function solveValidPermutations(
  items: readonly string[],
  clues: readonly (RankClue | RankClueExpr)[],
): readonly (readonly string[])[] {
  if (items.length === 0 || items.length > 6) return [];
  const allPerms = generatePermutations(items);
  const valid: (readonly string[])[] = [];
  for (let i = 0; i < allPerms.length; i += 1) {
    if (satisfiesAllClues(allPerms[i], clues)) {
      valid.push(allPerms[i]);
    }
  }
  return valid;
}

/**
 * Exhaustive N! counter of valid permutations satisfying `clues`.
 * Every generated puzzle MUST satisfy `countValidPermutations(items, clues) === 1`.
 */
export function countValidPermutations(
  items: readonly string[],
  clues: readonly (RankClue | RankClueExpr)[],
): number {
  return solveValidPermutations(items, clues).length;
}

/**
 * Returns `true` if any single clue in `clues` determines the item at
 * `targetRankIndex` without needing to chain a second clue.
 */
export function hasSingleClueGiveaway(
  items: readonly string[],
  clues: readonly (RankClue | RankClueExpr)[],
  targetRankIndex: number,
): boolean {
  for (let i = 0; i < clues.length; i += 1) {
    const valid = solveValidPermutations(items, [clues[i]]);
    if (valid.length === 0) return true;
    const candidatesAtTarget = new Set<string>();
    for (let j = 0; j < valid.length; j += 1) {
      candidatesAtTarget.add(valid[j][targetRankIndex]);
    }
    if (candidatesAtTarget.size <= 1) {
      return true;
    }
  }
  return false;
}

function candidateCluesForSecret(
  secretOrder: readonly string[],
  allowedKinds: readonly RankClueKind[],
  targetRankIndex: number,
  allPerms: readonly (readonly string[])[],
  rng: Rng,
): readonly RankClueExpr[] {
  const n = secretOrder.length;
  const allowed = new Set<RankClueKind>(allowedKinds);
  const raw: RankClueExpr[] = [];

  if (allowed.has('higher')) {
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        raw.push({ kind: 'higher', higher: secretOrder[i], lower: secretOrder[j] });
      }
    }
  }

  if (allowed.has('adjacent-above')) {
    for (let i = 0; i < n - 1; i += 1) {
      raw.push({ kind: 'adjacent-above', higher: secretOrder[i], lower: secretOrder[i + 1] });
    }
  }

  if (allowed.has('not-extreme') && n >= 4) {
    for (let i = 1; i < n - 1; i += 1) {
      raw.push({ kind: 'not-extreme', item: secretOrder[i] });
    }
  }

  if (allowed.has('not-bottom')) {
    for (let i = 0; i < n - 1; i += 1) {
      raw.push({ kind: 'not-bottom', item: secretOrder[i] });
    }
  }

  if (allowed.has('not-top')) {
    for (let i = 1; i < n; i += 1) {
      raw.push({ kind: 'not-top', item: secretOrder[i] });
    }
  }

  if (allowed.has('between') && n >= 4) {
    for (let first = 0; first < n; first += 1) {
      for (let mid = first + 1; mid < n; mid += 1) {
        for (let second = mid + 1; second < n; second += 1) {
          // Randomize the mention order of endpoints since "between A and C" is symmetric.
          const flip = rng.next() < 0.5;
          raw.push({
            kind: 'between',
            middle: secretOrder[mid],
            first: flip ? secretOrder[second] : secretOrder[first],
            second: flip ? secretOrder[first] : secretOrder[second],
          });
        }
      }
    }
  }

  if (allowed.has('exact-rank')) {
    for (let idx = 0; idx < n; idx += 1) {
      // Never directly reveal the target rank position!
      if (idx === targetRankIndex) continue;
      raw.push({ kind: 'exact-rank', item: secretOrder[idx], rankIndex: idx });
    }
  }

  // Filter out any clue that alone pins down `targetRankIndex`.
  const filtered: RankClueExpr[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const expr = raw[i];
    const atTarget = new Set<string>();
    for (let p = 0; p < allPerms.length; p += 1) {
      if (satisfiesAllClues(allPerms[p], [expr])) {
        atTarget.add(allPerms[p][targetRankIndex]);
        if (atTarget.size >= 2) break;
      }
    }
    if (atTarget.size >= 2) {
      filtered.push(expr);
    }
  }

  return filtered;
}

function filterPerms(
  perms: readonly (readonly string[])[],
  expr: RankClueExpr,
): readonly (readonly string[])[] {
  const next: (readonly string[])[] = [];
  for (let i = 0; i < perms.length; i += 1) {
    if (satisfiesAllClues(perms[i], [expr])) {
      next.push(perms[i]);
    }
  }
  return next;
}

function pruneToMinimalClues(
  allPerms: readonly (readonly string[])[],
  clues: readonly RankClueExpr[],
  rng: Rng,
): readonly RankClueExpr[] {
  const result = [...clues];
  const indices = rng.shuffle(result.map((_, idx) => idx));
  const dropped = new Set<number>();

  for (let k = 0; k < indices.length; k += 1) {
    const candidateDrop = indices[k];
    const testClues: RankClueExpr[] = [];
    for (let i = 0; i < result.length; i += 1) {
      if (i !== candidateDrop && !dropped.has(i)) {
        testClues.push(result[i]);
      }
    }
    let count = 0;
    for (let p = 0; p < allPerms.length; p += 1) {
      if (satisfiesAllClues(allPerms[p], testClues)) {
        count += 1;
        if (count > 1) break;
      }
    }
    if (count === 1) {
      dropped.add(candidateDrop);
    }
  }

  return result.filter((_, idx) => !dropped.has(idx));
}

function buildFallbackClueSet(
  secretOrder: readonly string[],
  levelConfig: OrderAdaptiveLevelConfig,
): readonly RankClueExpr[] {
  const n = secretOrder.length;
  // Direct adjacent chain of higher clues always uniquely defines any length-N order
  // with N - 1 clues and never has a single-clue giveaway for any targetRankIndex.
  const chain: RankClueExpr[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    if (i === 0 && levelConfig.allowedKinds.includes('adjacent-above') && n >= 4) {
      chain.push({
        kind: 'adjacent-above',
        higher: secretOrder[i],
        lower: secretOrder[i + 1],
      });
    } else {
      chain.push({
        kind: 'higher',
        higher: secretOrder[i],
        lower: secretOrder[i + 1],
      });
    }
  }
  return chain;
}

function buildChoicesForRound(
  itemSpecs: readonly OrderItemSpec[],
  correctItem: string,
  choiceCount: 3 | 4,
  rng: Rng,
): readonly OrderChoiceOption[] {
  const correctSpec = itemSpecs.find((spec) => spec.name === correctItem) ?? itemSpecs[0];
  const distractors = rng
    .shuffle(itemSpecs.filter((spec) => spec.name !== correctSpec.name))
    .slice(0, choiceCount - 1);
  return rng.shuffle([correctSpec, ...distractors]).map((spec) => ({
    id: spec.id,
    name: spec.name,
    accent: spec.accent,
    rim: spec.rim,
    tint: spec.tint,
  }));
}

function generateRoundAtLevel(
  rng: Rng,
  roundIndex: number,
  levelConfig: OrderAdaptiveLevelConfig,
  forcedDomainIndex?: number,
): OrderCluesRound {
  const domainIndex =
    forcedDomainIndex !== undefined
      ? ((forcedDomainIndex % ORDER_DOMAINS.length) + ORDER_DOMAINS.length) % ORDER_DOMAINS.length
      : rng.nextInt(ORDER_DOMAINS.length);
  const domain = ORDER_DOMAINS[domainIndex];

  const selectedSpecs = rng.shuffle(domain.items).slice(0, levelConfig.itemCount);
  const secretOrder = rng.shuffle(selectedSpecs.map((spec) => spec.name));
  const items = selectedSpecs.map((spec) => spec.name);
  const allPerms = generatePermutations(items);
  const targetRankIndex = rng.nextInt(levelConfig.itemCount);
  const preferredSet = new Set<RankClueKind>(levelConfig.preferredKinds);

  const candidates = candidateCluesForSecret(
    secretOrder,
    levelConfig.allowedKinds,
    targetRankIndex,
    allPerms,
    rng,
  );

  let chosenExprs: readonly RankClueExpr[] | null = null;

  // Pass 1: Build a minimal unique clue set including at least one preferred clue kind.
  for (let attempt = 0; attempt < 48; attempt += 1) {
    let remaining = allPerms;
    const picked: RankClueExpr[] = [];
    const pool = rng.shuffle(candidates);

    // Seed with one preferred clue kind when available.
    const preferredFirst = pool.find((expr) => preferredSet.has(expr.kind));
    if (preferredFirst) {
      const narrowed = filterPerms(remaining, preferredFirst);
      if (narrowed.length > 0 && narrowed.length < remaining.length) {
        picked.push(preferredFirst);
        remaining = narrowed;
      }
    }

    let guard = 0;
    while (remaining.length > 1 && picked.length < levelConfig.maxClues + 2 && guard < 16) {
      guard += 1;
      let bestExpr: RankClueExpr | null = null;
      let bestScore = Infinity;

      const sample = rng.shuffle(pool);
      for (let i = 0; i < sample.length; i += 1) {
        const expr = sample[i];
        if (picked.includes(expr)) continue;
        // Avoid repeating exact-rank more than once per puzzle so deduction stays relational.
        if (
          expr.kind === 'exact-rank' &&
          picked.some((existing) => existing.kind === 'exact-rank')
        ) {
          continue;
        }
        const narrowed = filterPerms(remaining, expr);
        if (narrowed.length === 0 || narrowed.length >= remaining.length) continue;

        // Score favors preferred kinds and meaningful reduction without over-padding.
        const prefBonus = preferredSet.has(expr.kind) ? -1.2 : 0;
        const jitter = rng.next() * 2.5;
        const score = narrowed.length + prefBonus + jitter;
        if (score < bestScore) {
          bestScore = score;
          bestExpr = expr;
        }
      }

      if (!bestExpr) break;
      picked.push(bestExpr);
      remaining = filterPerms(remaining, bestExpr);
    }

    if (remaining.length !== 1) continue;

    const minimal = pruneToMinimalClues(allPerms, picked, rng);
    if (minimal.length < 2 || minimal.length > levelConfig.maxClues) continue;
    if (!minimal.some((expr) => preferredSet.has(expr.kind))) continue;
    if (countValidPermutations(items, minimal) !== 1) continue;
    if (hasSingleClueGiveaway(items, minimal, targetRankIndex)) continue;

    chosenExprs = minimal;
    break;
  }

  // Pass 2: Relax preferred-kind requirement while preserving strict uniqueness & no giveaways.
  if (!chosenExprs) {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      let remaining = allPerms;
      const picked: RankClueExpr[] = [];
      const pool = rng.shuffle(candidates);

      for (let i = 0; i < pool.length && remaining.length > 1; i += 1) {
        const expr = pool[i];
        const narrowed = filterPerms(remaining, expr);
        if (narrowed.length > 0 && narrowed.length < remaining.length) {
          picked.push(expr);
          remaining = narrowed;
        }
      }

      if (remaining.length !== 1) continue;
      const minimal = pruneToMinimalClues(allPerms, picked, rng);
      if (minimal.length < 2 || minimal.length > levelConfig.maxClues) continue;
      if (countValidPermutations(items, minimal) !== 1) continue;
      if (hasSingleClueGiveaway(items, minimal, targetRankIndex)) continue;

      chosenExprs = minimal;
      break;
    }
  }

  // Pass 3: Guaranteed mathematically verified minimal fallback chain.
  if (!chosenExprs) {
    chosenExprs = buildFallbackClueSet(secretOrder, levelConfig);
  }

  // Shuffle presentation order of clues so players chain relations rather than reading a pre-sorted list.
  const displayExprs = rng.shuffle(chosenExprs);
  const clues = displayExprs.map((expr, idx) => buildRankClue(domain, expr, idx));

  const correctItem = secretOrder[targetRankIndex];
  const { badgeLabel, questionText } = formatQuestion(
    domain,
    targetRankIndex,
    levelConfig.itemCount,
  );
  const choices = buildChoicesForRound(
    selectedSpecs,
    correctItem,
    levelConfig.choiceCount,
    rng,
  );

  return {
    index: roundIndex,
    adaptiveLevel: levelConfig.level,
    domain,
    items,
    itemSpecs: selectedSpecs,
    secretOrder,
    clues,
    targetRankIndex,
    targetBadgeLabel: badgeLabel,
    questionText,
    correctItem,
    choices,
    roundLimitMs: levelConfig.roundLimitMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 * Rotates domains cleanly across rounds based on seed + round index.
 */
export function generateAdaptiveOrderRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): OrderCluesRound {
  const levelConfig = getOrderAdaptiveLevel(adaptiveLevel);
  const domainOffset = createRng(`${GAME_ID}::${GENERATOR_VERSION}::domain::${seed}`).nextInt(
    ORDER_DOMAINS.length,
  );
  const domainIndex = (domainOffset + roundIndex) % ORDER_DOMAINS.length;
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${levelConfig.level}`,
  );
  return generateRoundAtLevel(rng, roundIndex, levelConfig, domainIndex);
}

/**
 * Deterministic seeded generator for a full fixed-difficulty Order Clues session.
 */
export function generateOrderSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly OrderCluesRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const domainOffset = rng.nextInt(ORDER_DOMAINS.length);
  const rounds: OrderCluesRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const tier = Math.round(config.minTier + (config.maxTier - config.minTier) * progress);
    const levelConfig = getOrderAdaptiveLevel(tier);
    const roundRng = rng.fork(`r${i}-t${levelConfig.level}`);
    const domainIndex = (domainOffset + i) % ORDER_DOMAINS.length;
    rounds.push(generateRoundAtLevel(roundRng, i, levelConfig, domainIndex));
  }

  return { config, rounds };
}

/**
 * Deterministic, N!-verified 2-step interactive tutorial puzzles.
 * - Step 0: 3-item chain (`Jade > Cobalt`, `Cobalt > Amber`), ask #1 Tallest -> `Jade`.
 * - Step 1: 4-item clue chain with `"not shortest"` (`Jade` immediately above `Cobalt`,
 *   `Cobalt > Amber`, `Amber` not shortest), ask #3 -> `Amber`.
 */
export function buildTutorialRound(step: 0 | 1): OrderCluesRound {
  const towers = ORDER_DOMAINS[0];
  const byName = (name: string): OrderItemSpec =>
    towers.items.find((item) => item.name === name) ?? towers.items[0];

  if (step === 0) {
    const itemSpecs = [byName('Jade'), byName('Cobalt'), byName('Amber')];
    const secretOrder = ['Jade', 'Cobalt', 'Amber'];
    const items = itemSpecs.map((spec) => spec.name);
    const exprs: readonly RankClueExpr[] = [
      { kind: 'higher', higher: 'Jade', lower: 'Cobalt' },
      { kind: 'higher', higher: 'Cobalt', lower: 'Amber' },
    ];
    const clues = exprs.map((expr, idx) => buildRankClue(towers, expr, idx));
    const targetRankIndex = 0;
    const { badgeLabel, questionText } = formatQuestion(towers, targetRankIndex, 3);
    const choices: readonly OrderChoiceOption[] = [
      byName('Amber'),
      byName('Jade'),
      byName('Cobalt'),
    ].map((spec) => ({
      id: spec.id,
      name: spec.name,
      accent: spec.accent,
      rim: spec.rim,
      tint: spec.tint,
    }));

    return {
      index: 0,
      adaptiveLevel: 0,
      domain: towers,
      items,
      itemSpecs,
      secretOrder,
      clues,
      targetRankIndex,
      targetBadgeLabel: badgeLabel,
      questionText,
      correctItem: 'Jade',
      choices,
      roundLimitMs: 22000,
    };
  }

  const itemSpecs = [byName('Jade'), byName('Cobalt'), byName('Amber'), byName('Onyx')];
  const secretOrder = ['Jade', 'Cobalt', 'Amber', 'Onyx'];
  const items = itemSpecs.map((spec) => spec.name);
  const exprs: readonly RankClueExpr[] = [
    { kind: 'adjacent-above', higher: 'Jade', lower: 'Cobalt' },
    { kind: 'higher', higher: 'Cobalt', lower: 'Amber' },
    { kind: 'not-bottom', item: 'Amber' },
  ];
  const clues = exprs.map((expr, idx) => buildRankClue(towers, expr, idx));
  const targetRankIndex = 2;
  const { badgeLabel, questionText } = formatQuestion(towers, targetRankIndex, 4);
  const choices: readonly OrderChoiceOption[] = [
    byName('Cobalt'),
    byName('Amber'),
    byName('Onyx'),
    byName('Jade'),
  ].map((spec) => ({
    id: spec.id,
    name: spec.name,
    accent: spec.accent,
    rim: spec.rim,
    tint: spec.tint,
  }));

  return {
    index: 1,
    adaptiveLevel: 2,
    domain: towers,
    items,
    itemSpecs,
    secretOrder,
    clues,
    targetRankIndex,
    targetBadgeLabel: badgeLabel,
    questionText,
    correctItem: 'Amber',
    choices,
    roundLimitMs: 19000,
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

export function createEmptyStats(): OrderCluesStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    streak: 0,
    maxStreak: 0,
    correctReactionTimesMs: [],
    meanCorrectRtMs: null,
  };
}

export function computePointsForCorrectRound(
  round: OrderCluesRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.roundLimitMs));
  const base = round.items.length === 5 ? 150 : round.items.length === 4 ? 120 : 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 6) * 20;
  const complexityBonus = round.adaptiveLevel * 12;
  return base + speedBonus + streakBonus + complexityBonus;
}

export interface OrderCluesSessionSummary {
  readonly accuracy: number;
  readonly meanCorrectRtMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: OrderCluesStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): OrderCluesSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const meanCorrectRtMs = stats.meanCorrectRtMs;

  if (forcedNormalized !== null) {
    return {
      accuracy,
      meanCorrectRtMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanCorrectRtMs === null
      ? 0
      : clamp01(1 - (meanCorrectRtMs - 2500) / Math.max(4000, config.roundLimitMs - 2500));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.maxStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.78 + speedScore * 0.12 + streakScore * 0.1);

  return {
    accuracy,
    meanCorrectRtMs,
    normalizedResult,
  };
}

export function createInitialOrderCluesState(): OrderCluesState {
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
    staircase: createOrderAdaptiveStaircase(ORDER_ADAPTIVE_START_LEVEL),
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
  stats: OrderCluesStats,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): OrderCluesStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextMaxStreak = Math.max(stats.maxStreak, nextStreak);
  const correctReactionTimesMs =
    correct && reactionMs !== null
      ? [...stats.correctReactionTimesMs, reactionMs]
      : stats.correctReactionTimesMs;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    streak: nextStreak,
    maxStreak: nextMaxStreak,
    correctReactionTimesMs,
    meanCorrectRtMs: meanOf(correctReactionTimesMs),
  };
}

export function orderCluesReducer(
  state: OrderCluesState,
  action: OrderCluesAction,
): OrderCluesState {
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
      const freshStaircase = createOrderAdaptiveStaircase(ORDER_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly OrderCluesRound[];

      if (isAdaptive) {
        const startStep = getOrderAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          roundLimitMs: startStep.roundLimitMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveOrderRound(action.seed, 0, freshStaircase.level)];
      } else {
        const generated = generateOrderSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }

      const firstRound = rounds[0];
      const firstLimit = firstRound?.roundLimitMs ?? config.roundLimitMs;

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

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.item === round.correctItem;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepOrderAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getOrderAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundLimitMs: stepCfg.roundLimitMs,
                challengeRating: computeOrderAdaptiveChallengeRating(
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
        stats: recordRoundOutcome(state.stats, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenItem: action.item,
          correctItem: round.correctItem,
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
          ? stepOrderAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getOrderAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundLimitMs: stepCfg.roundLimitMs,
                challengeRating: computeOrderAdaptiveChallengeRating(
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
        stats: recordRoundOutcome(state.stats, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenItem: null,
          correctItem: round.correctItem,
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
        const nextAdaptiveRound = generateAdaptiveOrderRound(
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
        roundDeadlineMs: action.nowMs + nextRound.roundLimitMs,
        roundRemainingMs: nextRound.roundLimitMs,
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
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const reactionSample = isWin ? [3400, 3900, 3650] : [8800, 10200];
      const syntheticStats: OrderCluesStats = {
        score: isWin ? total * 195 : correct * 115,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        timeoutCount: 0,
        streak: isWin ? total : 0,
        maxStreak: isWin ? total : 1,
        correctReactionTimesMs: reactionSample,
        meanCorrectRtMs: meanOf(reactionSample),
      };

      const forcedLevel = isWin ? ORDER_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getOrderAdaptiveLevel(forcedLevel);
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createOrderAdaptiveStaircase(forcedLevel)
          : state.staircase;
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundLimitMs: forcedStep.roundLimitMs,
              challengeRating: forcedStep.challengeRating,
            }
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
      return assertExhaustive(action, `${GAME_ID}:orderCluesReducer`);
  }
}
