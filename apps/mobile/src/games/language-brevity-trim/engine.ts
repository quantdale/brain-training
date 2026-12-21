/**
 * Brevity Trim — core editorial sentence bank, seeded session generator,
 * and deterministic scoring engine.
 *
 * Every sentence is authored as a template with `[redundant]` word markers
 * parsed at load time so token indices and clean prose can never drift apart.
 */
import { createRng, type DifficultyLevel } from '@/sdk';
import { clamp01 } from '@/components/game-host/studio-persist';

export const GAME_ID = 'language-brevity-trim' as const;
export const GAME_VERSION = '1.1.0' as const;
export const GENERATOR_VERSION = '1.1.0' as const;
export const CONTENT_VERSION = '1.0.0' as const;
export { SCORING_VERSION } from './versions';

export type BrevityTier = 1 | 2 | 3;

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

interface RawSentenceSeed {
  readonly id: string;
  readonly tier: BrevityTier;
  readonly template: string;
  readonly note: string;
}

const REDUNDANT_TOKEN_RE = /^\[(.+)\]$/;

/**
 * Parse a bracket-marked sentence template into immutable word tokens.
 * Tokens wrapped in `[...]` are redundant filler words to trim.
 */
export function parseSentenceTemplate(seed: RawSentenceSeed): BrevitySentence {
  const parts = seed.template.trim().split(/\s+/);
  const tokens: SentenceToken[] = [];
  const redundantIndices: number[] = [];
  const keptWords: string[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i];
    const match = REDUNDANT_TOKEN_RE.exec(raw);
    if (match) {
      tokens.push({ index: i, text: match[1], isRedundant: true });
      redundantIndices.push(i);
    } else {
      tokens.push({ index: i, text: raw, isRedundant: false });
      keptWords.push(raw);
    }
  }

  return Object.freeze({
    id: seed.id,
    tier: seed.tier,
    tokens: Object.freeze(tokens),
    redundantIndices: Object.freeze(redundantIndices),
    editorialNote: seed.note,
    cleanSentence: keptWords.join(' '),
  });
}

/** Deterministic interactive demo sentence used in the guided tutorial. */
export const TUTORIAL_SENTENCE: BrevitySentence = parseSentenceTemplate({
  id: 'bt-tutorial-01',
  tier: 1,
  template: 'Please return [back] the borrowed compass before sunset.',
  note: '‘Return’ already means to go back.',
});

/**
 * 48 curated, natural English sentences tiered across three editorial levels:
 *  - Tier 1 (16): 1 unmistakable pleonasm (Easy / early Normal)
 *  - Tier 2 (16): 1 subtle redundancy or 2 natural trims (Normal / early Hard)
 *  - Tier 3 (16): 2 crisp editorial trims (Hard / Expert)
 *
 * Every sentence remains 100% grammatical, capitalized, and cleanly punctuated
 * after its bracketed filler words are removed.
 */
