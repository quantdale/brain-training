/**
 * Chronicle Recall (`memory-story-facts`) — deterministic episodic fact-binding engine.
 *
 * Structured associative memory with explicit source-monitoring lures:
 * - Each round composes a deterministic 1-traveler (levels 0..3) or 2-traveler
 *   (levels 4..6) travel chronicle card with strictly distinct values across both
 *   travelers and 3 or 4 attributes (`city`, `item`, `when`, and optional `vessel`).
 * - After the study window expires (or the player taps `Ready`), the chronicle
 *   closes and asks a targeted binding question with 4 pairwise-distinct choices.
 * - On 2-traveler rounds, one distractor is always the OTHER traveler's value for
 *   the queried attribute (a source-monitoring binding lure), testing true
 *   associative binding rather than mere item familiarity.
 * - Uses `@/sdk/adaptive` (`createStaircaseState`, `stepStaircase`) for a 7-level
 *   2-up / 1-down staircase (levels `0..6`, starting at level 2).
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

import {
  ATTRIBUTE_LABELS,
  CHRONICLE_CITIES,
  CHRONICLE_DAYS_SEASONS,
  CHRONICLE_ITEMS,
  CHRONICLE_TRAVELERS,
  CHRONICLE_VESSELS,
  TUTORIAL_STEPS,
  poolForAttribute,
  questionForAttribute,
  type ChronicleAttributeKey,
  type TutorialStepSpec,
} from './content/chronicle-pools';

export {
  ATTRIBUTE_LABELS,
  CHRONICLE_CITIES,
  CHRONICLE_DAYS_SEASONS,
  CHRONICLE_ITEMS,
  CHRONICLE_TRAVELERS,
  CHRONICLE_VESSELS,
  TUTORIAL_STEPS,
  poolForAttribute,
  questionForAttribute,
  type ChronicleAttributeKey,
  type TutorialStepSpec,
};

export const GAME_ID = 'memory-story-facts' as const;
export const GAME_VERSION = '1.0.0' as const;
export const GENERATOR_VERSION = '1.0.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export type ChoiceIndex = 0 | 1 | 2 | 3;
export const CHOICE_INDICES: readonly ChoiceIndex[] = [0, 1, 2, 3] as const;

export interface ChronicleFactRow {
  readonly key: ChronicleAttributeKey;
  readonly label: string;
  readonly value: string;
}

export interface ChronicleEntry {
  readonly traveler: string;
  readonly city: string;
  readonly item: string;
  readonly when: string;
  readonly vessel?: string;
  readonly facts: readonly ChronicleFactRow[];
}

export interface ChronicleChoice {
  readonly index: ChoiceIndex;
  readonly label: string;
  readonly isCorrect: boolean;
  /** True when this distractor belongs to the other traveler on a 2-traveler card. */
  readonly isSourceLure: boolean;
  readonly lureOwner?: string;
}

export interface ChronicleRecallRound {
  readonly index: number;
  readonly entries: readonly ChronicleEntry[];
  readonly travelerCount: 1 | 2;
  readonly attributesPerTraveler: 3 | 4;
  readonly studyMs: number;
  readonly targetTravelerIndex: number;
  readonly targetTraveler: string;
  readonly targetAttribute: ChronicleAttributeKey;
  readonly question: string;
  readonly correctValue: string;
  readonly choices: readonly ChronicleChoice[];
  readonly correctIndex: ChoiceIndex;
  /** Choice index of the other traveler's attribute on 2-traveler rounds, or null on 1-traveler rounds. */
  readonly sourceLureIndex: ChoiceIndex | null;
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly travelerCount: 1 | 2;
  readonly attributesPerTraveler: 3 | 4;
  readonly studyMs: number;
  readonly challengeRating: number;
}

export interface ChronicleAdaptiveLevelConfig {
  readonly level: number;
  readonly travelerCount: 1 | 2;
  readonly attributesPerTraveler: 3 | 4;
  readonly studyMs: number;
  readonly challengeRating: number;
}

export const CHRONICLE_ADAPTIVE_START_LEVEL = 2;

export const CHRONICLE_ADAPTIVE_STAIRCASE_CONFIG: StaircaseConfig = Object.freeze({
  rule: '2-up-1-down',
  maxTier: 6,
});

