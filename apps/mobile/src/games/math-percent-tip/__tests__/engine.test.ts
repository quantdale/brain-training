import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  SPLIT_TIP_ADAPTIVE_LEVELS,
  SPLIT_TIP_ADAPTIVE_START_LEVEL,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeSplitTipAdaptiveChallengeRating,
  createEmptyStats,
  createInitialSplitTipState,
  createSplitTipStaircase,
  difficultyConfigFor,
  exactPercentCents,
  exactSplitCents,
  formatCents,
  generateAdaptiveSplitTipRound,
  generateSplitTipSession,
  getSplitTipAdaptiveLevel,
  meanOf,
  modeBadgeFor,
  splitTipReducer,
  stepSplitTipAdaptiveStaircase,
  type SplitTipRound,
  type SplitTipState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongIndexFor(round: SplitTipRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

function assertRoundInvariants(round: SplitTipRound) {
  expect(Number.isInteger(round.billCents) && round.billCents > 0).toBe(true);
  expect(Number.isInteger(round.answerCents) && round.answerCents > 0).toBe(true);
  // All answers are exact whole dollars or .50 increments.
  expect(round.answerCents % 50).toBe(0);

  // Verify exact ground-truth math by mode using integer cents.
  if (round.mode === 'tip') {
    expect(round.percent).not.toBeNull();
    expect(round.answerCents).toBe(exactPercentCents(round.billCents, round.percent!));
  } else if (round.mode === 'sale') {
    expect(round.percent).not.toBeNull();
    const disc = exactPercentCents(round.billCents, round.percent!);
    expect(disc).not.toBeNull();
    expect(round.answerCents).toBe(round.billCents - disc!);
  } else if (round.mode === 'split') {
    expect(round.splitWays).not.toBeNull();
    expect(round.answerCents).toBe(exactSplitCents(round.billCents, round.splitWays!));
  } else if (round.mode === 'total') {
    expect(round.percent).not.toBeNull();
    const tip = exactPercentCents(round.billCents, round.percent!);
    expect(tip).not.toBeNull();
    const total = round.billCents + tip!;
    if (round.splitWays !== null) {
      expect(round.isCompound).toBe(true);
      expect(round.answerCents).toBe(exactSplitCents(total, round.splitWays));
    } else {
      expect(round.isCompound).toBe(false);
      expect(round.answerCents).toBe(total);
    }
  }

  // Four distinct positive monetary options with exactly one matching answer.
  expect(round.options.length).toBe(4);
  expect(round.correctIndex).toBeGreaterThanOrEqual(0);
  expect(round.correctIndex).toBeLessThan(4);
  expect(round.options[round.correctIndex].amountCents).toBe(round.answerCents);

  const uniqueCents = new Set(round.options.map((o) => o.amountCents));
  const uniqueDisplays = new Set(round.options.map((o) => o.display));
  expect(uniqueCents.size).toBe(4);
  expect(uniqueDisplays.size).toBe(4);
  for (const opt of round.options) {
    expect(Number.isInteger(opt.amountCents) && opt.amountCents >= 50).toBe(true);
    expect(opt.amountCents % 50).toBe(0);
    expect(opt.display).toBe(formatCents(opt.amountCents));
  }

  expect(round.modeBadge).toBe(modeBadgeFor(round.mode));
  expect(round.prompt.length).toBeGreaterThan(0);
  expect(round.shortcut.length).toBeGreaterThan(0);
  expect(round.lines.length).toBeGreaterThanOrEqual(2);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(8000);
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): SplitTipState {
  let state = createInitialSplitTipState();
  state = splitTipReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = splitTipReducer(state, {
    type: 'start-session',
    sessionId: 'sim-split-tip',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 1_250;
    const optionIndex = answerCorrectly ? round.correctIndex : wrongIndexFor(round);
    state = splitTipReducer(state, { type: 'answer', optionIndex, nowMs: now });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.shortcut.length).toBeGreaterThan(0);

    now += 900;
    state = splitTipReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('exact integer-cent currency arithmetic and formatting', () => {
    it('formats whole dollars and exact cents with zero floating-point drift', () => {
      expect(formatCents(600)).toBe('$6');
      expect(formatCents(750)).toBe('$7.50');
      expect(formatCents(1050)).toBe('$10.50');
      expect(formatCents(2400)).toBe('$24');
      expect(formatCents(6900)).toBe('$69');
      expect(formatCents(0)).toBe('$0');
      expect(formatCents(-350)).toBe('-$3.50');
    });

    it('computes exact percentage and split cents and rejects non-exact divisions', () => {
      expect(exactPercentCents(4000, 15)).toBe(600);
      expect(exactPercentCents(5000, 15)).toBe(750);
      expect(exactPercentCents(8500, 20)).toBe(1700);
      expect(exactPercentCents(3300, 15)).toBe(495);
      expect(exactPercentCents(333, 15)).toBeNull();

      expect(exactSplitCents(9600, 4)).toBe(2400);
      expect(exactSplitCents(4200, 4)).toBe(1050);
      expect(exactSplitCents(1000, 3)).toBeNull();
      expect(exactSplitCents(1000, 0)).toBeNull();

      expect(modeBadgeFor('tip')).toBe('TIP AMOUNT');
      expect(modeBadgeFor('sale')).toBe('SALE PRICE');
      expect(modeBadgeFor('split')).toBe('EVEN SPLIT');
      expect(modeBadgeFor('total')).toBe('TOTAL WITH TIP');
      expect(meanOf([])).toBeNull();
      expect(meanOf([900, 1101])).toBe(1001);
      expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
    });
  });

  describe('difficulty profiles and deterministic generation', () => {
    it('defines valid finite configs and exact round counts for all 5 difficulty levels', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(10);
      expect(difficultyConfigFor('normal').rounds).toBe(12);
      expect(difficultyConfigFor('hard').rounds).toBe(14);
      expect(difficultyConfigFor('expert').rounds).toBe(16);
      expect(difficultyConfigFor('adaptive').rounds).toBe(12);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(8000);
        expect(cfg.modes.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('generates deterministic sessions across all 5 difficulties with valid exact-cent invariants', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateSplitTipSession('cafe-seed-1', level);
        const second = generateSplitTipSession('cafe-seed-1', level);
        const other = generateSplitTipSession('cafe-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.prompt}=${r.answerCents}`)).not.toEqual(
          other.rounds.map((r) => `${r.prompt}=${r.answerCents}`),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('generates deterministic adaptive rounds across all 7 tiers including tight tier 6 distractors', () => {
      for (const step of SPLIT_TIP_ADAPTIVE_LEVELS) {
        const rA = generateAdaptiveSplitTipRound('adapt-cafe', 0, step.level, []);
        const rB = generateAdaptiveSplitTipRound('adapt-cafe', 0, step.level, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA);
        expect(rA.timeLimitMs).toBe(step.roundTimeMs);
        expect(rA.tightDistractors).toBe(step.tightDistractors);

        if (step.level === 5) {
          expect(rA.isCompound).toBe(true);
          expect(rA.splitWays).not.toBeNull();
        }
        if (step.level === 6) {
          // Every distractor at tier 6 should stay tight (within $2.50 of the answer).
          for (const opt of rA.options) {
            expect(Math.abs(opt.amountCents - rA.answerCents)).toBeLessThanOrEqual(250);
          }
        }
      }
    });
  });

  describe('real 2-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 2 consecutive correct answers and down immediately on a miss', () => {
      const s0 = createSplitTipStaircase(SPLIT_TIP_ADAPTIVE_START_LEVEL);
      expect(s0.level).toBe(2);

      const s1 = stepSplitTipAdaptiveStaircase(s0, true);
      expect(s1.level).toBe(2);
      expect(s1.consecutivePasses).toBe(1);

      const s2 = stepSplitTipAdaptiveStaircase(s1, true);
      expect(s2.level).toBe(3);
      expect(s2.consecutivePasses).toBe(0);

      const miss = stepSplitTipAdaptiveStaircase(s2, false);
      expect(miss.level).toBe(2);
      expect(miss.consecutivePasses).toBe(0);

      // Clamping at bounds 0 and 6.
      let top = createSplitTipStaircase(6);
      top = stepSplitTipAdaptiveStaircase(stepSplitTipAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      const bottom = stepSplitTipAdaptiveStaircase(createSplitTipStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('climbs to tier 6 on high-accuracy adaptive play and descends to tier 0 on misses', () => {
      const high = runAdaptiveReducerSession('adaptive-cafe-7', true);
      const low = runAdaptiveReducerSession('adaptive-cafe-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.tightDistractors).toBe(true);
      expect(low.config.tightDistractors).toBe(false);
      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getSplitTipAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeSplitTipAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeSplitTipAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('scoring, pause safety, timeouts, and normalizedResult bounds', () => {
    it('awards compound/tight bonuses and excludes paused duration from reactionMs', () => {
      const simpleRound = generateAdaptiveSplitTipRound('score-seed', 0, 0, []);
      const compoundTightRound: SplitTipRound = {
        ...simpleRound,
        mode: 'total',
        isCompound: true,
        tightDistractors: true,
      };
      const pSimple = computePointsForCorrectRound(simpleRound, 2000, 1);
      const pCompoundTight = computePointsForCorrectRound(compoundTightRound, 2000, 1);
      expect(pCompoundTight - pSimple).toBe(60);

      let state = createInitialSplitTipState();
      state = splitTipReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 2_000,
        nowMs: 2_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = splitTipReducer(state, { type: 'pause', nowMs: 2_900 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 900);

      state = splitTipReducer(state, { type: 'resume', nowMs: 12_900 });
      expect(state.paused).toBe(false);
      state = splitTipReducer(state, {
        type: 'answer',
        optionIndex: state.rounds[0].correctIndex,
        nowMs: 13_400,
      });
      expect(state.lastFeedback?.reactionMs).toBe(1400);
    });

    it('records round-timeout and clamps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialSplitTipState();
      state = splitTipReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'timeout-seed',
      });
      state = splitTipReducer(state, { type: 'round-timeout', nowMs: 15_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);

      const cfg = difficultyConfigFor('hard');
      const summaries = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            bestStreak: cfg.rounds,
            reactionTimesMs: [900, 1000, 1100],
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: 0,
            timeoutCount: cfg.rounds,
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
      }
      expect(summaries[1].normalizedResult).toBeCloseTo(1, 10);
      expect(summaries[2].normalizedResult).toBe(0);
      expect(summaries[3].normalizedResult).toBe(1);
      expect(summaries[4].normalizedResult).toBe(0);
    });
  });
});
