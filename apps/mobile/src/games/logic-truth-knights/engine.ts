/**
 * Oracle Gate (`logic-truth-knights`) — deterministic Knights & Knaves
 * propositional logic deduction engine.
 *
 * Every generated round is verified by an exhaustive 2^N truth-table solver
 * (`solveAssignments`) so every puzzle has strictly one provable assignment
 * (`solutions.length === 1`) and requires combining statements across keepers.
 */
import { assertExhaustive, createRng, type DifficultyLevel, type Rng } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'logic-truth-knights';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type KeeperEmblem =
  | 'sunburst'
  | 'diamond'
  | 'crescent'
  | 'hexagon'
  | 'rings'
  | 'compass'
  | 'triad'
  | 'star';

export interface KeeperProfile {
  readonly id: string;
  readonly name: string;
  readonly emblem: KeeperEmblem;
  readonly accent: string;
  readonly rim: string;
  readonly tint: string;
}

export const KEEPER_ROSTER: readonly KeeperProfile[] = Object.freeze([
  { id: 'ada', name: 'Ada', emblem: 'sunburst', accent: '#3668C9', rim: '#1F428A', tint: '#DBE8FF' },
  { id: 'bram', name: 'Bram', emblem: 'diamond', accent: '#C25F1A', rim: '#873D0B', tint: '#FFECD6' },
  { id: 'cora', name: 'Cora', emblem: 'crescent', accent: '#7643C4', rim: '#4C2588', tint: '#EDE2FF' },
  { id: 'dax', name: 'Dax', emblem: 'hexagon', accent: '#0C7D85', rim: '#075259', tint: '#D7F5F7' },
  { id: 'elin', name: 'Elin', emblem: 'rings', accent: '#BE3455', rim: '#841D37', tint: '#FFE0E8' },
  { id: 'finn', name: 'Finn', emblem: 'compass', accent: '#1B8254', rim: '#105636', tint: '#D7F7E8' },
  { id: 'gale', name: 'Gale', emblem: 'triad', accent: '#2A599E', rim: '#1A3A6B', tint: '#DCEBFF' },
  { id: 'hana', name: 'Hana', emblem: 'star', accent: '#94377B', rim: '#611E4F', tint: '#FADFF2' },
]);

export type StatementCategory = 'direct' | 'sameness' | 'quantifier' | 'compound' | 'conditional';

export type StatementExpr =
  | { readonly kind: 'is-truth'; readonly target: number }
  | { readonly kind: 'is-trickster'; readonly target: number }
  | { readonly kind: 'same-type'; readonly left: number; readonly right: number }
  | { readonly kind: 'diff-type'; readonly left: number; readonly right: number }
  | { readonly kind: 'exact-truth-count'; readonly count: number }
  | { readonly kind: 'at-least-truth-count'; readonly count: number }
  | { readonly kind: 'all-tricksters' }
  | { readonly kind: 'all-truth' }
  | { readonly kind: 'both-truth'; readonly left: number; readonly right: number }
  | { readonly kind: 'both-tricksters'; readonly left: number; readonly right: number }
  | { readonly kind: 'at-least-one-truth'; readonly left: number; readonly right: number }
  | {
      readonly kind: 'if-then';
      readonly antecedentTarget: number;
      readonly antecedentTruth: boolean;
      readonly consequentTarget: number;
      readonly consequentTruth: boolean;
    };

export interface KeeperStatement {
  readonly speakerIndex: number;
  readonly speakerId: string;
  readonly expr: StatementExpr;
  readonly category: StatementCategory;
  readonly text: string;
}

/** Truth values indexed by keeper slot (`true` = Truth-Teller, `false` = Trickster). */
export type TruthAssignment = readonly boolean[];

export interface AnswerOption {
  readonly id: string;
  readonly mask: number;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly truthIds: readonly string[];
}

export interface OracleRound {
  readonly index: number;
  readonly adaptiveLevel: number;
  readonly keepers: readonly KeeperProfile[];
  readonly statements: readonly KeeperStatement[];
  readonly solution: TruthAssignment;
  readonly correctMask: number;
  readonly options: readonly AnswerOption[];
  readonly timeLimitMs: number;
}

