/**
 * Brevity Trim — core editorial sentence bank, seeded session generator,
 * alternate-trim validation, seen-item LRU integration, and deterministic
 * scoring engine.
 *
 * Every sentence is authored as a template with `[redundant]` word markers
 * parsed at load time so token indices and clean prose can never drift apart.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import {
  getSeenIds,
  markSeenIds,
  orderUnseenFirst,
  selectUnseenFirst,
} from '@/sdk/seen-items';
import { clamp01 } from '@/components/game-host/studio-persist';

import {
  RAW_SENTENCE_SEEDS,
  type BrevityTier,
  type RawSentenceSeed,
} from './content';

export type { BrevityTier, RawSentenceSeed } from './content';

export const GAME_ID = 'language-brevity-trim' as const;
export const GAME_VERSION = '1.2.0' as const;
export const GENERATOR_VERSION = '1.2.0' as const;
export const CONTENT_VERSION = '2.0.0' as const;
export { SCORING_VERSION } from './versions';

export interface SentenceToken {
  readonly index: number;
  readonly text: string;
  readonly isRedundant: boolean;
}

export interface BrevitySentence {
  readonly id: string;
  readonly tier: BrevityTier;
  readonly tokens: readonly SentenceToken[];
  readonly redundantIndices: readonly number[];
  readonly alternateValidTrimSets: readonly (readonly number[])[];
  readonly editorialNote: string;
  readonly cleanSentence: string;
}

export interface BrevityDifficultyParams {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundBudgetMs: number;
  readonly tiers: readonly BrevityTier[];
}

export interface RoundResultSummary {
  readonly sentenceId: string;
  readonly tier: BrevityTier;
  readonly targetCount: number;
  readonly trimmedCount: number;
  readonly mistakes: number;
  readonly cleared: boolean;
  readonly timedOut: boolean;
  readonly elapsedMs: number;
  readonly remainingFraction: number;
  readonly pointsEarned: number;
}

export interface BrevitySessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCleared: number;
  readonly cleanRounds: number;
  readonly wordsTrimmed: number;
  readonly targetWordsTotal: number;
  readonly mistakes: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly totalAnswerMs: number;
}

const REDUNDANT_TOKEN_RE = /^\[(.+)\]$/;

function parseTemplateTokens(template: string): {
  readonly words: readonly string[];
  readonly redundantIndices: readonly number[];
} {
  const parts = template.trim().split(/\s+/);
  const words: string[] = [];
  const redundantIndices: number[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i];
    const match = REDUNDANT_TOKEN_RE.exec(raw);
    if (match) {
      const inner = match[1];
      if (inner.includes('[') || inner.includes(']')) {
        throw new Error(`Malformed bracket token "${raw}" in template: ${template}`);
      }
      words.push(inner);
      redundantIndices.push(i);
    } else {
      if (raw.includes('[') || raw.includes(']')) {
        throw new Error(`Stray bracket in token "${raw}" in template: ${template}`);
      }
      words.push(raw);
    }
  }

  return { words, redundantIndices };
}

/**
 * Parse a bracket-marked sentence template into immutable word tokens.
 * Tokens wrapped in `[...]` are redundant filler words to trim. Optional
 * `alternateTemplates` declare equally valid trim sets over the exact same
 * word sequence (e.g., `each and every` → trim `[each, and]` or `[and, every]`).
 */
export function parseSentenceTemplate(seed: RawSentenceSeed): BrevitySentence {
  const primary = parseTemplateTokens(seed.template);
  const redundantSet = new Set(primary.redundantIndices);
  const tokens: SentenceToken[] = primary.words.map((text, index) => ({
    index,
    text,
    isRedundant: redundantSet.has(index),
  }));
  const keptWords = primary.words.filter((_, index) => !redundantSet.has(index));

  const alternateValidTrimSets: (readonly number[])[] = [];
  for (const altTemplate of seed.alternateTemplates ?? []) {
    const alt = parseTemplateTokens(altTemplate);
    if (
      alt.words.length !== primary.words.length ||
      alt.words.some((w, idx) => w !== primary.words[idx])
    ) {
      throw new Error(
        `Alternate template words mismatch for ${seed.id}: "${altTemplate}" vs "${seed.template}"`,
      );
    }
    alternateValidTrimSets.push(Object.freeze(alt.redundantIndices));
  }

  return Object.freeze({
    id: seed.id,
    tier: seed.tier,
    tokens: Object.freeze(tokens),
    redundantIndices: Object.freeze(primary.redundantIndices),
    alternateValidTrimSets: Object.freeze(alternateValidTrimSets),
    editorialNote: seed.note,
    cleanSentence: keptWords.join(' '),
  });
}

