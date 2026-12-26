/**
 * Scroll Recall (`memory-word-list`) — deterministic verbal recognition memory engine.
 *
 * Rey AVLT-inspired multi-round recognition memory with controlled semantic lures:
 * - Uses `@/sdk` deterministic seeded RNG (`createRng`) and Seen-Item LRU deck
 *   (`selectUnseenFirst`, `getSeenIds`, `markSeenIds`) over 20 thematic word clusters
 *   (160 unique English nouns) so consecutive sessions stay fresh.
 * - Uses `@/sdk/adaptive` (`createStaircaseState`, `stepStaircase`) for a 6-level
 *   2-up / 1-down adaptive staircase (starting at Level 2; round pass >= 75% accuracy).
 * - Pure reducer with `assertExhaustive` covering `intro -> study -> probe -> round-feedback -> results`.
 */
import {
  assertExhaustive,
  createRng,
  getSeenIds,
  markSeenIds,
  selectUnseenFirst,
  type DifficultyLevel,
} from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

import {
  WORD_CLUSTERS,
  type WordCluster,
} from './content/word-sets';

export {
  TUTORIAL_PROBES,
  TUTORIAL_STUDY_WORDS,
  WORD_CLUSTERS,
  type TutorialProbeItem,
  type WordCluster,
} from './content/word-sets';

export const GAME_ID = 'memory-word-list' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export type ProbeJudgment = 'seen' | 'new';
export type ProbeLureKind = 'target' | 'semantic' | 'unrelated';

export interface ScrollProbe {
  readonly word: string;
  readonly clusterId: string;
  readonly wasStudied: boolean;
  readonly lureKind: ProbeLureKind;
}

export interface ScrollRecallRound {
  readonly index: number;
  readonly clusterIds: readonly string[];
  readonly clusterThemes: readonly string[];
  readonly studyWords: readonly string[];
  readonly probes: readonly ScrollProbe[];
  readonly studyMs: number;
  readonly semanticLureRatio: number;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly studyCount: number;
  readonly studyMs: number;
  readonly semanticLureRatio: number;
  readonly challengeRating: number;
}

export interface ScrollAdaptiveLevelConfig {
  readonly level: number;
  readonly studyCount: number;
  readonly studyMs: number;
  readonly semanticLureRatio: number;
  readonly challengeRating: number;
}

export const SCROLL_ADAPTIVE_START_LEVEL = 2;
export const ROUND_PASS_ACCURACY = 0.75;
export const PERFECT_ROUND_BONUS = 120;

export const SCROLL_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 5,
});

/**
 * 6-level 2-up / 1-down adaptive staircase scaling word-list length (4..8),
 * study scroll duration, and semantic-lure trap proportion (0%..90%).
 */
export const SCROLL_ADAPTIVE_LEVELS: readonly ScrollAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, studyCount: 4, studyMs: 4_500, semanticLureRatio: 0, challengeRating: 0.16 },
  { level: 1, studyCount: 5, studyMs: 4_800, semanticLureRatio: 0, challengeRating: 0.32 },
  { level: 2, studyCount: 5, studyMs: 4_400, semanticLureRatio: 0.4, challengeRating: 0.48 },
  { level: 3, studyCount: 6, studyMs: 4_500, semanticLureRatio: 0.6, challengeRating: 0.65 },
  { level: 4, studyCount: 7, studyMs: 4_600, semanticLureRatio: 0.75, challengeRating: 0.82 },
  { level: 5, studyCount: 8, studyMs: 4_800, semanticLureRatio: 0.9, challengeRating: 1.0 },
]);

export interface LastProbeFeedback {
  readonly word: string;
  readonly judgment: ProbeJudgment;
  readonly wasStudied: boolean;
  readonly lureKind: ProbeLureKind;
  readonly correct: boolean;
  readonly pointsEarned: number;
  readonly reactionMs: number;
}

export interface RoundProgressCounters {
  readonly correctCount: number;
  readonly hits: number;
  readonly targetsTotal: number;
  readonly correctRejections: number;
  readonly luresTotal: number;
}

export interface RoundSummary {
  readonly roundIndex: number;
  readonly correctCount: number;
  readonly totalProbes: number;
  readonly hits: number;
  readonly targetsTotal: number;
  readonly correctRejections: number;
  readonly luresTotal: number;
  readonly accuracy: number;
  readonly passed: boolean;
  readonly perfectBonus: number;
  readonly previousAdaptiveLevel: number;
  readonly nextAdaptiveLevel: number;
}