export interface OracleAdaptiveLevelConfig {
  readonly level: number;
  readonly keeperCount: 2 | 3;
  readonly allowedCategories: readonly StatementCategory[];
  readonly preferredCategories: readonly StatementCategory[];
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const ORACLE_ADAPTIVE_START_LEVEL = 2;

/**
 * 6-tier discrete 2-up / 1-down adaptive staircase for Oracle Gate.
 */
export const ORACLE_ADAPTIVE_LEVELS: readonly OracleAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    keeperCount: 2,
    allowedCategories: ['direct', 'sameness'],
    preferredCategories: ['direct', 'sameness'],
    roundTimeMs: 16000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    keeperCount: 2,
    allowedCategories: ['direct', 'sameness', 'quantifier', 'compound'],
    preferredCategories: ['quantifier', 'compound'],
    roundTimeMs: 15000,
    challengeRating: 0.34,
  },
  {
    level: 2,
    keeperCount: 2,
    allowedCategories: ['direct', 'sameness', 'quantifier', 'compound', 'conditional'],
    preferredCategories: ['compound', 'conditional'],
    roundTimeMs: 14000,
    challengeRating: 0.50,
  },
  {
    level: 3,
    keeperCount: 3,
    allowedCategories: ['direct', 'sameness'],
    preferredCategories: ['sameness', 'direct'],
    roundTimeMs: 18000,
    challengeRating: 0.66,
  },
  {
    level: 4,
    keeperCount: 3,
    allowedCategories: ['direct', 'sameness', 'quantifier'],
    preferredCategories: ['quantifier'],
    roundTimeMs: 17000,
    challengeRating: 0.82,
  },
  {
    level: 5,
    keeperCount: 3,
    allowedCategories: ['direct', 'sameness', 'quantifier', 'compound', 'conditional'],
    preferredCategories: ['compound', 'conditional'],
    roundTimeMs: 16000,
    challengeRating: 1.0,
  },
]);

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly minTier: number;
  readonly maxTier: number;
  readonly challengeRating: number;
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenMask: number | null;
  readonly correctMask: number;
  readonly pointsEarned: number;
  readonly reactionMs: number | null;
}

