import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  INGREDIENT_META,
  POTION_RATIO_ADAPTIVE_LEVELS,
  POTION_RATIO_ADAPTIVE_START_LEVEL,
  buildTutorialRound,
  computePointsForCorrectRound,
  computePotionRatioAdaptiveChallengeRating,
  computeSessionSummary,
  createEmptyStats,
  createInitialPotionRatioState,
  createPotionRatioStaircase,
  difficultyConfigFor,
  formatOptionDisplay,
  gcd,
  gcdAll,
  generateAdaptivePotionRatioRound,
  generatePotionRatioSession,
  getPotionRatioAdaptiveLevel,
  meanOf,
  modeBadgeFor,
  potionRatioReducer,
  stepPotionRatioAdaptiveStaircase,
  type PotionRatioRound,
  type PotionRatioState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongIndexFor(round: PotionRatioRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

function assertRoundInvariants(round: PotionRatioRound) {
  expect(Number.isInteger(round.scaleFactor) && round.scaleFactor >= 2).toBe(true);
  expect(Number.isInteger(round.totalParts) && round.totalParts >= 2).toBe(true);
  expect(Number.isInteger(round.totalDrops) && round.totalDrops > 0).toBe(true);
  expect(Number.isInteger(round.givenDrops) && round.givenDrops > 0).toBe(true);
  expect(Number.isInteger(round.answerDrops) && round.answerDrops > 0).toBe(true);

  // Simplified integer ratio parts (`gcdAll === 1`) and exact integer scaling.
  expect(gcdAll(round.parts.map((p) => p.parts))).toBe(1);
  const partsSum = round.parts.reduce((acc, p) => acc + p.parts, 0);
  expect(round.totalParts).toBe(partsSum);
  expect(round.totalDrops).toBe(partsSum * round.scaleFactor);

  for (const part of round.parts) {
    expect(Number.isInteger(part.parts) && part.parts >= 1).toBe(true);
    expect(part.exactDrops).toBe(part.parts * round.scaleFactor);
    expect(INGREDIENT_META[part.ingredient]).toBeDefined();
  }

  // Exact ground-truth verification by problem type.
  if (round.problemType === 'direct-scale') {
    expect(round.parts.length).toBe(2);
    expect(round.givenKind).toBe('part');
    expect(round.givenIngredient).not.toBeNull();
    const givenSpec = round.parts.find((p) => p.ingredient === round.givenIngredient);
    expect(givenSpec).toBeDefined();
    expect(round.givenDrops).toBe(givenSpec!.parts * round.scaleFactor);
    expect(round.targetIngredients.length).toBe(1);
    const targetSpec = round.parts.find((p) => p.ingredient === round.targetIngredients[0]);
    expect(targetSpec).toBeDefined();
    expect(round.answerDrops).toBe(targetSpec!.parts * round.scaleFactor);
  } else if (round.problemType === 'part-to-whole') {
    expect(round.parts.length).toBe(2);
    expect(round.givenKind).toBe('total');
    expect(round.givenIngredient).toBeNull();
    expect(round.givenDrops).toBe(round.totalParts * round.scaleFactor);
    expect(round.targetIngredients.length).toBe(1);
    const targetSpec = round.parts.find((p) => p.ingredient === round.targetIngredients[0]);
    expect(targetSpec).toBeDefined();
    expect(round.answerDrops).toBe(targetSpec!.parts * round.scaleFactor);
  } else if (round.problemType === 'three-part') {
    expect(round.parts.length).toBe(3);
    if (round.givenKind === 'total') {
      expect(round.givenIngredient).toBeNull();
      expect(round.givenDrops).toBe(round.totalParts * round.scaleFactor);
    } else {
      expect(round.givenIngredient).not.toBeNull();
      const givenSpec = round.parts.find((p) => p.ingredient === round.givenIngredient);
      expect(givenSpec).toBeDefined();
      expect(round.givenDrops).toBe(givenSpec!.parts * round.scaleFactor);
    }
    expect(round.targetIngredients.length).toBeGreaterThanOrEqual(1);
    expect(round.targetIngredients.length).toBeLessThanOrEqual(2);
    const expectedAnswer = round.targetIngredients.reduce((sum, id) => {
      const spec = round.parts.find((p) => p.ingredient === id);
      expect(spec).toBeDefined();
      return sum + spec!.parts * round.scaleFactor;
    }, 0);
    expect(round.answerDrops).toBe(expectedAnswer);
  }

  // Strictly 4 distinct positive integer options with exactly one matching answer.
  expect(round.options.length).toBe(4);
  expect(round.correctIndex).toBeGreaterThanOrEqual(0);
  expect(round.correctIndex).toBeLessThan(4);
  expect(round.options[round.correctIndex].value).toBe(round.answerDrops);

  const uniqueValues = new Set(round.options.map((o) => o.value));
  const uniqueDisplays = new Set(round.options.map((o) => o.display));
  expect(uniqueValues.size).toBe(4);
  expect(uniqueDisplays.size).toBe(4);
  for (const opt of round.options) {
    expect(Number.isInteger(opt.value) && opt.value >= 1).toBe(true);
    expect(opt.display).toBe(formatOptionDisplay(opt.value, round.targetIngredients));
  }

  expect(round.modeBadge).toBe(modeBadgeFor(round.problemType));
  expect(round.prompt.length).toBeGreaterThan(0);
  expect(round.ratioLabel.length).toBeGreaterThan(0);
  expect(round.shortcut.length).toBeGreaterThan(0);
  expect(round.roundLimitMs).toBeGreaterThanOrEqual(10000);
  expect(round.roundLimitMs).toBeLessThanOrEqual(16000);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): PotionRatioState {
  let state = createInitialPotionRatioState();
  state = potionRatioReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = potionRatioReducer(state, {
    type: 'start-session',
    sessionId: 'sim-potion-ratio',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 1_500;
    const optionIndex = answerCorrectly ? round.correctIndex : wrongIndexFor(round);
    state = potionRatioReducer(state, { type: 'answer', optionIndex, nowMs: now });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.shortcut.length).toBeGreaterThan(0);

    now += 900;
    state = potionRatioReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('integer ratio math helpers, tutorial rounds, and provenance', () => {
    it('computes exact GCDs, formats option labels cleanly, and packs version metadata', () => {
      expect(gcd(12, 18)).toBe(6);
      expect(gcd(2, 3)).toBe(1);
      expect(gcdAll([2, 3, 5])).toBe(1);
      expect(gcdAll([4, 6, 8])).toBe(2);
      expect(gcdAll([])).toBe(0);

      expect(formatOptionDisplay(6, ['gold'])).toBe('6 Gold');
      expect(formatOptionDisplay(15, ['azure', 'gold'])).toBe('15 drops');
      expect(modeBadgeFor('direct-scale')).toBe('DIRECT SCALE');
      expect(modeBadgeFor('part-to-whole')).toBe('TOTAL BATCH');
      expect(modeBadgeFor('three-part')).toBe('3-PART BREW');
      expect(meanOf([])).toBeNull();
      expect(meanOf([1200, 1801])).toBe(1501);
      expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
    });

    it('builds exact 2-step tutorial rounds matching specification', () => {
      const step0 = buildTutorialRound(0);
      assertRoundInvariants(step0);
      expect(step0.problemType).toBe('direct-scale');
      expect(step0.ratioLabel).toBe('1 Azure : 2 Gold');
      expect(step0.givenLabel).toBe('3 Azure');
      expect(step0.answerDrops).toBe(6);
      expect(step0.options[step0.correctIndex].display).toBe('6 Gold');

      const step1 = buildTutorialRound(1);
      assertRoundInvariants(step1);
      expect(step1.problemType).toBe('part-to-whole');
      expect(step1.ratioLabel).toBe('2 Azure : 3 Gold');
      expect(step1.totalDrops).toBe(15);
      expect(step1.answerDrops).toBe(9);
      expect(step1.options[step1.correctIndex].display).toBe('9 Gold');
    });
  });

  describe('difficulty profiles, adaptive tiers, and deterministic generation', () => {
    it('defines valid finite configs and exact round counts for all 5 difficulty levels', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('normal').rounds).toBe(10);
      expect(difficultyConfigFor('hard').rounds).toBe(12);
      expect(difficultyConfigFor('expert').rounds).toBe(12);
      expect(difficultyConfigFor('adaptive').rounds).toBe(10);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.roundLimitMs).toBeGreaterThanOrEqual(10000);
        expect(cfg.roundLimitMs).toBeLessThanOrEqual(16000);
        expect(cfg.types.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('scales adaptive tiers 0..6 monotonically from 16000ms -> 10000ms and 0.22 -> 0.94', () => {
      expect(POTION_RATIO_ADAPTIVE_LEVELS.length).toBe(7);
      expect(POTION_RATIO_ADAPTIVE_LEVELS[0].roundLimitMs).toBe(16000);
      expect(POTION_RATIO_ADAPTIVE_LEVELS[6].roundLimitMs).toBe(10000);
      expect(POTION_RATIO_ADAPTIVE_LEVELS[0].challengeRating).toBeCloseTo(0.22, 5);
      expect(POTION_RATIO_ADAPTIVE_LEVELS[6].challengeRating).toBeCloseTo(0.94, 5);

      for (let i = 1; i < POTION_RATIO_ADAPTIVE_LEVELS.length; i += 1) {
        expect(POTION_RATIO_ADAPTIVE_LEVELS[i].roundLimitMs).toBeLessThan(
          POTION_RATIO_ADAPTIVE_LEVELS[i - 1].roundLimitMs,
        );
        expect(POTION_RATIO_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
          POTION_RATIO_ADAPTIVE_LEVELS[i - 1].challengeRating,
        );
      }
    });

    it('generates deterministic sessions across all 5 difficulties covering all 3 problem types', () => {
      const seenTypes = new Set<string>();
      let seenPairSum = false;
      let seenThreePartFromPart = false;
      let seenThreePartFromTotal = false;

      for (const level of ALL_DIFFICULTIES) {
        const first = generatePotionRatioSession('alchemist-seed-1', level);
        const second = generatePotionRatioSession('alchemist-seed-1', level);
        const other = generatePotionRatioSession('alchemist-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.ratioLabel}|${r.prompt}=${r.answerDrops}`)).not.toEqual(
          other.rounds.map((r) => `${r.ratioLabel}|${r.prompt}=${r.answerDrops}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
          seenTypes.add(round.problemType);
          if (round.problemType === 'three-part') {
            if (round.isPairSum) seenPairSum = true;
            if (round.givenKind === 'part') seenThreePartFromPart = true;
            if (round.givenKind === 'total') seenThreePartFromTotal = true;
          }
        }
      }

      expect(seenTypes.has('direct-scale')).toBe(true);
      expect(seenTypes.has('part-to-whole')).toBe(true);
      expect(seenTypes.has('three-part')).toBe(true);

      // Verify tier 6 exercises both single-ingredient and pair-sum 3-part problems over multiple rounds.
      for (let r = 0; r < 24; r += 1) {
        const round = generateAdaptivePotionRatioRound('tier6-coverage', r, 6, []);
        assertRoundInvariants(round);
        if (round.isPairSum) seenPairSum = true;
        if (round.givenKind === 'part') seenThreePartFromPart = true;
        if (round.givenKind === 'total') seenThreePartFromTotal = true;
      }
      expect(seenPairSum).toBe(true);
      expect(seenThreePartFromPart).toBe(true);
      expect(seenThreePartFromTotal).toBe(true);
    });

    it('generates deterministic adaptive rounds across all 7 tiers matching tier rules', () => {
      for (const step of POTION_RATIO_ADAPTIVE_LEVELS) {
        const rA = generateAdaptivePotionRatioRound('adapt-potion', 0, step.level, []);
        const rB = generateAdaptivePotionRatioRound('adapt-potion', 0, step.level, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA);
        expect(rA.roundLimitMs).toBe(step.roundLimitMs);
        expect(rA.tightDistractors).toBe(step.tightDistractors);
        expect(step.types).toContain(rA.problemType);
      }
    });
  });

  describe('2-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 2 consecutive correct answers, steps down immediately on miss, and clamps at 0..6', () => {
      const s0 = createPotionRatioStaircase(POTION_RATIO_ADAPTIVE_START_LEVEL);
      expect(s0.level).toBe(2);

      const s1 = stepPotionRatioAdaptiveStaircase(s0, true);
      expect(s1.level).toBe(2);
      expect(s1.consecutivePasses).toBe(1);

      const s2 = stepPotionRatioAdaptiveStaircase(s1, true);
      expect(s2.level).toBe(3);
      expect(s2.consecutivePasses).toBe(0);

      const miss = stepPotionRatioAdaptiveStaircase(s2, false);
      expect(miss.level).toBe(2);
      expect(miss.consecutivePasses).toBe(0);

      let top = createPotionRatioStaircase(6);
      top = stepPotionRatioAdaptiveStaircase(stepPotionRatioAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      const bottom = stepPotionRatioAdaptiveStaircase(createPotionRatioStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('climbs to tier 6 on high-accuracy adaptive play and descends to tier 0 on misses', () => {
      const high = runAdaptiveReducerSession('adaptive-potion-7', true);
      const low = runAdaptiveReducerSession('adaptive-potion-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.stats.accuracy).toBe(1);
      expect(high.stats.maxStreak).toBe(10);
      expect(high.stats.meanCorrectRtMs).toBe(1500);

      expect(low.stats.accuracy).toBe(0);
      expect(low.stats.maxStreak).toBe(0);
      expect(low.stats.meanCorrectRtMs).toBeNull();

      expect(high.config.roundLimitMs).toBeLessThan(low.config.roundLimitMs);
      expect(high.config.tightDistractors).toBe(true);
      expect(low.config.tightDistractors).toBe(false);
      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(0.94);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getPotionRatioAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computePotionRatioAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.8);
      expect(computePotionRatioAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('reducer lifecycle, meanCorrectRtMs, maxStreak, pause safety, and normalized bounds', () => {
    it('tracks meanCorrectRtMs only for correct rounds, tracks maxStreak, and excludes paused time', () => {
      let state = createInitialPotionRatioState();
      state = potionRatioReducer(state, { type: 'tutorial-open' });
      expect(state.tutorialOpen).toBe(true);
      state = potionRatioReducer(state, { type: 'tutorial-close' });
      expect(state.tutorialOpen).toBe(false);

      state = potionRatioReducer(state, {
        type: 'start-session',
        sessionId: 'lifecycle-s',
        startedAtMs: 2_000,
        nowMs: 2_000,
        seed: 'lifecycle-seed',
      });
      const r0 = state.rounds[0];
      const initialLimit = r0.roundLimitMs;

      // Tick updates remaining time.
      state = potionRatioReducer(state, { type: 'tick', nowMs: 2_500 });
      expect(state.roundRemainingMs).toBe(initialLimit - 500);

      // Pause freezes remaining time; resume excludes paused duration from reactionMs.
      state = potionRatioReducer(state, { type: 'pause', nowMs: 3_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 1000);

      state = potionRatioReducer(state, { type: 'resume', nowMs: 13_000 });
      expect(state.paused).toBe(false);

      // Correct answer after 500ms more active time -> 1500ms total active RT.
      state = potionRatioReducer(state, {
        type: 'answer',
        optionIndex: r0.correctIndex,
        nowMs: 13_500,
      });
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.reactionMs).toBe(1500);
      expect(state.stats.meanCorrectRtMs).toBe(1500);
      expect(state.stats.maxStreak).toBe(1);
      expect(state.stats.accuracy).toBe(1);

      // Advance to round 1 and answer WRONG -> should NOT pollute meanCorrectRtMs.
      state = potionRatioReducer(state, { type: 'advance-round', nowMs: 14_500 });
      const r1 = state.rounds[1];
      state = potionRatioReducer(state, {
        type: 'answer',
        optionIndex: wrongIndexFor(r1),
        nowMs: 19_500,
      });
      expect(state.lastFeedback?.kind).toBe('wrong');
      expect(state.stats.meanCorrectRtMs).toBe(1500);
      expect(state.stats.streak).toBe(0);
      expect(state.stats.maxStreak).toBe(1);
      expect(state.stats.accuracy).toBe(0.5);

      // Advance to round 2 and timeout.
      state = potionRatioReducer(state, { type: 'advance-round', nowMs: 20_500 });
      state = potionRatioReducer(state, { type: 'round-timeout', nowMs: 40_000 });
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.stats.meanCorrectRtMs).toBe(1500);
    });

    it('awards problem-type and tight bonuses and handles persist lifecycle transitions', () => {
      const simpleRound = generateAdaptivePotionRatioRound('bonus-seed', 0, 0, []);
      const expertPairRound: PotionRatioRound = {
        ...simpleRound,
        problemType: 'three-part',
        isPairSum: true,
        tightDistractors: true,
      };
      const pSimple = computePointsForCorrectRound(simpleRound, 2000, 1);
      const pExpertPair = computePointsForCorrectRound(expertPairRound, 2000, 1);
      expect(pExpertPair - pSimple).toBe(65);

      let state = createInitialPotionRatioState();
      state = potionRatioReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(state.phase).toBe('results');
      expect(state.forced).toBe(true);
      expect(state.stats.accuracy).toBe(1);

      state = potionRatioReducer(state, { type: 'persist-started' });
      expect(state.persistState).toBe('started');
      state = potionRatioReducer(state, { type: 'persist-failed', xp: 45, error: 'DB busy' });
      expect(state.persistState).toBe('failed');
      expect(state.lastError).toBe('DB busy');
      state = potionRatioReducer(state, { type: 'persist-succeeded', xp: 45, coins: 12 });
      expect(state.persistState).toBe('succeeded');
      expect(state.persistedXp).toBe(45);
      expect(state.persistedCoins).toBe(12);
      expect(state.lastError).toBeNull();
    });

    it('clamps normalizedResult and accuracy strictly within [0, 1]', () => {
      const cfg = difficultyConfigFor('hard');
      const summaries = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            maxStreak: cfg.rounds,
            correctReactionTimesMs: [1000, 1200, 1300],
            meanCorrectRtMs: 1167,
            accuracy: 1,
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            timeoutCount: cfg.rounds,
            accuracy: 0,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.5),
        computeSessionSummary(createEmptyStats(), cfg, -0.5),
      ];

      for (const s of summaries) {
        expect(Number.isFinite(s.normalizedResult)).toBe(true);
        expect(s.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(s.normalizedResult).toBeLessThanOrEqual(1);
        expect(s.accuracy).toBeGreaterThanOrEqual(0);
        expect(s.accuracy).toBeLessThanOrEqual(1);
      }
      expect(summaries[1].normalizedResult).toBeCloseTo(1, 10);
      expect(summaries[2].normalizedResult).toBe(0);
      expect(summaries[3].normalizedResult).toBe(1);
      expect(summaries[4].normalizedResult).toBe(0);
    });
  });
});