/**
 * 7-level 2-up / 1-down adaptive staircase (`0..6`, starting at level 2):
 * - Levels 0..3: 1-traveler cards scaling 3 -> 4 attributes and shorter study windows.
 * - Levels 4..6: 2-traveler source-binding cards with explicit binding lures and faster study windows.
 */
export const CHRONICLE_ADAPTIVE_LEVELS: readonly ChronicleAdaptiveLevelConfig[] = Object.freeze([
  { level: 0, travelerCount: 1, attributesPerTraveler: 3, studyMs: 4_600, challengeRating: 0.22 },
  { level: 1, travelerCount: 1, attributesPerTraveler: 3, studyMs: 4_200, challengeRating: 0.34 },
  { level: 2, travelerCount: 1, attributesPerTraveler: 4, studyMs: 3_800, challengeRating: 0.46 },
  { level: 3, travelerCount: 1, attributesPerTraveler: 4, studyMs: 3_500, challengeRating: 0.58 },
  { level: 4, travelerCount: 2, attributesPerTraveler: 3, studyMs: 3_200, challengeRating: 0.70 },
  { level: 5, travelerCount: 2, attributesPerTraveler: 4, studyMs: 2_900, challengeRating: 0.82 },
  { level: 6, travelerCount: 2, attributesPerTraveler: 4, studyMs: 2_600, challengeRating: 0.94 },
]);

export interface ChronicleRoundFeedback {
  readonly roundIndex: number;
  readonly chosenIndex: ChoiceIndex;
  readonly correctIndex: ChoiceIndex;
  readonly correct: boolean;
  readonly hitSourceLure: boolean;
  readonly lureOwner?: string;
  readonly correctValue: string;
  readonly targetTraveler: string;
  readonly targetAttribute: ChronicleAttributeKey;
  readonly pointsEarned: number;
  readonly reactionMs: number;
  readonly previousAdaptiveLevel: number;
  readonly nextAdaptiveLevel: number;
}

export interface ChronicleRecallStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly sourceLureErrors: number;
  readonly sourceBindingRounds: number;
  readonly perfectBindings: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly reactionTimesMs: readonly number[];
}

export type ChronicleRecallPhase = 'intro' | 'study' | 'recall' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface ChronicleRecallState {
  readonly phase: ChronicleRecallPhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly ChronicleRecallRound[];
  readonly recentTravelers: readonly string[];
  readonly roundIndex: number;
  readonly studyDeadlineMs: number;
  readonly studyRemainingMs: number;
  readonly recallStartedAtMs: number;
  readonly recallElapsedBeforePauseMs: number;
  readonly lastFeedback: ChronicleRoundFeedback | null;
  readonly stats: ChronicleRecallStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type ChronicleRecallAction =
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
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'study-complete'; readonly nowMs: number }
  | { readonly type: 'select-choice'; readonly choiceIndex: ChoiceIndex; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function getChronicleAdaptiveLevel(level: number): ChronicleAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(CHRONICLE_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return CHRONICLE_ADAPTIVE_LEVELS[clamped];
}

export function createChronicleStaircase(
  initialLevel: number = CHRONICLE_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(initialLevel, CHRONICLE_ADAPTIVE_STAIRCASE_CONFIG);
}

/** Advance the 2-up / 1-down staircase via `@/sdk/adaptive`. */
export function stepChronicleAdaptiveStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeChronicleAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getChronicleAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getChronicleAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 6,
        travelerCount: 1,
        attributesPerTraveler: 3,
        studyMs: 4_600,
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 8,
        travelerCount: 1,
        attributesPerTraveler: 4,
        studyMs: 3_800,
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 10,
        travelerCount: 2,
        attributesPerTraveler: 3,
        studyMs: 3_200,
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 12,
        travelerCount: 2,
        attributesPerTraveler: 4,
        studyMs: 2_600,
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive': {
      const startCfg = CHRONICLE_ADAPTIVE_LEVELS[CHRONICLE_ADAPTIVE_START_LEVEL];
      return {
        level: 'adaptive',
        rounds: 8,
        travelerCount: startCfg.travelerCount,
        attributesPerTraveler: startCfg.attributesPerTraveler,
        studyMs: startCfg.studyMs,
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    }
  }
}

function getAttributeValue(entry: ChronicleEntry, attribute: ChronicleAttributeKey): string {
  switch (attribute) {
    case 'city':
      return entry.city;
    case 'item':
      return entry.item;
    case 'when':
      return entry.when;
    case 'vessel':
      return entry.vessel ?? '';
  }
}