export interface OracleSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly twoKeeperCorrect: number;
  readonly twoKeeperTotal: number;
  readonly threeKeeperCorrect: number;
  readonly threeKeeperTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type OracleGatePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface OracleGateState {
  readonly phase: OracleGatePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly OracleRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: OracleSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type OracleGateAction =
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
  | { readonly type: 'answer'; readonly mask: number; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getOracleAdaptiveLevel(level: number): OracleAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(ORACLE_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return ORACLE_ADAPTIVE_LEVELS[clamped];
}

export function createOracleAdaptiveStaircase(
  initialLevel = ORACLE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, {
    rule: '2-up-1-down',
    maxTier: ORACLE_ADAPTIVE_LEVELS.length - 1,
  });
}

export function stepOracleAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeOracleAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getOracleAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getOracleAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 8,
        roundTimeMs: 16000,
        minTier: 0,
        maxTier: 1,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 10,
        roundTimeMs: 15000,
        minTier: 1,
        maxTier: 3,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 10,
        roundTimeMs: 17000,
        minTier: 3,
        maxTier: 4,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        roundTimeMs: 16000,
        minTier: 4,
        maxTier: 5,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 10,
        roundTimeMs: getOracleAdaptiveLevel(ORACLE_ADAPTIVE_START_LEVEL).roundTimeMs,
        minTier: 0,
        maxTier: ORACLE_ADAPTIVE_LEVELS.length - 1,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

export function statementCategoryOf(expr: StatementExpr): StatementCategory {
  switch (expr.kind) {
    case 'is-truth':
    case 'is-trickster':
      return 'direct';
    case 'same-type':
    case 'diff-type':
      return 'sameness';
    case 'exact-truth-count':
    case 'at-least-truth-count':
    case 'all-tricksters':
    case 'all-truth':
      return 'quantifier';
    case 'both-truth':
    case 'both-tricksters':
    case 'at-least-one-truth':
      return 'compound';
    case 'if-then':
      return 'conditional';
  }
}

/** Pure propositional evaluator for a statement under a candidate truth assignment. */
export function evaluateStatement(expr: StatementExpr, assignment: TruthAssignment): boolean {
  switch (expr.kind) {
    case 'is-truth':
      return Boolean(assignment[expr.target]);
    case 'is-trickster':
      return !assignment[expr.target];
    case 'same-type':
      return Boolean(assignment[expr.left]) === Boolean(assignment[expr.right]);
    case 'diff-type':
      return Boolean(assignment[expr.left]) !== Boolean(assignment[expr.right]);
    case 'exact-truth-count': {
      let count = 0;
      for (let i = 0; i < assignment.length; i += 1) {
        if (assignment[i]) count += 1;
      }
      return count === expr.count;
    }
    case 'at-least-truth-count': {
      let count = 0;
      for (let i = 0; i < assignment.length; i += 1) {
        if (assignment[i]) count += 1;
      }
      return count >= expr.count;
    }
    case 'all-tricksters':
      return assignment.every((value) => !value);
    case 'all-truth':
      return assignment.every((value) => value);
    case 'both-truth':
      return Boolean(assignment[expr.left]) && Boolean(assignment[expr.right]);
    case 'both-tricksters':
      return !assignment[expr.left] && !assignment[expr.right];
    case 'at-least-one-truth':
      return Boolean(assignment[expr.left]) || Boolean(assignment[expr.right]);
    case 'if-then': {
      const antecedent = Boolean(assignment[expr.antecedentTarget]) === expr.antecedentTruth;
      const consequent = Boolean(assignment[expr.consequentTarget]) === expr.consequentTruth;
      return !antecedent || consequent;
    }
  }
}

/** Render a structured statement expression into crisp, unambiguous English. */
export function formatStatementText(
  speakerIndex: number,
  keepers: readonly KeeperProfile[],
  expr: StatementExpr,
): string {
  const n = keepers.length;
  const nameOf = (idx: number): string => keepers[idx]?.name ?? `Keeper ${idx + 1}`;
  const subjClause = (idx: number, truth: boolean): string => {
    const role = truth ? 'a Truth-Teller' : 'a Trickster';
    return idx === speakerIndex ? `I am ${role}` : `${nameOf(idx)} is ${role}`;
  };

  switch (expr.kind) {
    case 'is-truth':
      return `${nameOf(expr.target)} is a Truth-Teller.`;
    case 'is-trickster':
      return `${nameOf(expr.target)} is a Trickster.`;
    case 'same-type': {
      if (expr.left === speakerIndex) {
        return `${nameOf(expr.right)} and I are the same type.`;
      }
      if (expr.right === speakerIndex) {
        return `${nameOf(expr.left)} and I are the same type.`;
      }
      return `${nameOf(expr.left)} and ${nameOf(expr.right)} are the same type.`;
    }
    case 'diff-type': {
      if (expr.left === speakerIndex) {
        return `${nameOf(expr.right)} and I are different types.`;
      }
      if (expr.right === speakerIndex) {
        return `${nameOf(expr.left)} and I are different types.`;
      }
      return `${nameOf(expr.left)} and ${nameOf(expr.right)} are different types.`;
    }
    case 'exact-truth-count':
      return expr.count === 1
        ? 'Exactly one of us is a Truth-Teller.'
        : 'Exactly two of us are Truth-Tellers.';
    case 'at-least-truth-count':
      return expr.count === 1
        ? 'At least one of us is a Truth-Teller.'
        : 'At least two of us are Truth-Tellers.';
    case 'all-tricksters':
      return n === 2 ? 'Both of us are Tricksters.' : 'All of us are Tricksters.';
    case 'all-truth':
      return n === 2 ? 'Both of us are Truth-Tellers.' : 'All of us are Truth-Tellers.';
    case 'both-truth':
      if (n === 2) return 'Both of us are Truth-Tellers.';
      return `Both ${nameOf(expr.left)} and ${nameOf(expr.right)} are Truth-Tellers.`;
    case 'both-tricksters':
      if (n === 2) return 'Neither of us is a Truth-Teller.';
      return `Neither ${nameOf(expr.left)} nor ${nameOf(expr.right)} is a Truth-Teller.`;
    case 'at-least-one-truth':
      if (n === 2) return 'At least one of us is a Truth-Teller.';
      return `At least one of ${nameOf(expr.left)} or ${nameOf(expr.right)} is a Truth-Teller.`;
    case 'if-then':
      return `If ${subjClause(expr.antecedentTarget, expr.antecedentTruth)}, then ${subjClause(expr.consequentTarget, expr.consequentTruth)}.`;
  }
}

export function buildKeeperStatement(
  speakerIndex: number,
  keepers: readonly KeeperProfile[],
  expr: StatementExpr,
): KeeperStatement {
  const speaker = keepers[speakerIndex];
  return {
    speakerIndex,
    speakerId: speaker?.id ?? `keeper-${speakerIndex}`,
    expr,
    category: statementCategoryOf(expr),
    text: formatStatementText(speakerIndex, keepers, expr),
  };
}

/**
 * Exhaustive 2^N truth-table solver.
 * Enumerates every possible assignment of Truth-Teller (`true`) and Trickster
 * (`false`) across `keepers` and returns every assignment where every speaker's
 * truth value equals the evaluated truth value of their statement.
 */
export function solveAssignments(
  keepers: readonly { readonly id: string }[] | readonly string[],
  statements: readonly KeeperStatement[],
): readonly TruthAssignment[] {
  const n = keepers.length;
  if (n <= 0 || n > 8) return [];
  const totalMasks = 1 << n;
  const solutions: TruthAssignment[] = [];

  for (let mask = 0; mask < totalMasks; mask += 1) {
    const assignment: boolean[] = new Array(n);
    for (let i = 0; i < n; i += 1) {
      assignment[i] = Boolean((mask >> i) & 1);
    }

    let consistent = true;
    for (let s = 0; s < statements.length; s += 1) {
      const stmt = statements[s];
      const speakerTruth = assignment[stmt.speakerIndex];
      const statementValue = evaluateStatement(stmt.expr, assignment);
      if (speakerTruth !== statementValue) {
        consistent = false;
        break;
      }
    }

    if (consistent) {
      solutions.push(assignment);
    }
  }

  return solutions;
}

export function assignmentToMask(assignment: TruthAssignment): number {
  let mask = 0;
  for (let i = 0; i < assignment.length; i += 1) {
    if (assignment[i]) {
      mask |= 1 << i;
    }
  }
  return mask;
}

export function maskToAssignment(mask: number, count: number): TruthAssignment {
  const result: boolean[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    result[i] = Boolean((mask >> i) & 1);
  }
  return result;
}

export function formatMaskOption(
  mask: number,
  keepers: readonly KeeperProfile[],
): AnswerOption {
  const truthKeepers: KeeperProfile[] = [];
  for (let i = 0; i < keepers.length; i += 1) {
    if ((mask >> i) & 1) {
      truthKeepers.push(keepers[i]);
    }
  }
  const truthIds = truthKeepers.map((k) => k.id);

  let label: string;
  let accessibilityLabel: string;

  if (keepers.length === 2) {
    if (truthKeepers.length === 0) {
      label = 'Neither';
      accessibilityLabel = 'Neither keeper tells the truth';
    } else if (truthKeepers.length === 1) {
      label = `Only ${truthKeepers[0].name}`;
      accessibilityLabel = `Only ${truthKeepers[0].name} tells the truth`;
    } else {
      label = `Both ${keepers[0].name} & ${keepers[1].name}`;
      accessibilityLabel = `Both ${keepers[0].name} and ${keepers[1].name} tell the truth`;
    }
  } else {
    if (truthKeepers.length === 0) {
      label = 'None of them';
      accessibilityLabel = 'None of the keepers tell the truth';
    } else if (truthKeepers.length === 1) {
      label = `Only ${truthKeepers[0].name}`;
      accessibilityLabel = `Only ${truthKeepers[0].name} tells the truth`;
    } else if (truthKeepers.length === keepers.length) {
      label = 'All three';
      accessibilityLabel = 'All three keepers tell the truth';
    } else {
      label = `${truthKeepers[0].name} & ${truthKeepers[1].name}`;
      accessibilityLabel = `${truthKeepers[0].name} and ${truthKeepers[1].name} tell the truth`;
    }
  }

  return {
    id: `mask-${mask}`,
    mask,
    label,
    accessibilityLabel,
    truthIds,
  };
}

function buildOptionsForRound(
  keepers: readonly KeeperProfile[],
  correctMask: number,
  rng: Rng,
): readonly AnswerOption[] {
  const totalMasks = 1 << keepers.length;
  if (keepers.length === 2) {
    const allMasks = rng.shuffle([0, 1, 2, 3]);
    return allMasks.map((mask) => formatMaskOption(mask, keepers));
  }

  // For 3 keepers (8 masks), combine Hamming-distance-1 neighbors with other masks
  // so distractors are plausible and mutually exclusive.
  const dist1: number[] = [];
  const other: number[] = [];
  for (let m = 0; m < totalMasks; m += 1) {
    if (m === correctMask) continue;
    const xor = m ^ correctMask;
    const bits = ((xor >> 0) & 1) + ((xor >> 1) & 1) + ((xor >> 2) & 1);
    if (bits === 1) dist1.push(m);
    else other.push(m);
  }
  const shuffledDist1 = rng.shuffle(dist1);
  const shuffledOther = rng.shuffle(other);
  const distractors = [...shuffledDist1.slice(0, 2), shuffledOther[0] ?? shuffledDist1[2]].slice(
    0,
    3,
  );
  const chosenMasks = rng.shuffle([correctMask, ...distractors]);
  return chosenMasks.map((mask) => formatMaskOption(mask, keepers));
}

function candidateExpressionsForSpeaker(
  speakerIndex: number,
  keeperCount: 2 | 3,
  allowedCategories: readonly StatementCategory[],
): readonly StatementExpr[] {
  const allowed = new Set<StatementCategory>(allowedCategories);
  const list: StatementExpr[] = [];
  const others: number[] = [];
  for (let i = 0; i < keeperCount; i += 1) {
    if (i !== speakerIndex) others.push(i);
  }

  if (allowed.has('direct')) {
    for (const target of others) {
      list.push({ kind: 'is-truth', target });
      list.push({ kind: 'is-trickster', target });
    }
  }

  if (allowed.has('sameness')) {
    for (let left = 0; left < keeperCount; left += 1) {
      for (let right = left + 1; right < keeperCount; right += 1) {
        list.push({ kind: 'same-type', left, right });
        list.push({ kind: 'diff-type', left, right });
      }
    }
  }

  if (allowed.has('quantifier')) {
    list.push({ kind: 'exact-truth-count', count: 1 });
    list.push({ kind: 'at-least-truth-count', count: 1 });
    list.push({ kind: 'all-tricksters' });
    list.push({ kind: 'all-truth' });
    if (keeperCount === 3) {
      list.push({ kind: 'exact-truth-count', count: 2 });
      list.push({ kind: 'at-least-truth-count', count: 2 });
    }
  }

  if (allowed.has('compound')) {
    for (let left = 0; left < keeperCount; left += 1) {
      for (let right = left + 1; right < keeperCount; right += 1) {
        list.push({ kind: 'both-truth', left, right });
        list.push({ kind: 'both-tricksters', left, right });
        list.push({ kind: 'at-least-one-truth', left, right });
      }
    }
  }

  if (allowed.has('conditional')) {
    for (let ant = 0; ant < keeperCount; ant += 1) {
      for (let con = 0; con < keeperCount; con += 1) {
        if (ant === con) continue;
        // Prefer conditionals whose antecedent is another keeper so vacuous self-reference
        // stays clear and readable, especially on 3-keeper rounds.
        if (ant === speakerIndex) continue;
        list.push({
          kind: 'if-then',
          antecedentTarget: ant,
          antecedentTruth: true,
          consequentTarget: con,
          consequentTruth: true,
        });
        list.push({
          kind: 'if-then',
          antecedentTarget: ant,
          antecedentTruth: true,
          consequentTarget: con,
          consequentTruth: false,
        });
        list.push({
          kind: 'if-then',
          antecedentTarget: ant,
          antecedentTruth: false,
          consequentTarget: con,
          consequentTruth: true,
        });
      }
    }
  }

  return list;
}

/**
 * Verify that removing any single statement breaks uniqueness, ensuring every
 * keeper's statement genuinely contributes to the deduction.
 */
function isMinimalClueSet(
  keepers: readonly KeeperProfile[],
  statements: readonly KeeperStatement[],
): boolean {
  for (let skip = 0; skip < statements.length; skip += 1) {
    const subset = statements.filter((_, idx) => idx !== skip);
    if (solveAssignments(keepers, subset).length <= 1) {
      return false;
    }
  }
  return true;
}

function noSingleStatementDeterminesSolution(
  keepers: readonly KeeperProfile[],
  statements: readonly KeeperStatement[],
): boolean {
  for (let i = 0; i < statements.length; i += 1) {
    if (solveAssignments(keepers, [statements[i]]).length <= 1) {
      return false;
    }
  }
  return true;
}

function buildFallbackStatements(
  keepers: readonly KeeperProfile[],
  level: number,
): readonly KeeperStatement[] {
  const clamped = Math.max(0, Math.min(ORACLE_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  switch (clamped) {
    case 0:
      // Unique solution: (T, F)
      return [
        buildKeeperStatement(0, keepers, { kind: 'is-trickster', target: 1 }),
        buildKeeperStatement(1, keepers, { kind: 'same-type', left: 0, right: 1 }),
      ];
    case 1:
      // Unique solution: (F, T)
      return [
        buildKeeperStatement(0, keepers, { kind: 'both-truth', left: 0, right: 1 }),
        buildKeeperStatement(1, keepers, { kind: 'is-trickster', target: 0 }),
      ];
    case 2:
      // Unique solution: (F, F)
      return [
        buildKeeperStatement(0, keepers, {
          kind: 'if-then',
          antecedentTarget: 1,
          antecedentTruth: false,
          consequentTarget: 0,
          consequentTruth: true,
        }),
        buildKeeperStatement(1, keepers, { kind: 'diff-type', left: 0, right: 1 }),
      ];
    case 3:
      // Unique solution: (T, F, F)
      return [
        buildKeeperStatement(0, keepers, { kind: 'is-trickster', target: 1 }),
        buildKeeperStatement(1, keepers, { kind: 'same-type', left: 0, right: 2 }),
        buildKeeperStatement(2, keepers, { kind: 'is-truth', target: 1 }),
      ];
    case 4:
      // Unique solution: (F, T, F)
      return [
        buildKeeperStatement(0, keepers, { kind: 'at-least-truth-count', count: 2 }),
        buildKeeperStatement(1, keepers, { kind: 'is-trickster', target: 0 }),
        buildKeeperStatement(2, keepers, { kind: 'same-type', left: 0, right: 1 }),
      ];
    case 5:
    default:
      // Unique solution: (T, F, F)
      return [
        buildKeeperStatement(0, keepers, {
          kind: 'if-then',
          antecedentTarget: 1,
          antecedentTruth: true,
          consequentTarget: 2,
          consequentTruth: true,
        }),
        buildKeeperStatement(1, keepers, { kind: 'both-truth', left: 0, right: 2 }),
        buildKeeperStatement(2, keepers, { kind: 'exact-truth-count', count: 2 }),
      ];
  }
}

function generateRoundAtLevel(
  rng: Rng,
  roundIndex: number,
  levelConfig: OracleAdaptiveLevelConfig,
): OracleRound {
  const keepers = rng.shuffle(KEEPER_ROSTER).slice(0, levelConfig.keeperCount);
  const pools = keepers.map((_, speakerIdx) =>
    candidateExpressionsForSpeaker(speakerIdx, levelConfig.keeperCount, levelConfig.allowedCategories),
  );
  const preferredSet = new Set<StatementCategory>(levelConfig.preferredCategories);

  let chosenStatements: readonly KeeperStatement[] | null = null;
  let chosenSolution: TruthAssignment | null = null;

  // Pass 1: Strict minimal clue set with at least one signature category statement.
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const statements: KeeperStatement[] = [];
    const seenTexts = new Set<string>();
    let duplicateText = false;
    let hasPreferred = false;

    for (let speakerIdx = 0; speakerIdx < keepers.length; speakerIdx += 1) {
      const expr = rng.pick(pools[speakerIdx]);
      const stmt = buildKeeperStatement(speakerIdx, keepers, expr);
      if (seenTexts.has(stmt.text)) {
        duplicateText = true;
        break;
      }
      seenTexts.add(stmt.text);
      if (preferredSet.has(stmt.category)) {
        hasPreferred = true;
      }
      statements.push(stmt);
    }

    if (duplicateText || !hasPreferred) continue;
    const solutions = solveAssignments(keepers, statements);
    if (solutions.length !== 1) continue;
    if (!isMinimalClueSet(keepers, statements)) continue;

    chosenStatements = statements;
    chosenSolution = solutions[0];
    break;
  }

  // Pass 2: Relax minimality slightly while still forbidding single-statement giveaways.
  if (!chosenStatements || !chosenSolution) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const statements: KeeperStatement[] = [];
      const seenTexts = new Set<string>();
      let duplicateText = false;

      for (let speakerIdx = 0; speakerIdx < keepers.length; speakerIdx += 1) {
        const expr = rng.pick(pools[speakerIdx]);
        const stmt = buildKeeperStatement(speakerIdx, keepers, expr);
        if (seenTexts.has(stmt.text)) {
          duplicateText = true;
          break;
        }
        seenTexts.add(stmt.text);
        statements.push(stmt);
      }

      if (duplicateText) continue;
      const solutions = solveAssignments(keepers, statements);
      if (solutions.length !== 1) continue;
      if (!noSingleStatementDeterminesSolution(keepers, statements)) continue;

      chosenStatements = statements;
      chosenSolution = solutions[0];
      break;
    }
  }

  // Pass 3: Deterministic verified fallback schema parameterized by this round's keepers.
  if (!chosenStatements || !chosenSolution) {
    const fallbackStatements = buildFallbackStatements(keepers, levelConfig.level);
    const fallbackSolutions = solveAssignments(keepers, fallbackStatements);
    chosenStatements = fallbackStatements;
    chosenSolution = fallbackSolutions[0];
  }

  const correctMask = assignmentToMask(chosenSolution);
  const options = buildOptionsForRound(keepers, correctMask, rng);

  return {
    index: roundIndex,
    adaptiveLevel: levelConfig.level,
    keepers,
    statements: chosenStatements,
    solution: chosenSolution,
    correctMask,
    options,
    timeLimitMs: levelConfig.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level.
 */
export function generateAdaptiveOracleRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): OracleRound {
  const levelConfig = getOracleAdaptiveLevel(adaptiveLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::adaptive::${seed}::r${roundIndex}-lvl${levelConfig.level}`,
  );
  return generateRoundAtLevel(rng, roundIndex, levelConfig);
}

/**
 * Deterministic seeded generator for a full fixed-difficulty Oracle Gate session.
 */
export function generateOracleSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly OracleRound[] } {
  const config = difficultyConfigFor(level);
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${level}::${seed}`);
  const rounds: OracleRound[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const progress = config.rounds > 1 ? i / (config.rounds - 1) : 0;
    const tier = Math.round(config.minTier + (config.maxTier - config.minTier) * progress);
    const levelConfig = getOracleAdaptiveLevel(tier);
    const roundRng = rng.fork(`r${i}-t${levelConfig.level}`);
    rounds.push(generateRoundAtLevel(roundRng, i, levelConfig));
  }

  return { config, rounds };
}

/**
 * Deterministic, truth-table-verified 2-step interactive tutorial puzzles.
 * - Step 0: Ada says "Bram is a Trickster.", Bram says "Both of us are Tricksters." -> Only Ada.
 * - Step 1: Cora says "Dax and I are different types.", Dax says "Cora is a Truth-Teller." -> Neither.
 */
export function buildTutorialRound(step: 0 | 1): OracleRound {
  if (step === 0) {
    const keepers: readonly KeeperProfile[] = [KEEPER_ROSTER[0], KEEPER_ROSTER[1]];
    const statements: readonly KeeperStatement[] = [
      buildKeeperStatement(0, keepers, { kind: 'is-trickster', target: 1 }),
      buildKeeperStatement(1, keepers, { kind: 'all-tricksters' }),
    ];
    const solutions = solveAssignments(keepers, statements);
    const solution = solutions[0];
    const correctMask = assignmentToMask(solution);
    const options: readonly AnswerOption[] = [1, 2, 3, 0].map((mask) =>
      formatMaskOption(mask, keepers),
    );
    return {
      index: 0,
      adaptiveLevel: 0,
      keepers,
      statements,
      solution,
      correctMask,
      options,
      timeLimitMs: 16000,
    };
  }

  const keepers: readonly KeeperProfile[] = [KEEPER_ROSTER[2], KEEPER_ROSTER[3]];
  const statements: readonly KeeperStatement[] = [
    buildKeeperStatement(0, keepers, { kind: 'diff-type', left: 0, right: 1 }),
    buildKeeperStatement(1, keepers, { kind: 'is-truth', target: 0 }),
  ];
  const solutions = solveAssignments(keepers, statements);
  const solution = solutions[0];
  const correctMask = assignmentToMask(solution);
  const options: readonly AnswerOption[] = [1, 2, 3, 0].map((mask) =>
    formatMaskOption(mask, keepers),
  );
  return {
    index: 1,
    adaptiveLevel: 1,
    keepers,
    statements,
    solution,
    correctMask,
    options,
    timeLimitMs: 16000,
  };
}

export function createEmptyStats(): OracleSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    twoKeeperCorrect: 0,
    twoKeeperTotal: 0,
    threeKeeperCorrect: 0,
    threeKeeperTotal: 0,
    streak: 0,
    bestStreak: 0,
    reactionTimesMs: [],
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
  round: OracleRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - reactionMs / Math.max(1, round.timeLimitMs));
  const base = round.keepers.length === 3 ? 140 : 100;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 6) * 20;
  const complexityBonus = round.adaptiveLevel * 12;
  return base + speedBonus + streakBonus + complexityBonus;
}