/** Return the primary trim set followed by any equally valid alternate trim sets. */
export function getAllValidTrimSets(
  sentence: BrevitySentence,
): readonly (readonly number[])[] {
  if (sentence.alternateValidTrimSets.length === 0) {
    return [sentence.redundantIndices];
  }
  return [sentence.redundantIndices, ...sentence.alternateValidTrimSets];
}

function compatibleTrimSets(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[],
): readonly (readonly number[])[] {
  return getAllValidTrimSets(sentence).filter((set) =>
    trimmedIndices.every((idx) => set.includes(idx)),
  );
}

/**
 * Whether tapping `candidateIndex` advances toward at least one valid trim set
 * given the tokens already trimmed in this round.
 */
export function isValidNextTrim(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[],
  candidateIndex: number,
): boolean {
  if (trimmedIndices.includes(candidateIndex)) {
    return false;
  }
  return compatibleTrimSets(sentence, trimmedIndices).some((set) =>
    set.includes(candidateIndex),
  );
}

/** Whether `trimmedIndices` exactly matches any valid trim set for `sentence`. */
export function isTrimSetComplete(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[],
): boolean {
  return getAllValidTrimSets(sentence).some(
    (set) =>
      set.length === trimmedIndices.length &&
      set.every((idx) => trimmedIndices.includes(idx)),
  );
}

/** Target number of cuts for the active compatible trim set. */
export function getTargetCutCount(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[] = [],
): number {
  const compatible = compatibleTrimSets(sentence, trimmedIndices);
  return compatible[0]?.length ?? sentence.redundantIndices.length;
}

/** Indices still needing to be trimmed if the round times out mid-edit. */
export function getRemainingMissedIndices(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[],
): readonly number[] {
  const activeSet =
    compatibleTrimSets(sentence, trimmedIndices)[0] ?? sentence.redundantIndices;
  return activeSet.filter((idx) => !trimmedIndices.includes(idx));
}

/** Render the cleaned prose after removing `trimmedIndices`. */
export function getCleanSentenceForTrims(
  sentence: BrevitySentence,
  trimmedIndices: readonly number[],
): string {
  const removed = new Set(trimmedIndices);
  return sentence.tokens
    .filter((token) => !removed.has(token.index))
    .map((token) => token.text)
    .join(' ');
}

/** Deterministic interactive demo sentence used in the guided tutorial. */
export const TUTORIAL_SENTENCE: BrevitySentence = parseSentenceTemplate({
  id: 'bt-tutorial-01',
  tier: 1,
  template: 'Please return [back] the borrowed compass before sunset.',
  note: '‘Return’ already means to go back.',
});

export const SENTENCE_BANK: readonly BrevitySentence[] = Object.freeze(
  RAW_SENTENCE_SEEDS.map(parseSentenceTemplate),
);

const TIER_1_POOL = SENTENCE_BANK.filter((s) => s.tier === 1);
const TIER_2_POOL = SENTENCE_BANK.filter((s) => s.tier === 2);
const TIER_3_POOL = SENTENCE_BANK.filter((s) => s.tier === 3);

/** Record sentence IDs in the shared LRU deck so subsequent runs draw fresh items first. */
export function markBrevitySentencesSeen(sentenceIds: readonly string[]): readonly string[] {
  return markSeenIds(GAME_ID, sentenceIds, SENTENCE_BANK.length);
}

export function paramsForDifficulty(level: DifficultyLevel): BrevityDifficultyParams {
  switch (level) {
    case 'easy':
      return { level: 'easy', rounds: 8, roundBudgetMs: 18_000, tiers: [1] };
    case 'normal':
      return { level: 'normal', rounds: 10, roundBudgetMs: 15_000, tiers: [1, 2] };
    case 'hard':
      return { level: 'hard', rounds: 10, roundBudgetMs: 13_000, tiers: [2, 3] };
    case 'expert':
      return { level: 'expert', rounds: 12, roundBudgetMs: 11_000, tiers: [3] };
    case 'adaptive':
    default:
      return { level: 'adaptive', rounds: 10, roundBudgetMs: 14_000, tiers: [1, 2, 3] };
  }
}