export interface ScrollRecallSessionStats {
  readonly score: number;
  readonly roundsCompleted: number;
  readonly probesPlayed: number;
  readonly correctCount: number;
  readonly hits: number;
  readonly misses: number;
  readonly correctRejections: number;
  readonly falseAlarms: number;
  readonly semanticLuresCorrect: number;
  readonly semanticLuresTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type ScrollRecallPhase = 'intro' | 'study' | 'probe' | 'round-feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ScrollRecallState {
  readonly phase: ScrollRecallPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly seenClusterIds: readonly string[];
  readonly usedClusterIds: readonly string[];
  readonly usedWords: readonly string[];
  readonly config: DifficultyConfig;
  readonly rounds: readonly ScrollRecallRound[];
  readonly roundIndex: number;
  readonly studyDeadlineMs: number;
  readonly studyRemainingMs: number;
  readonly probeIndex: number;
  readonly probeStartedAtMs: number;
  readonly probeElapsedBeforePauseMs: number;
  readonly roundProgress: RoundProgressCounters;
  readonly lastProbeFeedback: LastProbeFeedback | null;
  readonly lastRoundSummary: RoundSummary | null;
  readonly stats: ScrollRecallSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ScrollRecallAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
      readonly seenClusterIds?: readonly string[];
    }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'study-complete'; readonly nowMs: number }
  | { readonly type: 'judge-probe'; readonly judgment: ProbeJudgment; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getScrollAdaptiveLevel(level: number): ScrollAdaptiveLevelConfig {
  const clamped = Math.max(0, Math.min(SCROLL_ADAPTIVE_LEVELS.length - 1, Math.round(level)));
  return SCROLL_ADAPTIVE_LEVELS[clamped];
}

export function createScrollStaircase(
  initialLevel: number = SCROLL_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, SCROLL_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 2-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepScrollAdaptiveStaircase(
  staircase: StaircaseState,
  passedRound: boolean,
): StaircaseState {
  return stepStaircase(staircase, passedRound);
}

export function computeScrollAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getScrollAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce((sum, lvl) => sum + getScrollAdaptiveLevel(lvl).challengeRating, 0) /
    levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

/** Record played word-cluster IDs in the shared LRU deck keyed by `GAME_ID`. */
export function markScrollClustersSeen(clusterIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, clusterIds, WORD_CLUSTERS.length);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 3,
        studyCount: 4,
        studyMs: 4_500,
        semanticLureRatio: 0,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 3,
        studyCount: 5,
        studyMs: 4_500,
        semanticLureRatio: 0.35,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 4,
        studyCount: 6,
        studyMs: 4_500,
        semanticLureRatio: 0.65,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 4,
        studyCount: 8,
        studyMs: 4_800,
        semanticLureRatio: 0.9,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 4,
        studyCount: SCROLL_ADAPTIVE_LEVELS[SCROLL_ADAPTIVE_START_LEVEL].studyCount,
        studyMs: SCROLL_ADAPTIVE_LEVELS[SCROLL_ADAPTIVE_START_LEVEL].studyMs,
        semanticLureRatio: SCROLL_ADAPTIVE_LEVELS[SCROLL_ADAPTIVE_START_LEVEL].semanticLureRatio,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
  }
}

interface UnrelatedCandidate {
  readonly word: string;
  readonly clusterId: string;
}

/**
 * Deterministically generate one Scroll Recall round.
 *
 * Each round draws 2 thematic clusters (16 words total) from the unseen-first
 * cluster pool. Half of the studied words come from each cluster so plenty of
 * unstudied same-cluster words remain available as precision semantic lures
 * even at `studyCount = 8` and `semanticLureRatio = 0.90`.
 */