export interface OracleSessionSummary {
  readonly accuracy: number;
  readonly threeKeeperAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: OracleSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): OracleSessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const threeKeeperAccuracy =
    stats.threeKeeperTotal > 0 ? stats.threeKeeperCorrect / stats.threeKeeperTotal : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      threeKeeperAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  // Speed bonus rewards confident deduction without punishing careful reading.
  const speedScore =
    meanReactionMs === null
      ? 0
      : clamp01(1 - (meanReactionMs - 2500) / Math.max(4000, config.roundTimeMs - 2500));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;

  const normalizedResult = clamp01(accuracy * 0.78 + speedScore * 0.12 + streakScore * 0.1);

  return {
    accuracy,
    threeKeeperAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialOracleGateState(): OracleGateState {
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
    staircase: createOracleAdaptiveStaircase(ORACLE_ADAPTIVE_START_LEVEL),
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
  stats: OracleSessionStats,
  round: OracleRound,
  correct: boolean,
  timedOut: boolean,
  reactionMs: number | null,
  pointsEarned: number,
): OracleSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const reactionTimesMs =
    reactionMs !== null ? [...stats.reactionTimesMs, reactionMs] : stats.reactionTimesMs;
  const isThreeKeeper = round.keepers.length === 3;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    twoKeeperCorrect: stats.twoKeeperCorrect + (!isThreeKeeper && correct ? 1 : 0),
    twoKeeperTotal: stats.twoKeeperTotal + (!isThreeKeeper ? 1 : 0),
    threeKeeperCorrect: stats.threeKeeperCorrect + (isThreeKeeper && correct ? 1 : 0),
    threeKeeperTotal: stats.threeKeeperTotal + (isThreeKeeper ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    reactionTimesMs,
  };
}