export interface BrevityAdaptiveStepConfig {
  readonly step: number;
  readonly tier: BrevityTier;
  readonly roundBudgetMs: number;
  readonly challengeRating: number;
}

export const BREVITY_ADAPTIVE_START_STEP = 2;

/**
 * 6-step 2-up / 1-down dynamic adaptive staircase spanning T1 ↔ T2 ↔ T3
 * sentences and tightening/relaxing the per-round time budget.
 */
export const BREVITY_ADAPTIVE_STEPS: readonly BrevityAdaptiveStepConfig[] = Object.freeze([
  { step: 0, tier: 1, roundBudgetMs: 18_000, challengeRating: 0.2 },
  { step: 1, tier: 1, roundBudgetMs: 15_500, challengeRating: 0.36 },
  { step: 2, tier: 2, roundBudgetMs: 14_000, challengeRating: 0.52 },
  { step: 3, tier: 2, roundBudgetMs: 12_500, challengeRating: 0.7 },
  { step: 4, tier: 3, roundBudgetMs: 11_000, challengeRating: 0.86 },
  { step: 5, tier: 3, roundBudgetMs: 9_500, challengeRating: 1.0 },
]);

export function getBrevityAdaptiveStep(step: number): BrevityAdaptiveStepConfig {
  const clamped = Math.max(0, Math.min(BREVITY_ADAPTIVE_STEPS.length - 1, Math.round(step)));
  return BREVITY_ADAPTIVE_STEPS[clamped];
}

/** 2-up / 1-down adaptive transition based on whether the sentence was cleared cleanly. */
export function stepBrevityAdaptiveStaircase(
  currentStep: number,
  currentCleanRun: number,
  clearedCleanly: boolean,
): { readonly nextStep: number; readonly nextCleanRun: number } {
  const clamped = Math.max(0, Math.min(BREVITY_ADAPTIVE_STEPS.length - 1, Math.round(currentStep)));
  if (clearedCleanly) {
    const nextRun = currentCleanRun + 1;
    if (nextRun >= 2) {
      return {
        nextStep: Math.min(BREVITY_ADAPTIVE_STEPS.length - 1, clamped + 1),
        nextCleanRun: 0,
      };
    }
    return { nextStep: clamped, nextCleanRun: nextRun };
  }
  return {
    nextStep: Math.max(0, clamped - 1),
    nextCleanRun: 0,
  };
}