export function generateScrollRound(params: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly studyCount: number;
  readonly studyMs: number;
  readonly semanticLureRatio: number;
  readonly seenClusterIds: readonly string[];
  readonly usedClusterIds: readonly string[];
  readonly usedWords: readonly string[];
  readonly salt?: string;
}): ScrollRecallRound {
  const {
    seed,
    roundIndex,
    studyCount,
    studyMs,
    semanticLureRatio,
    seenClusterIds,
    usedClusterIds,
    usedWords,
    salt = 'fixed',
  } = params;

  const clampedStudyCount = Math.max(2, Math.min(8, Math.round(studyCount)));
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::round::${salt}::${seed}::r${roundIndex}`,
  );

  const usedClusterSet = new Set(usedClusterIds);
  const usedWordSet = new Set(usedWords);

  const untouchedClusters = WORD_CLUSTERS.filter(
    (c) => !usedClusterSet.has(c.id) && c.words.every((w) => !usedWordSet.has(w)),
  );
  const freshClusters = WORD_CLUSTERS.filter((c) => !usedClusterSet.has(c.id));
  const clusterPool: readonly WordCluster[] =
    untouchedClusters.length >= 2
      ? untouchedClusters
      : freshClusters.length >= 2
        ? freshClusters
        : WORD_CLUSTERS;

  const pickedClusters = selectUnseenFirst(clusterPool, seenClusterIds, 2, rng.fork('clusters'));
  const clusterA = pickedClusters[0] ?? WORD_CLUSTERS[0];
  const clusterB = pickedClusters[1] ?? WORD_CLUSTERS[1];
  const activeClusterIds = new Set([clusterA.id, clusterB.id]);

  const firstHalfCount = Math.ceil(clampedStudyCount / 2);
  const secondHalfCount = clampedStudyCount - firstHalfCount;

  const unusedA = clusterA.words.filter((w) => !usedWordSet.has(w));
  const unusedB = clusterB.words.filter((w) => !usedWordSet.has(w));
  const wordsA = rng
    .fork('words-a')
    .shuffle(unusedA.length >= firstHalfCount ? unusedA : [...clusterA.words]);
  const wordsB = rng
    .fork('words-b')
    .shuffle(unusedB.length >= secondHalfCount ? unusedB : [...clusterB.words]);

  const targetsA = wordsA.slice(0, firstHalfCount);
  const targetsB = wordsB.slice(0, secondHalfCount);

  const studiedEntries: ScrollProbe[] = [
    ...targetsA.map((word) => ({
      word,
      clusterId: clusterA.id,
      wasStudied: true,
      lureKind: 'target' as const,
    })),
    ...targetsB.map((word) => ({
      word,
      clusterId: clusterB.id,
      wasStudied: true,
      lureKind: 'target' as const,
    })),
  ];

  // Shuffle display order on the study scroll so both clusters interleave naturally.
  const orderedStudied = rng.fork('study-order').shuffle(studiedEntries);
  const studyWords = orderedStudied.map((entry) => entry.word);
  const studyWordSet = new Set(studyWords);

  // Remaining unstudied words from the same 2 clusters act as semantic lures.
  const semanticPool: UnrelatedCandidate[] = [
    ...wordsA.slice(firstHalfCount).map((word) => ({ word, clusterId: clusterA.id })),
    ...wordsB.slice(secondHalfCount).map((word) => ({ word, clusterId: clusterB.id })),
  ].filter((entry) => !studyWordSet.has(entry.word));

  const lureCount = clampedStudyCount;
  const desiredSemantic = Math.max(
    0,
    Math.min(lureCount, Math.round(lureCount * clamp01(semanticLureRatio))),
  );
  const semanticCount = Math.min(desiredSemantic, semanticPool.length);
  const unrelatedCount = lureCount - semanticCount;

  const chosenSemantic = rng
    .fork('semantic-lures')
    .shuffle(semanticPool)
    .slice(0, semanticCount)
    .map<ScrollProbe>((entry) => ({
      word: entry.word,
      clusterId: entry.clusterId,
      wasStudied: false,
      lureKind: 'semantic',
    }));

  // Draw unrelated lures from clusters outside this round and unused earlier in the session.
  const buildUnrelatedPool = (ignoreUsedClusters: boolean, ignoreUsedWords: boolean) => {
    const out: UnrelatedCandidate[] = [];
    for (const cluster of WORD_CLUSTERS) {
      if (activeClusterIds.has(cluster.id)) continue;
      if (!ignoreUsedClusters && usedClusterSet.has(cluster.id)) continue;
      for (const word of cluster.words) {
        if (studyWordSet.has(word)) continue;
        if (!ignoreUsedWords && usedWordSet.has(word)) continue;
        out.push({ word, clusterId: cluster.id });
      }
    }
    return out;
  };

  let unrelatedPool = buildUnrelatedPool(false, false);
  if (unrelatedPool.length < unrelatedCount) {
    unrelatedPool = buildUnrelatedPool(true, false);
  }
  if (unrelatedPool.length < unrelatedCount) {
    unrelatedPool = buildUnrelatedPool(true, true);
  }

  const chosenUnrelated = rng
    .fork('unrelated-lures')
    .shuffle(unrelatedPool)
    .slice(0, unrelatedCount)
    .map<ScrollProbe>((entry) => ({
      word: entry.word,
      clusterId: entry.clusterId,
      wasStudied: false,
      lureKind: 'unrelated',
    }));

  const probes = rng
    .fork('probes')
    .shuffle([...orderedStudied, ...chosenSemantic, ...chosenUnrelated]);

  return {
    index: roundIndex,
    clusterIds: [clusterA.id, clusterB.id],
    clusterThemes: [clusterA.theme, clusterB.theme],
    studyWords,
    probes,
    studyMs,
    semanticLureRatio,
  };
}

/** Generate the next live adaptive round for the current staircase level. */
export function generateAdaptiveScrollRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  seenClusterIds: readonly string[],
  usedClusterIds: readonly string[],
  usedWords: readonly string[],
): ScrollRecallRound {
  const stepCfg = getScrollAdaptiveLevel(adaptiveLevel);
  return generateScrollRound({
    seed,
    roundIndex,
    studyCount: stepCfg.studyCount,
    studyMs: stepCfg.studyMs,
    semanticLureRatio: stepCfg.semanticLureRatio,
    seenClusterIds,
    usedClusterIds,
    usedWords,
    salt: `adaptive-lvl${stepCfg.level}`,
  });
}

/**
 * Deterministically generate all rounds for a fixed-difficulty session,
 * exhausting unseen word clusters first and ensuring zero word repeats across rounds.
 */
export function generateScrollRecallSession(
  seed: string,
  level: DifficultyLevel,
  seenClusterIds: readonly string[] = getSeenIds(GAME_ID),
): { readonly config: DifficultyConfig; readonly rounds: readonly ScrollRecallRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: ScrollRecallRound[] = [];
  const usedClusterIds: string[] = [];
  const usedWords: string[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const round = generateScrollRound({
      seed,
      roundIndex: i,
      studyCount: config.studyCount,
      studyMs: config.studyMs,
      semanticLureRatio: config.semanticLureRatio,
      seenClusterIds,
      usedClusterIds,
      usedWords,
      salt: level,
    });
    rounds.push(round);
    usedClusterIds.push(...round.clusterIds);
    usedWords.push(...round.probes.map((p) => p.word));
  }

  return { config, rounds };
}

export function createEmptyRoundProgress(): RoundProgressCounters {
  return {
    correctCount: 0,
    hits: 0,
    targetsTotal: 0,
    correctRejections: 0,
    luresTotal: 0,
  };
}

export function createEmptyStats(): ScrollRecallSessionStats {
  return {
    score: 0,
    roundsCompleted: 0,
    probesPlayed: 0,
    correctCount: 0,
    hits: 0,
    misses: 0,
    correctRejections: 0,
    falseAlarms: 0,
    semanticLuresCorrect: 0,
    semanticLuresTotal: 0,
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

export function computePointsForCorrectProbe(
  probe: ScrollProbe,
  reactionMs: number,
  nextStreak: number,
): number {
  const base = 100;
  const speedRatio = clamp01(1 - (reactionMs - 450) / 2_400);
  const speedBonus = Math.round(speedRatio * 40);
  const streakBonus = Math.min(nextStreak, 8) * 12;
  const semanticTrapBonus = probe.lureKind === 'semantic' ? 25 : 0;
  return base + speedBonus + streakBonus + semanticTrapBonus;
}

export interface ScrollRecallSessionSummary {
  readonly accuracy: number;
  readonly hitRate: number | null;
  readonly falseAlarmRate: number | null;
  readonly discriminability: number | null;
  readonly semanticResistance: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ScrollRecallSessionStats,
  forcedNormalized: number | null = null,
): ScrollRecallSessionSummary {
  const accuracy = stats.probesPlayed > 0 ? stats.correctCount / stats.probesPlayed : 0;
  const targetTotal = stats.hits + stats.misses;
  const lureTotal = stats.correctRejections + stats.falseAlarms;
  const hitRate = targetTotal > 0 ? stats.hits / targetTotal : null;
  const falseAlarmRate = lureTotal > 0 ? stats.falseAlarms / lureTotal : null;
  const discriminability =
    hitRate !== null && falseAlarmRate !== null
      ? Math.round((hitRate - falseAlarmRate) * 1000) / 1000
      : null;
  const semanticResistance =
    stats.semanticLuresTotal > 0
      ? stats.semanticLuresCorrect / stats.semanticLuresTotal
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      hitRate,
      falseAlarmRate,
      discriminability,
      semanticResistance,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanReactionMs === null ? 0 : clamp01(1 - (meanReactionMs - 650) / 2_600);
  const normalizedResult =
    semanticResistance !== null
      ? clamp01(accuracy * 0.78 + semanticResistance * 0.12 + speedScore * 0.1)
      : clamp01(accuracy * 0.86 + speedScore * 0.14);

  return {
    accuracy,
    hitRate,
    falseAlarmRate,
    discriminability,
    semanticResistance,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialScrollRecallState(): ScrollRecallState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    seenClusterIds: [],
    usedClusterIds: [],
    usedWords: [],
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    studyDeadlineMs: 0,
    studyRemainingMs: 0,
    probeIndex: 0,
    probeStartedAtMs: 0,
    probeElapsedBeforePauseMs: 0,
    roundProgress: createEmptyRoundProgress(),
    lastProbeFeedback: null,
    lastRoundSummary: null,
    stats: createEmptyStats(),
    staircase: createScrollStaircase(SCROLL_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function updateAdaptiveConfig(
  baseConfig: DifficultyConfig,
  nextStaircase: StaircaseState,
  levelsHistory: readonly number[],
): DifficultyConfig {
  const stepCfg = getScrollAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    studyCount: stepCfg.studyCount,
    studyMs: stepCfg.studyMs,
    semanticLureRatio: stepCfg.semanticLureRatio,
    challengeRating: computeScrollAdaptiveChallengeRating(nextStaircase.level, levelsHistory),
  };
}

export function scrollRecallReducer(
  state: ScrollRecallState,
  action: ScrollRecallAction,
): ScrollRecallState {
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
      const seenClusterIds = action.seenClusterIds ?? [];
      const baseConfig = difficultyConfigFor(state.difficulty);
      const startStaircase = createScrollStaircase(SCROLL_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly ScrollRecallRound[];
      let usedClusterIds: readonly string[];
      let usedWords: readonly string[];

      if (isAdaptive) {
        const startStep = getScrollAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          studyCount: startStep.studyCount,
          studyMs: startStep.studyMs,
          semanticLureRatio: startStep.semanticLureRatio,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveScrollRound(
          action.seed,
          0,
          startStaircase.level,
          seenClusterIds,
          [],
          [],
        );
        rounds = [firstRound];
        usedClusterIds = [...firstRound.clusterIds];
        usedWords = firstRound.probes.map((p) => p.word);
      } else {
        const generated = generateScrollRecallSession(
          action.seed,
          state.difficulty,
          seenClusterIds,
        );
        config = generated.config;
        rounds = generated.rounds;
        usedClusterIds = rounds.flatMap((r) => [...r.clusterIds]);
        usedWords = rounds.flatMap((r) => r.probes.map((p) => p.word));
      }

      const firstRound = rounds[0];
      const firstStudyMs = firstRound?.studyMs ?? config.studyMs;

      return {
        ...state,
        phase: 'study',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        seenClusterIds,
        usedClusterIds,
        usedWords,
        config,
        rounds,
        roundIndex: 0,
        studyDeadlineMs: action.nowMs + firstStudyMs,
        studyRemainingMs: firstStudyMs,
        probeIndex: 0,
        probeStartedAtMs: action.nowMs,
        probeElapsedBeforePauseMs: 0,
        roundProgress: createEmptyRoundProgress(),
        lastProbeFeedback: null,
        lastRoundSummary: null,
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
      if (state.phase !== 'study' || state.paused) return state;
      const remaining = Math.max(0, state.studyDeadlineMs - action.nowMs);
      if (remaining === state.studyRemainingMs) return state;
      return {
        ...state,
        studyRemainingMs: remaining,
      };
    }

    case 'study-complete': {
      if (state.phase !== 'study' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      return {
        ...state,
        phase: 'probe',
        studyRemainingMs: 0,
        probeIndex: 0,
        probeStartedAtMs: action.nowMs,
        probeElapsedBeforePauseMs: 0,
        roundProgress: createEmptyRoundProgress(),
        lastProbeFeedback: null,
      };
    }

    case 'judge-probe': {
      if (state.phase !== 'probe' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      const probe = round.probes[state.probeIndex];
      if (!probe) return state;

      const expected: ProbeJudgment = probe.wasStudied ? 'seen' : 'new';
      const isCorrect = action.judgment === expected;
      const rawElapsed = Math.max(0, action.nowMs - state.probeStartedAtMs);
      const reactionMs = Math.max(80, Math.round(state.probeElapsedBeforePauseMs + rawElapsed));
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const nextBestStreak = Math.max(state.stats.bestStreak, nextStreak);
      const pointsEarned = isCorrect
        ? computePointsForCorrectProbe(probe, reactionMs, nextStreak)
        : 0;

      const isHit = probe.wasStudied && isCorrect;
      const isMiss = probe.wasStudied && !isCorrect;
      const isCR = !probe.wasStudied && isCorrect;
      const isFA = !probe.wasStudied && !isCorrect;
      const isSemantic = probe.lureKind === 'semantic';

      const nextRoundProgress: RoundProgressCounters = {
        correctCount: state.roundProgress.correctCount + (isCorrect ? 1 : 0),
        hits: state.roundProgress.hits + (isHit ? 1 : 0),
        targetsTotal: state.roundProgress.targetsTotal + (probe.wasStudied ? 1 : 0),
        correctRejections: state.roundProgress.correctRejections + (isCR ? 1 : 0),
        luresTotal: state.roundProgress.luresTotal + (!probe.wasStudied ? 1 : 0),
      };

      const probeFeedback: LastProbeFeedback = {
        word: probe.word,
        judgment: action.judgment,
        wasStudied: probe.wasStudied,
        lureKind: probe.lureKind,
        correct: isCorrect,
        pointsEarned,
        reactionMs,
      };

      const isFinalProbeOfRound = state.probeIndex + 1 >= round.probes.length;
      const perfectBonus =
        isFinalProbeOfRound && nextRoundProgress.correctCount === round.probes.length
          ? PERFECT_ROUND_BONUS
          : 0;

      const nextStats: ScrollRecallSessionStats = {
        score: state.stats.score + pointsEarned + perfectBonus,
        roundsCompleted: state.stats.roundsCompleted + (isFinalProbeOfRound ? 1 : 0),
        probesPlayed: state.stats.probesPlayed + 1,
        correctCount: state.stats.correctCount + (isCorrect ? 1 : 0),
        hits: state.stats.hits + (isHit ? 1 : 0),
        misses: state.stats.misses + (isMiss ? 1 : 0),
        correctRejections: state.stats.correctRejections + (isCR ? 1 : 0),
        falseAlarms: state.stats.falseAlarms + (isFA ? 1 : 0),
        semanticLuresCorrect: state.stats.semanticLuresCorrect + (isSemantic && isCR ? 1 : 0),
        semanticLuresTotal: state.stats.semanticLuresTotal + (isSemantic ? 1 : 0),
        streak: nextStreak,
        bestStreak: nextBestStreak,
        reactionTimesMs: [...state.stats.reactionTimesMs, reactionMs],
      };

      if (!isFinalProbeOfRound) {
        return {
          ...state,
          probeIndex: state.probeIndex + 1,
          probeStartedAtMs: action.nowMs,
          probeElapsedBeforePauseMs: 0,
          roundProgress: nextRoundProgress,
          lastProbeFeedback: probeFeedback,
          stats: nextStats,
        };
      }

      const roundAccuracy =
        round.probes.length > 0 ? nextRoundProgress.correctCount / round.probes.length : 0;
      const passedRound = roundAccuracy >= ROUND_PASS_ACCURACY;
      const prevLevel = state.staircase.level;
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepScrollAdaptiveStaircase(state.staircase, passedRound)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? updateAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      const roundSummary: RoundSummary = {
        roundIndex: state.roundIndex,
        correctCount: nextRoundProgress.correctCount,
        totalProbes: round.probes.length,
        hits: nextRoundProgress.hits,
        targetsTotal: nextRoundProgress.targetsTotal,
        correctRejections: nextRoundProgress.correctRejections,
        luresTotal: nextRoundProgress.luresTotal,
        accuracy: roundAccuracy,
        passed: passedRound,
        perfectBonus,
        previousAdaptiveLevel: prevLevel,
        nextAdaptiveLevel: nextStaircase.level,
      };

      return {
        ...state,
        phase: 'round-feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundProgress: nextRoundProgress,
        lastProbeFeedback: probeFeedback,
        lastRoundSummary: roundSummary,
        stats: nextStats,
      };
    }

    case 'advance-round': {
      if (state.phase !== 'round-feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.config.rounds) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastProbeFeedback: null,
        };
      }

      let nextRounds = state.rounds;
      let nextUsedClusterIds = state.usedClusterIds;
      let nextUsedWords = state.usedWords;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveScrollRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.seenClusterIds,
          state.usedClusterIds,
          state.usedWords,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextUsedClusterIds = [...state.usedClusterIds, ...nextAdaptiveRound.clusterIds];
        nextUsedWords = [...state.usedWords, ...nextAdaptiveRound.probes.map((p) => p.word)];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastProbeFeedback: null,
        };
      }

      return {
        ...state,
        phase: 'study',
        rounds: nextRounds,
        usedClusterIds: nextUsedClusterIds,
        usedWords: nextUsedWords,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        studyDeadlineMs: action.nowMs + nextRound.studyMs,
        studyRemainingMs: nextRound.studyMs,
        probeIndex: 0,
        probeStartedAtMs: action.nowMs,
        probeElapsedBeforePauseMs: 0,
        roundProgress: createEmptyRoundProgress(),
        lastProbeFeedback: null,
        lastRoundSummary: null,
      };
    }

    case 'pause': {
      if (
        (state.phase !== 'study' &&
          state.phase !== 'probe' &&
          state.phase !== 'round-feedback') ||
        state.paused
      ) {
        return state;
      }
      if (state.phase === 'study') {
        return {
          ...state,
          paused: true,
          studyRemainingMs: Math.max(0, state.studyDeadlineMs - action.nowMs),
        };
      }
      if (state.phase === 'probe') {
        const elapsed = Math.max(0, action.nowMs - state.probeStartedAtMs);
        return {
          ...state,
          paused: true,
          probeElapsedBeforePauseMs: state.probeElapsedBeforePauseMs + elapsed,
        };
      }
      return {
        ...state,
        paused: true,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      if (state.phase === 'study') {
        return {
          ...state,
          paused: false,
          studyDeadlineMs: action.nowMs + state.studyRemainingMs,
        };
      }
      if (state.phase === 'probe') {
        return {
          ...state,
          paused: false,
          probeStartedAtMs: action.nowMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const totalRounds = state.config.rounds;
      const probesPerRound = state.config.studyCount * 2;
      const totalProbes = totalRounds * probesPerRound;
      const half = Math.floor(totalProbes / 2);
      const correct = isWin ? totalProbes : Math.max(2, Math.floor(totalProbes * 0.2));
      const hits = isWin ? half : Math.min(half, Math.ceil(correct / 2));
      const cr = isWin ? totalProbes - half : Math.max(0, correct - hits);
      const semanticTotal = Math.round((totalProbes - half) * state.config.semanticLureRatio);

      const syntheticStats: ScrollRecallSessionStats = {
        score: isWin ? totalProbes * 145 + totalRounds * PERFECT_ROUND_BONUS : correct * 105,
        roundsCompleted: totalRounds,
        probesPlayed: totalProbes,
        correctCount: correct,
        hits,
        misses: half - hits,
        correctRejections: cr,
        falseAlarms: totalProbes - half - cr,
        semanticLuresCorrect: isWin ? semanticTotal : 0,
        semanticLuresTotal: semanticTotal,
        streak: isWin ? totalProbes : 0,
        bestStreak: isWin ? totalProbes : 2,
        reactionTimesMs: isWin ? [820, 910, 880] : [2_450, 2_700],
      };

      const forcedLevel = isWin ? SCROLL_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive' ? createScrollStaircase(forcedLevel) : state.staircase;
      const forcedStepCfg = getScrollAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              studyCount: forcedStepCfg.studyCount,
              studyMs: forcedStepCfg.studyMs,
              semanticLureRatio: forcedStepCfg.semanticLureRatio,
              challengeRating: forcedStepCfg.challengeRating,
            }
          : state.config;

      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase: forcedStaircase,
        lastProbeFeedback: null,
        lastRoundSummary: null,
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
      return assertExhaustive(action, `${GAME_ID}:scrollRecallReducer`);
  }
}