const RAW_SENTENCE_SEEDS: readonly RawSentenceSeed[] = [
  // ---- Tier 1: Easy (16 sentences, 1 clear pleonasm each) ----
  {
    id: 'bt-t1-01',
    tier: 1,
    template: 'Please return [back] to the reading room before dusk.',
    note: '‘Return’ already means to go back.',
  },
  {
    id: 'bt-t1-02',
    tier: 1,
    template: 'The baker handed each traveler a [free] gift wrapped in twine.',
    note: 'A ‘gift’ is free by definition.',
  },
  {
    id: 'bt-t1-03',
    tier: 1,
    template: 'Their secret letter brought [unexpected] surprises to the whole village.',
    note: '‘Surprises’ are already unexpected.',
  },
  {
    id: 'bt-t1-04',
    tier: 1,
    template: 'We will repeat the melody [again] once the flutes are tuned.',
    note: '‘Repeat’ already means to do again.',
  },
  {
    id: 'bt-t1-05',
    tier: 1,
    template: 'Our studio meets at [12] noon in the sunlit courtyard.',
    note: '‘Noon’ is already twelve o’clock.',
  },
  {
    id: 'bt-t1-06',
    tier: 1,
    template: 'Her [past] history with alpine trails made her a calm guide.',
    note: '‘History’ always refers to the past.',
  },
  {
    id: 'bt-t1-07',
    tier: 1,
    template: 'The hikers made [advance] reservations for the hilltop cabin.',
    note: '‘Reservations’ are always booked in advance.',
  },
  {
    id: 'bt-t1-08',
    tier: 1,
    template: 'The [end] result surprised even the veteran clockmakers.',
    note: 'A ‘result’ is already the final outcome.',
  },
  {
    id: 'bt-t1-09',
    tier: 1,
    template: 'The captain ordered the sails to descend [down] before the squall.',
    note: '‘Descend’ already means to move down.',
  },
  {
    id: 'bt-t1-10',
    tier: 1,
    template: 'We gathered [together] around the warm stove to sketch maps.',
    note: '‘Gather’ already means to come together.',
  },
  {
    id: 'bt-t1-11',
    tier: 1,
    template: 'The museum displayed [true] facts about ancient star charts.',
    note: '‘Facts’ are true by definition.',
  },
  {
    id: 'bt-t1-12',
    tier: 1,
    template: 'Maya sketched her [future] plans inside a linen notebook.',
    note: '‘Plans’ always belong to the future.',
  },
  {
    id: 'bt-t1-13',
    tier: 1,
    template: 'The paper lantern began to rise [up] above the misty harbor.',
    note: '‘Rise’ already means to move upward.',
  },
  {
    id: 'bt-t1-14',
    tier: 1,
    template: 'The council will merge [together] both coastal ferry routes.',
    note: '‘Merge’ already means to join together.',
  },
  {
    id: 'bt-t1-15',
    tier: 1,
    template: 'We reached a [mutual] compromise that pleased every guild.',
    note: 'A ‘compromise’ is already mutual.',
  },
  {
    id: 'bt-t1-16',
    tier: 1,
    template: 'His pocket watch had a [round] circle engraved on the lid.',
    note: 'Every ‘circle’ is already round.',
  },

  // ---- Tier 2: Normal (16 sentences: 8 subtle 1-word trims + 8 crisp 2-word trims) ----
  {
    id: 'bt-t2-01',
    tier: 2,
    template: 'The two ateliers will collaborate [together] on the autumn print.',
    note: '‘Collaborate’ already means to work together.',
  },
  {
    id: 'bt-t2-02',
    tier: 2,
    template: 'She gave a [brief] summary of the expedition before dinner.',
    note: 'A ‘summary’ is brief by nature.',
  },
  {
    id: 'bt-t2-03',
    tier: 2,
    template: 'The observatory unveiled [new] innovations in brass lens crafting.',
    note: '‘Innovations’ are already new.',
  },
  {
    id: 'bt-t2-04',
    tier: 2,
    template: 'His [personal] opinion shifted after reading the ship’s log.',
    note: 'An ‘opinion’ is already personal.',
  },
  {
    id: 'bt-t2-05',
    tier: 2,
    template: 'The archive holds the [original] prototype from nineteen twelve.',
    note: 'A ‘prototype’ is always the original model.',
  },
  {
    id: 'bt-t2-06',
    tier: 2,
    template: 'The harbor stayed [completely] empty after the evening ferry departed.',
    note: '‘Empty’ is absolute and needs no qualifier.',
  },
  {
    id: 'bt-t2-07',
    tier: 2,
    template: 'Please reply [back] to the courier before the gates close.',
    note: '‘Reply’ already means to answer back.',
  },
  {
    id: 'bt-t2-08',
    tier: 2,
    template: 'The sculptor carved a [tiny] miniature out of pale cedar.',
    note: 'A ‘miniature’ is already tiny.',
  },
  {
    id: 'bt-t2-09',
    tier: 2,
    template: 'They returned [back] home to share their [future] plans.',
    note: '‘Return’ implies back, and ‘plans’ are always future.',
  },
  {
    id: 'bt-t2-10',
    tier: 2,
    template: 'She wrote a [brief] summary and repeated the findings [again] aloud.',
    note: '‘Summary’ implies brief, and ‘repeat’ implies again.',
  },
  {
    id: 'bt-t2-11',
    tier: 2,
    template: 'The rivals reached a [mutual] consensus and collaborated [together] afterward.',
    note: '‘Consensus’ is mutual, and ‘collaborate’ implies together.',
  },
  {
    id: 'bt-t2-12',
    tier: 2,
    template: 'He reverted [back] to his [previous] habits after the voyage.',
    note: '‘Revert’ already means go back to what was previous.',
  },
  {
    id: 'bt-t2-13',
    tier: 2,
    template: 'The guide offered [advance] warnings before we descended [down] the ridge.',
    note: '‘Warnings’ come in advance, and ‘descend’ means go down.',
  },
  {
    id: 'bt-t2-14',
    tier: 2,
    template: 'Our studio combined [together] two drafts into one [final] conclusion.',
    note: '‘Combine’ implies together, and a ‘conclusion’ is final.',
  },
  {
    id: 'bt-t2-15',
    tier: 2,
    template: 'She paused to reflect [back] on her [past] memories.',
    note: '‘Reflect’ already looks back, and ‘memories’ are always past.',
  },
  {
    id: 'bt-t2-16',
    tier: 2,
    template: 'The printer corrected the [false] myths in his [own] autobiography.',
    note: '‘Myths’ are false, and an ‘autobiography’ is one’s own.',
  },

  // ---- Tier 3: Hard & Expert (16 sentences, 2 crisp editorial trims each) ----
  {
    id: 'bt-t3-01',
    tier: 3,
    template: 'She [personally] drafted her [own] autobiography by candlelight.',
    note: 'An ‘autobiography’ is already written personally by oneself.',
  },
  {
    id: 'bt-t3-02',
    tier: 3,
    template: 'He spoke softly [in] [order] to calm the startled flock.',
    note: '‘In order to’ trims cleanly to ‘to’.',
  },
  {
    id: 'bt-t3-03',
    tier: 3,
    template: 'The council debated whether [or] [not] to restore the pier.',
    note: '‘Whether’ already implies ‘or not’.',
  },
  {
    id: 'bt-t3-04',
    tier: 3,
    template: 'The harbor watch spotted [each] [and] every vessel at dawn.',
    note: '‘Each and every’ is redundant — ‘every’ says it all.',
  },
  {
    id: 'bt-t3-05',
    tier: 3,
    template: 'Her sketches proved [completely] unique and [totally] unprecedented.',
    note: '‘Unique’ and ‘unprecedented’ are absolutes needing no intensifiers.',
  },
  {
    id: 'bt-t3-06',
    tier: 3,
    template: 'The envoy will return [back] with [added] bonuses for everyone.',
    note: '‘Return’ means back, and ‘bonuses’ are already added.',
  },
  {
    id: 'bt-t3-07',
    tier: 3,
    template: 'We [first] began the restoration [initially] in early spring.',
    note: '‘Began’ already means started first or initially.',
  },
  {
    id: 'bt-t3-08',
    tier: 3,
    template: 'The treaty remained [still] valid until the [final] ultimatum.',
    note: '‘Remained’ implies still, and an ‘ultimatum’ is always final.',
  },
  {
    id: 'bt-t3-09',
    tier: 3,
    template: 'Her ledger listed [basic] fundamentals for [future] forecasts.',
    note: '‘Fundamentals’ are basic, and ‘forecasts’ always predict the future.',
  },
  {
    id: 'bt-t3-10',
    tier: 3,
    template: 'The witness recounted [past] memories of the [unforeseen] ambush.',
    note: '‘Memories’ are past, and an ‘ambush’ is already unforeseen.',
  },
  {
    id: 'bt-t3-11',
    tier: 3,
    template: 'The harvest yielded [extra] surpluses and [new] records.',
    note: 'A ‘surplus’ is already extra, and a ‘record’ is already new.',
  },
  {
    id: 'bt-t3-12',
    tier: 3,
    template: 'The harbor offered a [safe] haven from [frozen] icebergs.',
    note: 'A ‘haven’ is always safe, and ‘icebergs’ are always frozen.',
  },
  {
    id: 'bt-t3-13',
    tier: 3,
    template: 'The port taxed [foreign] imports and [local] natives alike.',
    note: '‘Imports’ are always foreign, and ‘natives’ are always local.',
  },
  {
    id: 'bt-t3-14',
    tier: 3,
    template: 'The monks whispered [quietly] while the bells echoed [back] across the valley.',
    note: '‘Whisper’ means quietly, and ‘echo’ means back.',
  },
  {
    id: 'bt-t3-15',
    tier: 3,
    template: 'The lantern cast a [tiny] speck of light through the [hollow] tunnel.',
    note: 'A ‘speck’ is already tiny, and every ‘tunnel’ is hollow.',
  },
  {
    id: 'bt-t3-16',
    tier: 3,
    template: 'The physicist sealed the [empty] vacuum inside a [round] sphere.',
    note: 'A ‘vacuum’ is empty by definition, and every ‘sphere’ is round.',
  },
];