export function oracleGateReducer(
  state: OracleGateState,
  action: OracleGateAction,
): OracleGateState {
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
      const freshStaircase = createOracleAdaptiveStaircase(ORACLE_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly OracleRound[];

      if (isAdaptive) {
        const startStep = getOracleAdaptiveLevel(freshStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveOracleRound(action.seed, 0, freshStaircase.level)];
      } else {
        const generated = generateOracleSession(action.seed, state.difficulty);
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

      const reactionMs = Math.max(120, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.mask === round.correctMask;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, reactionMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepOracleAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getOracleAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeOracleAdaptiveChallengeRating(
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
        stats: recordRoundOutcome(state.stats, round, isCorrect, false, reactionMs, pointsEarned),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenMask: action.mask,
          correctMask: round.correctMask,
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
          ? stepOracleAdaptiveStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getOracleAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeOracleAdaptiveChallengeRating(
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
          chosenMask: null,
          correctMask: round.correctMask,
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
        const nextAdaptiveRound = generateAdaptiveOracleRound(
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
      const syntheticStats: OracleSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 195 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        twoKeeperCorrect: Math.floor(correct / 2),
        twoKeeperTotal: Math.floor(total / 2),
        threeKeeperCorrect: correct - Math.floor(correct / 2),
        threeKeeperTotal: total - Math.floor(total / 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        reactionTimesMs: isWin ? [3800, 4100, 3950] : [9200, 10800],
      };

      const forcedLevel = isWin ? ORACLE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getOracleAdaptiveLevel(forcedLevel);
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createOracleAdaptiveStaircase(forcedLevel)
          : state.staircase;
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
      return assertExhaustive(action, `${GAME_ID}:oracleGateReducer`);
  }
}