export function computeBrevityAdaptiveChallengeRating(
  settledStep: number,
  stepHistory: readonly number[] = [],
): number {
  const settled = getBrevityAdaptiveStep(settledStep).challengeRating;
  if (stepHistory.length === 0) return clamp01(settled);
  const avg =
    stepHistory.reduce((sum, s) => sum + getBrevityAdaptiveStep(s).challengeRating, 0) /
    stepHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface AdaptiveSentencePools {
  readonly 1: readonly BrevitySentence[];
  readonly 2: readonly BrevitySentence[];
  readonly 3: readonly BrevitySentence[];
}

export interface AdaptiveSentenceCursors {
  1: number;
  2: number;
  3: number;
}

/**
 * Deterministically order per-tier pools for dynamic adaptive drawing,
 * prioritizing unseen sentences ahead of oldest-seen items.
 */
export function createAdaptiveSentencePools(
  seed: string,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): AdaptiveSentencePools {
  const rng = createRng(`${seed}::${GENERATOR_VERSION}::adaptive`);
  return {
    1: orderUnseenFirst(TIER_1_POOL, seenIds, rng.fork('tier-1')),
    2: orderUnseenFirst(TIER_2_POOL, seenIds, rng.fork('tier-2')),
    3: orderUnseenFirst(TIER_3_POOL, seenIds, rng.fork('tier-3')),
  };
}

/** Draw the next non-repeating sentence from the requested tier pool. */
export function drawNextAdaptiveSentence(
  pools: AdaptiveSentencePools,
  cursors: AdaptiveSentenceCursors,
  tier: BrevityTier,
): BrevitySentence {
  const pool = pools[tier];
  const idx = cursors[tier];
  cursors[tier] = idx + 1;
  return pool[idx % pool.length];
}

/**
 * Deterministically select a non-repeating deck of sentences for a session
 * using the SDK seeded RNG and seen-item LRU ordering (exhausting unseen
 * sentences before recycling oldest-seen ones).
 */
export function buildSessionDeck(
  difficulty: DifficultyLevel,
  seed: string,
  seenIds: readonly string[] = getSeenIds(GAME_ID),
): readonly BrevitySentence[] {
  const rng = createRng(`${seed}::${GENERATOR_VERSION}`);

  switch (difficulty) {
    case 'easy':
      return selectUnseenFirst(TIER_1_POOL, seenIds, 8, rng.fork('tier-1'));
    case 'normal':
      // Gentle editorial ramp: 4 Tier-1 warmups followed by 6 Tier-2 challenges.
      return [
        ...selectUnseenFirst(TIER_1_POOL, seenIds, 4, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_2_POOL, seenIds, 6, rng.fork('tier-2')),
      ];
    case 'hard':
      // 4 Tier-2 sentences followed by 6 Tier-3 multi-trim challenges.
      return [
        ...selectUnseenFirst(TIER_2_POOL, seenIds, 4, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_3_POOL, seenIds, 6, rng.fork('tier-3')),
      ];
    case 'expert':
      return selectUnseenFirst(TIER_3_POOL, seenIds, 12, rng.fork('tier-3'));
    case 'adaptive':
    default:
      // Progressive arc across all three tiers (3 -> 4 -> 3 = 10 rounds).
      return [
        ...selectUnseenFirst(TIER_1_POOL, seenIds, 3, rng.fork('tier-1')),
        ...selectUnseenFirst(TIER_2_POOL, seenIds, 4, rng.fork('tier-2')),
        ...selectUnseenFirst(TIER_3_POOL, seenIds, 3, rng.fork('tier-3')),
      ];
  }
}

export function createEmptyStats(): BrevitySessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    roundsCleared: 0,
    cleanRounds: 0,
    wordsTrimmed: 0,
    targetWordsTotal: 0,
    mistakes: 0,
    streak: 0,
    bestStreak: 0,
    totalAnswerMs: 0,
  };
}

/** Points awarded for trimming a single redundant word cleanly. */
export function computeTrimPoints(streak: number, roundMistakes: number): number {
  const base = 100;
  const streakBonus = Math.min(streak, 8) * 15;
  const accuracyScale = Math.max(0.5, 1 - roundMistakes * 0.25);
  return Math.round((base + streakBonus) * accuracyScale);
}

/** Bonus points awarded when all filler words in a sentence are trimmed. */
export function computeClearSpeedBonus(remainingFraction: number, roundMistakes: number): number {
  const clamped = clamp01(remainingFraction);
  const cleanBonus = roundMistakes === 0 ? 40 : 0;
  return Math.round(clamped * 60) + cleanBonus;
}

/**
 * Compute normalized 0..1 performance for rating & XP persistence:
 *  - 55% tap precision (correct trims vs total taps)
 *  - 30% sentence completion rate
 *  - 15% speed headroom across cleared rounds
 */
export function computeNormalizedScore(
  stats: BrevitySessionStats,
  rounds: readonly RoundResultSummary[],
  totalPlannedRounds: number,
): number {
  const totalTaps = stats.wordsTrimmed + stats.mistakes;
  const precision = totalTaps > 0 ? stats.wordsTrimmed / totalTaps : 0;
  const completion = totalPlannedRounds > 0 ? stats.roundsCleared / totalPlannedRounds : 0;
  const clearedRounds = rounds.filter((r) => r.cleared);
  const avgSpeed =
    clearedRounds.length > 0
      ? clearedRounds.reduce((sum, r) => sum + clamp01(r.remainingFraction), 0) /
        clearedRounds.length
      : 0;
  return clamp01(precision * 0.55 + completion * 0.3 + avgSpeed * 0.15);
}

export function computeAccuracyPercent(stats: BrevitySessionStats): number {
  const totalTaps = stats.wordsTrimmed + stats.mistakes;
  if (totalTaps === 0) return 0;
  return Math.round((stats.wordsTrimmed / totalTaps) * 100);
}