export const SENTENCE_BANK: readonly BrevitySentence[] = Object.freeze(
  RAW_SENTENCE_SEEDS.map(parseSentenceTemplate),
);

const TIER_1_POOL = SENTENCE_BANK.filter((s) => s.tier === 1);
const TIER_2_POOL = SENTENCE_BANK.filter((s) => s.tier === 2);
const TIER_3_POOL = SENTENCE_BANK.filter((s) => s.tier === 3);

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

/** Deterministically shuffle per-tier pools for dynamic adaptive drawing. */
export function createAdaptiveSentencePools(seed: string): AdaptiveSentencePools {
  const rng = createRng(`${seed}::${GENERATOR_VERSION}::adaptive`);
  return {
    1: rng.fork('tier-1').shuffle(TIER_1_POOL),
    2: rng.fork('tier-2').shuffle(TIER_2_POOL),
    3: rng.fork('tier-3').shuffle(TIER_3_POOL),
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
 * using the SDK seeded RNG.
 */
export function buildSessionDeck(
  difficulty: DifficultyLevel,
  seed: string,
): readonly BrevitySentence[] {
  const rng = createRng(seed);
  const t1 = rng.fork('tier-1').shuffle(TIER_1_POOL);
  const t2 = rng.fork('tier-2').shuffle(TIER_2_POOL);
  const t3 = rng.fork('tier-3').shuffle(TIER_3_POOL);

  switch (difficulty) {
    case 'easy':
      return t1.slice(0, 8);
    case 'normal':
      // Gentle editorial ramp: 4 Tier-1 warmups followed by 6 Tier-2 challenges.
      return [...t1.slice(0, 4), ...t2.slice(0, 6)];
    case 'hard':
      // 4 Tier-2 sentences followed by 6 Tier-3 multi-trim challenges.
      return [...t2.slice(0, 4), ...t3.slice(0, 6)];
    case 'expert':
      return t3.slice(0, 12);
    case 'adaptive':
    default:
      // Progressive arc across all three tiers (3 -> 4 -> 3 = 10 rounds).
      return [...t1.slice(0, 3), ...t2.slice(0, 4), ...t3.slice(0, 3)];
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