function buildEntryFacts(
  city: string,
  item: string,
  when: string,
  vessel?: string,
): readonly ChronicleFactRow[] {
  const rows: ChronicleFactRow[] = [
    { key: 'city', label: ATTRIBUTE_LABELS.city, value: city },
    { key: 'item', label: ATTRIBUTE_LABELS.item, value: item },
    { key: 'when', label: ATTRIBUTE_LABELS.when, value: when },
  ];
  if (vessel !== undefined) {
    rows.push({ key: 'vessel', label: ATTRIBUTE_LABELS.vessel, value: vessel });
  }
  return rows;
}

/**
 * Deterministically compose one Chronicle Recall round.
 *
 * Guarantees:
 * - Strictly distinct traveler names and attribute values across both travelers on 2-traveler rounds.
 * - Exactly 4 pairwise-distinct choices from the queried attribute's pool.
 * - On 2-traveler rounds, one distractor is always the other traveler's attribute
 *   (source-monitoring binding lure).
 */
export function generateChronicleRound(params: {
  readonly seed: string;
  readonly roundIndex: number;
  readonly travelerCount: 1 | 2;
  readonly attributesPerTraveler: 3 | 4;
  readonly studyMs: number;
  readonly recentTravelers?: readonly string[];
  readonly salt?: string;
}): ChronicleRecallRound {
  const {
    seed,
    roundIndex,
    travelerCount,
    attributesPerTraveler,
    studyMs,
    recentTravelers = [],
    salt = 'fixed',
  } = params;

  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::round::${salt}::${seed}::r${roundIndex}`,
  );

  // Prefer travelers not shown in the immediately preceding rounds for variety.
  const recentWindow = new Set(recentTravelers.slice(-6));
  const freshTravelers = CHRONICLE_TRAVELERS.filter((name) => !recentWindow.has(name));
  const travelerPool =
    freshTravelers.length >= travelerCount ? freshTravelers : CHRONICLE_TRAVELERS;

  const pickedTravelers = rng.fork('travelers').shuffle([...travelerPool]).slice(0, travelerCount);
  const pickedCities = rng.fork('cities').shuffle([...CHRONICLE_CITIES]).slice(0, travelerCount);
  const pickedItems = rng.fork('items').shuffle([...CHRONICLE_ITEMS]).slice(0, travelerCount);
  const pickedWhens = rng
    .fork('whens')
    .shuffle([...CHRONICLE_DAYS_SEASONS])
    .slice(0, travelerCount);
  const pickedVessels =
    attributesPerTraveler === 4
      ? rng.fork('vessels').shuffle([...CHRONICLE_VESSELS]).slice(0, travelerCount)
      : [];

  const entries: ChronicleEntry[] = [];
  for (let i = 0; i < travelerCount; i += 1) {
    const vessel = attributesPerTraveler === 4 ? pickedVessels[i] : undefined;
    entries.push({
      traveler: pickedTravelers[i],
      city: pickedCities[i],
      item: pickedItems[i],
      when: pickedWhens[i],
      ...(vessel !== undefined ? { vessel } : {}),
      facts: buildEntryFacts(pickedCities[i], pickedItems[i], pickedWhens[i], vessel),
    });
  }

  const activeAttributes: readonly ChronicleAttributeKey[] =
    attributesPerTraveler === 4
      ? ['city', 'item', 'when', 'vessel']
      : ['city', 'item', 'when'];

  const targetTravelerIndex =
    travelerCount === 2 ? rng.fork('target-traveler').nextInt(2) : 0;
  // Rotate attribute order deterministically per round while still varying via seed.
  const attrRng = rng.fork('target-attr');
  const attrOffset = attrRng.nextInt(activeAttributes.length);
  const targetAttribute =
    activeAttributes[(roundIndex + attrOffset) % activeAttributes.length];

  const targetEntry = entries[targetTravelerIndex];
  const otherEntry = travelerCount === 2 ? entries[1 - targetTravelerIndex] : null;

  const correctValue = getAttributeValue(targetEntry, targetAttribute);
  const lureValue = otherEntry ? getAttributeValue(otherEntry, targetAttribute) : null;

  const excluded = new Set<string>([correctValue]);
  if (lureValue !== null) {
    excluded.add(lureValue);
  }

  const attributePool = poolForAttribute(targetAttribute);
  const remainingDistractors = rng
    .fork('distractors')
    .shuffle(attributePool.filter((value) => !excluded.has(value)));

  const rawChoices: {
    readonly label: string;
    readonly isCorrect: boolean;
    readonly isSourceLure: boolean;
    readonly lureOwner?: string;
  }[] = [{ label: correctValue, isCorrect: true, isSourceLure: false }];

  if (otherEntry !== null && lureValue !== null) {
    rawChoices.push({
      label: lureValue,
      isCorrect: false,
      isSourceLure: true,
      lureOwner: otherEntry.traveler,
    });
    rawChoices.push(
      { label: remainingDistractors[0], isCorrect: false, isSourceLure: false },
      { label: remainingDistractors[1], isCorrect: false, isSourceLure: false },
    );
  } else {
    rawChoices.push(
      { label: remainingDistractors[0], isCorrect: false, isSourceLure: false },
      { label: remainingDistractors[1], isCorrect: false, isSourceLure: false },
      { label: remainingDistractors[2], isCorrect: false, isSourceLure: false },
    );
  }

  const shuffled = rng.fork('choice-order').shuffle(rawChoices);
  const choices: ChronicleChoice[] = shuffled.map((choice, idx) => ({
    index: CHOICE_INDICES[idx],
    label: choice.label,
    isCorrect: choice.isCorrect,
    isSourceLure: choice.isSourceLure,
    ...(choice.lureOwner !== undefined ? { lureOwner: choice.lureOwner } : {}),
  }));

  const correctIndex = choices.find((c) => c.isCorrect)?.index ?? 0;
  const sourceLureIndex = choices.find((c) => c.isSourceLure)?.index ?? null;

  return {
    index: roundIndex,
    entries,
    travelerCount,
    attributesPerTraveler,
    studyMs,
    targetTravelerIndex,
    targetTraveler: targetEntry.traveler,
    targetAttribute,
    question: questionForAttribute(targetAttribute, targetEntry.traveler),
    correctValue,
    choices,
    correctIndex,
    sourceLureIndex,
  };
}

/** Generate the next live adaptive round for the current staircase level. */
export function generateAdaptiveChronicleRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
  recentTravelers: readonly string[] = [],
): ChronicleRecallRound {
  const stepCfg = getChronicleAdaptiveLevel(adaptiveLevel);
  return generateChronicleRound({
    seed,
    roundIndex,
    travelerCount: stepCfg.travelerCount,
    attributesPerTraveler: stepCfg.attributesPerTraveler,
    studyMs: stepCfg.studyMs,
    recentTravelers,
    salt: `adaptive-lvl${stepCfg.level}`,
  });
}

/** Deterministically generate all rounds for a fixed-difficulty session. */
export function generateChronicleSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly ChronicleRecallRound[] } {
  const config = difficultyConfigFor(level);
  const rounds: ChronicleRecallRound[] = [];
  const recentTravelers: string[] = [];

  for (let i = 0; i < config.rounds; i += 1) {
    const round = generateChronicleRound({
      seed,
      roundIndex: i,
      travelerCount: config.travelerCount,
      attributesPerTraveler: config.attributesPerTraveler,
      studyMs: config.studyMs,
      recentTravelers,
      salt: level,
    });
    rounds.push(round);
    recentTravelers.push(...round.entries.map((e) => e.traveler));
  }

  return { config, rounds };
}

export function createEmptyStats(): ChronicleRecallStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    sourceLureErrors: 0,
    sourceBindingRounds: 0,
    perfectBindings: 0,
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

export function computePointsForCorrectAnswer(
  round: ChronicleRecallRound,
  reactionMs: number,
  nextStreak: number,
): number {
  const base = 110;
  const speedRatio = clamp01(1 - (reactionMs - 500) / 3_500);
  const speedBonus = Math.round(speedRatio * 45);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  const bindingBonus = round.travelerCount === 2 ? 40 : 0;
  return base + speedBonus + streakBonus + bindingBonus;
}

export interface ChronicleSessionSummary {
  readonly accuracy: number;
  readonly bindingAccuracy: number | null;
  readonly meanReactionMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: ChronicleRecallStats,
  forcedNormalized: number | null = null,
): ChronicleSessionSummary {
  const accuracy =
    stats.roundsPlayed > 0 ? clamp01(stats.correctCount / stats.roundsPlayed) : 0;
  const bindingAccuracy =
    stats.sourceBindingRounds > 0
      ? clamp01(stats.perfectBindings / stats.sourceBindingRounds)
      : null;
  const meanReactionMs = meanOf(stats.reactionTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      bindingAccuracy,
      meanReactionMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  if (accuracy === 0) {
    return {
      accuracy: 0,
      bindingAccuracy,
      meanReactionMs,
      normalizedResult: 0,
    };
  }

  const speedScore =
    meanReactionMs === null ? 0 : clamp01(1 - (meanReactionMs - 700) / 3_600);
  const normalizedResult =
    bindingAccuracy !== null
      ? clamp01(accuracy * 0.76 + bindingAccuracy * 0.14 + speedScore * 0.1)
      : clamp01(accuracy * 0.86 + speedScore * 0.14);

  return {
    accuracy,
    bindingAccuracy,
    meanReactionMs,
    normalizedResult,
  };
}

export function createInitialChronicleRecallState(): ChronicleRecallState {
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
    recentTravelers: [],
    roundIndex: 0,
    studyDeadlineMs: 0,
    studyRemainingMs: 0,
    recallStartedAtMs: 0,
    recallElapsedBeforePauseMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createChronicleStaircase(CHRONICLE_ADAPTIVE_START_LEVEL),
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
  const stepCfg = getChronicleAdaptiveLevel(nextStaircase.level);
  return {
    ...baseConfig,
    travelerCount: stepCfg.travelerCount,
    attributesPerTraveler: stepCfg.attributesPerTraveler,
    studyMs: stepCfg.studyMs,
    challengeRating: computeChronicleAdaptiveChallengeRating(
      nextStaircase.level,
      levelsHistory,
    ),
  };
}

export function chronicleRecallReducer(
  state: ChronicleRecallState,
  action: ChronicleRecallAction,
): ChronicleRecallState {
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
      const startStaircase = createChronicleStaircase(CHRONICLE_ADAPTIVE_START_LEVEL);

      let config: DifficultyConfig;
      let rounds: readonly ChronicleRecallRound[];
      let recentTravelers: readonly string[];

      if (isAdaptive) {
        const startStep = getChronicleAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          travelerCount: startStep.travelerCount,
          attributesPerTraveler: startStep.attributesPerTraveler,
          studyMs: startStep.studyMs,
          challengeRating: startStep.challengeRating,
        };
        const firstRound = generateAdaptiveChronicleRound(
          action.seed,
          0,
          startStaircase.level,
          [],
        );
        rounds = [firstRound];
        recentTravelers = firstRound.entries.map((e) => e.traveler);
      } else {
        const generated = generateChronicleSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
        recentTravelers = rounds.flatMap((r) => r.entries.map((e) => e.traveler));
      }

      const firstStudyMs = rounds[0]?.studyMs ?? config.studyMs;

      return {
        ...state,
        phase: 'study',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        recentTravelers,
        roundIndex: 0,
        studyDeadlineMs: action.nowMs + firstStudyMs,
        studyRemainingMs: firstStudyMs,
        recallStartedAtMs: action.nowMs,
        recallElapsedBeforePauseMs: 0,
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
        phase: 'recall',
        studyRemainingMs: 0,
        recallStartedAtMs: action.nowMs,
        recallElapsedBeforePauseMs: 0,
      };
    }

    case 'select-choice': {
      if (state.phase !== 'recall' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      const chosen = round.choices[action.choiceIndex];
      if (!chosen) return state;

      const isCorrect = chosen.isCorrect;
      const hitSourceLure = !isCorrect && chosen.isSourceLure;
      const isSourceBindingRound = round.travelerCount === 2;

      const rawElapsed = Math.max(0, action.nowMs - state.recallStartedAtMs);
      const reactionMs = Math.max(
        80,
        Math.round(state.recallElapsedBeforePauseMs + rawElapsed),
      );
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const nextBestStreak = Math.max(state.stats.bestStreak, nextStreak);
      const pointsEarned = isCorrect
        ? computePointsForCorrectAnswer(round, reactionMs, nextStreak)
        : 0;

      const nextStats: ChronicleRecallStats = {
        score: state.stats.score + pointsEarned,
        roundsPlayed: state.stats.roundsPlayed + 1,
        correctCount: state.stats.correctCount + (isCorrect ? 1 : 0),
        wrongCount: state.stats.wrongCount + (isCorrect ? 0 : 1),
        sourceLureErrors: state.stats.sourceLureErrors + (hitSourceLure ? 1 : 0),
        sourceBindingRounds:
          state.stats.sourceBindingRounds + (isSourceBindingRound ? 1 : 0),
        perfectBindings:
          state.stats.perfectBindings + (isSourceBindingRound && isCorrect ? 1 : 0),
        streak: nextStreak,
        bestStreak: nextBestStreak,
        reactionTimesMs: [...state.stats.reactionTimesMs, reactionMs],
      };

      const prevLevel = state.staircase.level;
      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepChronicleAdaptiveStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? updateAdaptiveConfig(state.config, nextStaircase, state.adaptiveLevelsHistory)
          : state.config;

      const feedback: ChronicleRoundFeedback = {
        roundIndex: state.roundIndex,
        chosenIndex: action.choiceIndex,
        correctIndex: round.correctIndex,
        correct: isCorrect,
        hitSourceLure,
        ...(chosen.lureOwner !== undefined ? { lureOwner: chosen.lureOwner } : {}),
        correctValue: round.correctValue,
        targetTraveler: round.targetTraveler,
        targetAttribute: round.targetAttribute,
        pointsEarned,
        reactionMs,
        previousAdaptiveLevel: prevLevel,
        nextAdaptiveLevel: nextStaircase.level,
      };

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        lastFeedback: feedback,
        stats: nextStats,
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
        };
      }

      let nextRounds = state.rounds;
      let nextRecentTravelers = state.recentTravelers;
      let nextHistory = state.adaptiveLevelsHistory;

      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveChronicleRound(
          state.seed,
          nextIndex,
          state.staircase.level,
          state.recentTravelers,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextRecentTravelers = [
          ...state.recentTravelers,
          ...nextAdaptiveRound.entries.map((e) => e.traveler),
        ];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }

      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
        };
      }

      return {
        ...state,
        phase: 'study',
        rounds: nextRounds,
        recentTravelers: nextRecentTravelers,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        studyDeadlineMs: action.nowMs + nextRound.studyMs,
        studyRemainingMs: nextRound.studyMs,
        recallStartedAtMs: action.nowMs,
        recallElapsedBeforePauseMs: 0,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if (
        (state.phase !== 'study' &&
          state.phase !== 'recall' &&
          state.phase !== 'feedback') ||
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
      if (state.phase === 'recall') {
        const elapsed = Math.max(0, action.nowMs - state.recallStartedAtMs);
        return {
          ...state,
          paused: true,
          recallElapsedBeforePauseMs: state.recallElapsedBeforePauseMs + elapsed,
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
      if (state.phase === 'recall') {
        return {
          ...state,
          paused: false,
          recallStartedAtMs: action.nowMs,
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
      const correctCount = isWin ? totalRounds : Math.max(1, Math.floor(totalRounds * 0.2));
      const wrongCount = totalRounds - correctCount;
      const bindingRounds =
        state.config.travelerCount === 2 || state.difficulty === 'adaptive'
          ? Math.max(2, Math.floor(totalRounds / 2))
          : 0;

      const syntheticStats: ChronicleRecallStats = {
        score: isWin ? totalRounds * 175 : correctCount * 115,
        roundsPlayed: totalRounds,
        correctCount,
        wrongCount,
        sourceLureErrors: isWin ? 0 : Math.min(wrongCount, bindingRounds),
        sourceBindingRounds: bindingRounds,
        perfectBindings: isWin ? bindingRounds : 0,
        streak: isWin ? totalRounds : 0,
        bestStreak: isWin ? totalRounds : 1,
        reactionTimesMs: isWin ? [940, 1_020, 890] : [2_650, 2_900],
      };

      const forcedLevel = isWin ? CHRONICLE_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStaircase =
        state.difficulty === 'adaptive'
          ? createChronicleStaircase(forcedLevel)
          : state.staircase;
      const forcedStepCfg = getChronicleAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              travelerCount: forcedStepCfg.travelerCount,
              attributesPerTraveler: forcedStepCfg.attributesPerTraveler,
              studyMs: forcedStepCfg.studyMs,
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
      return assertExhaustive(action, `${GAME_ID}:chronicleRecallReducer`);
  }
}
