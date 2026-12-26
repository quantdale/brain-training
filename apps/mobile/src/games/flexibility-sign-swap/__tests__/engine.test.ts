import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  RULE_DESCRIPTORS,
  SIGN_SWAP_ADAPTIVE_LEVELS,
  SIGN_SWAP_ADAPTIVE_START_LEVEL,
  applyOperator,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeSignSwapAdaptiveChallengeRating,
  createEmptyStats,
  createInitialSignSwapState,
  createSignSwapStaircase,
  difficultyConfigFor,
  effectiveOperatorFor,
  generateAdaptiveSignSwapRound,
  generateSignSwapSession,
  getSignSwapAdaptiveLevel,
  meanOf,
  operatorGlyph,
  signSwapReducer,
  stepSignSwapStaircase,
  type SignSwapRound,
  type SignSwapState,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: SignSwapRound, prev: SignSwapRound | null) {
  expect(RULE_DESCRIPTORS[round.ruleId]).toBeDefined();
  expect(round.effectiveOperator).toBe(
    effectiveOperatorFor(round.displayedOperator, round.ruleId),
  );
  expect(round.trueAnswer).toBe(
    applyOperator(round.left, round.right, round.effectiveOperator),
  );
  expect(round.literalAnswer).toBe(
    applyOperator(round.left, round.right, round.displayedOperator),
  );
  expect(round.expressionLabel).toBe(
    `${round.left} ${operatorGlyph(round.displayedOperator)} ${round.right}`,
  );

  // Subtraction safety: left >= right and all answers are clean positive integers (>= 1).
  if (round.displayedOperator === '-' || round.effectiveOperator === '-') {
    expect(round.left).toBeGreaterThan(round.right);
  }
  expect(round.trueAnswer).toBeGreaterThanOrEqual(1);
  expect(round.literalAnswer).toBeGreaterThanOrEqual(1);

  // 4 strictly distinct positive integers, always containing trueAnswer.
  expect(round.choices).toHaveLength(4);
  expect(new Set(round.choices).size).toBe(4);
  for (const choice of round.choices) {
    expect(Number.isInteger(choice)).toBe(true);
    expect(choice).toBeGreaterThanOrEqual(1);
  }
  expect(round.choices).toContain(round.trueAnswer);

  // Interference Integrity: literal (un-swapped) answer MUST be present whenever different.
  expect(round.hasLiteralTrap).toBe(round.literalAnswer !== round.trueAnswer);
  if (round.literalAnswer !== round.trueAnswer) {
    expect(round.choices).toContain(round.literalAnswer);
  }

  expect(round.isSwapTrial).toBe(round.effectiveOperator !== round.displayedOperator);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(3200);

  if (prev === null) {
    expect(round.trialKind).toBe('opening');
    expect(round.isRuleSwitch).toBe(false);
    expect(round.isRuleStay).toBe(false);
  } else {
    const switched = prev.ruleId !== round.ruleId;
    expect(round.trialKind).toBe(switched ? 'switch' : 'stay');
    expect(round.isRuleSwitch).toBe(switched);
    expect(round.isRuleStay).toBe(!switched);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'all-correct' | 'literal-trap-all-wrong',
): SignSwapState {
  let state = createInitialSignSwapState();
  state = signSwapReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = signSwapReducer(state, {
    type: 'start-session',
    sessionId: 'sim-sign-swap-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round, i > 0 ? state.rounds[i - 1] : null);

    // Deterministic 240ms switch cost (920ms stay, 1160ms switch).
    const rtMs = round.isRuleSwitch ? 1160 : 920;
    now += rtMs;

    let choice: number;
    if (mode === 'all-correct') {
      choice = round.trueAnswer;
    } else if (round.hasLiteralTrap) {
      choice = round.literalAnswer;
    } else {
      choice = round.choices.find((c) => c !== round.trueAnswer) ?? round.choices[0];
    }

    state = signSwapReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 400;
    state = signSwapReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('difficulty profiles and operator remapping rules', () => {
    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(Number.isFinite(cfg.rounds) && cfg.rounds > 0).toBe(true);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 3200).toBe(true);
        expect(cfg.minOperand).toBeGreaterThanOrEqual(2);
        expect(cfg.maxOperand).toBeGreaterThan(cfg.minOperand);
        expect(cfg.allowedRules.length).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(12);
      expect(difficultyConfigFor('normal').rounds).toBe(14);
      expect(difficultyConfigFor('hard').rounds).toBe(16);
      expect(difficultyConfigFor('expert').rounds).toBe(18);
      expect(difficultyConfigFor('adaptive').rounds).toBe(14);
    });

    it('maps operators accurately across all 5 Aurora Rules', () => {
      expect(operatorGlyph('+')).toBe('+');
      expect(operatorGlyph('-')).toBe('−');
      expect(operatorGlyph('*')).toBe('×');

      expect(applyOperator(12, 5, '+')).toBe(17);
      expect(applyOperator(12, 5, '-')).toBe(7);
      expect(applyOperator(6, 4, '*')).toBe(24);

      expect(effectiveOperatorFor('+', 'normal')).toBe('+');
      expect(effectiveOperatorFor('-', 'normal')).toBe('-');
      expect(effectiveOperatorFor('*', 'normal')).toBe('*');

      expect(effectiveOperatorFor('+', 'plus-to-minus')).toBe('-');
      expect(effectiveOperatorFor('-', 'plus-to-minus')).toBe('-');

      expect(effectiveOperatorFor('-', 'minus-to-plus')).toBe('+');
      expect(effectiveOperatorFor('+', 'minus-to-plus')).toBe('+');

      expect(effectiveOperatorFor('+', 'plus-to-times')).toBe('*');
      expect(effectiveOperatorFor('-', 'plus-to-times')).toBe('-');

      expect(effectiveOperatorFor('+', 'full-flip')).toBe('-');
      expect(effectiveOperatorFor('-', 'full-flip')).toBe('+');
      expect(effectiveOperatorFor('*', 'full-flip')).toBe('*');

      expect(meanOf([])).toBeNull();
      expect(meanOf([900, 1001])).toBe(951);
    });
  });

  describe('deterministic seeded generation & interference integrity', () => {
    it('produces identical sessions for the same seed and satisfies all interference invariants across all difficulties', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateSignSwapSession('aurora-flip-1', level);
        const second = generateSignSwapSession('aurora-flip-1', level);
        const other = generateSignSwapSession('aurora-flip-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => `${r.ruleId}:${r.expressionLabel}`)).not.toEqual(
          other.rounds.map((r) => `${r.ruleId}:${r.expressionLabel}`),
        );

        let swapCount = 0;
        let literalTrapRounds = 0;
        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
          if (round.isSwapTrial) swapCount += 1;
          if (round.hasLiteralTrap) literalTrapRounds += 1;
        }
        expect(swapCount).toBeGreaterThan(0);
        expect(literalTrapRounds).toBeGreaterThan(0);
      }
    });

    it('generates deterministic single adaptive rounds and exposes full-flip on tiers 4–6', () => {
      const r0a = generateAdaptiveSignSwapRound('adapt-flip', 0, SIGN_SWAP_ADAPTIVE_START_LEVEL, []);
      const r0b = generateAdaptiveSignSwapRound('adapt-flip', 0, SIGN_SWAP_ADAPTIVE_START_LEVEL, []);
      expect(r0a).toEqual(r0b);
      assertRoundInvariants(r0a, null);

      expect(SIGN_SWAP_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(getSignSwapAdaptiveLevel(0)).toMatchObject({
        minOperand: 2,
        maxOperand: 9,
        roundTimeMs: 7000,
        challengeRating: 0.16,
      });
      expect(getSignSwapAdaptiveLevel(4).allowedRules).toContain('full-flip');
      expect(getSignSwapAdaptiveLevel(6)).toMatchObject({
        switchProbability: 0.55,
        roundTimeMs: 4200,
        closeLures: true,
        challengeRating: 1.0,
      });
    });
  });

  describe('real 7-level 2-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up on 2 consecutive correct answers and steps down immediately on a miss', () => {
      let sc = createSignSwapStaircase(SIGN_SWAP_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepSignSwapStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepSignSwapStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepSignSwapStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);
      expect(sc.reversals).toBe(1);

      // Boundary clamping at max (6) and min (0).
      let atMax = createSignSwapStaircase(SIGN_SWAP_ADAPTIVE_LEVELS.length - 1);
      atMax = stepSignSwapStaircase(stepSignSwapStaircase(atMax, true), true);
      expect(atMax.level).toBe(6);

      const atMin = stepSignSwapStaircase(createSignSwapStaircase(0), false);
      expect(atMin.level).toBe(0);
    });

    it('steps UP on high accuracy, DOWN on literal-trap misses, and tracks swapAccuracy/literalTrapCount/switchCostMs', () => {
      const high = runAdaptiveReducerSession('adaptive-flip-9', 'all-correct');
      const low = runAdaptiveReducerSession('adaptive-flip-9', 'literal-trap-all-wrong');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBe(4200);
      expect(low.config.roundTimeMs).toBe(7000);
      expect(high.config.closeLures).toBe(true);
      expect(low.config.closeLures).toBe(false);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      const highSummary = computeSessionSummary(high.stats, high.config);
      expect(highSummary.accuracy).toBe(1);
      expect(highSummary.swapAccuracy).toBe(1);
      expect(highSummary.literalTrapCount).toBe(0);
      expect(highSummary.switchCostMs).toBe(240);

      const lowSummary = computeSessionSummary(low.stats, low.config);
      expect(lowSummary.accuracy).toBe(0);
      expect(lowSummary.swapAccuracy).toBe(0);
      expect(lowSummary.literalTrapCount).toBeGreaterThan(0);

      expect(computeSignSwapAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeSignSwapAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('scoring, literal-trap tracking, pause safety, and normalizedResult bounds', () => {
    it('awards swap and switch bonuses and detects literal traps accurately', () => {
      const staySwapRound: SignSwapRound = {
        index: 1,
        ruleId: 'plus-to-minus',
        left: 12,
        right: 5,
        displayedOperator: '+',
        effectiveOperator: '-',
        expressionLabel: '12 + 5',
        trueAnswer: 7,
        literalAnswer: 17,
        hasLiteralTrap: true,
        isSwapTrial: true,
        choices: [7, 17, 6, 9],
        trialKind: 'stay',
        isRuleSwitch: false,
        isRuleStay: true,
        timeLimitMs: 6000,
      };
      const switchSwapRound: SignSwapRound = {
        ...staySwapRound,
        index: 2,
        trialKind: 'switch',
        isRuleSwitch: true,
        isRuleStay: false,
      };

      const pStay = computePointsForCorrectRound(staySwapRound, 1000, 2);
      const pSwitch = computePointsForCorrectRound(switchSwapRound, 1000, 2);
      expect(pSwitch - pStay).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from RT.
      let state = createInitialSignSwapState();
      state = signSwapReducer(state, {
        type: 'start-session',
        sessionId: 'pause-flip',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const firstRound = state.rounds[0];
      state = signSwapReducer(state, { type: 'pause', nowMs: 1_800 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(firstRound.timeLimitMs - 800);

      state = signSwapReducer(state, { type: 'resume', nowMs: 11_800 });
      expect(state.paused).toBe(false);
      state = signSwapReducer(state, {
        type: 'answer',
        choice: firstRound.hasLiteralTrap ? firstRound.literalAnswer : firstRound.trueAnswer,
        nowMs: 12_100,
      });
      expect(state.lastFeedback?.reactionMs).toBe(1100);
      if (firstRound.hasLiteralTrap) {
        expect(state.lastFeedback?.fellForLiteralTrap).toBe(true);
        expect(state.stats.literalTrapCount).toBe(1);
      }
    });

    it('keeps normalizedResult strictly within [0, 1] across all edge cases', () => {
      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            swapCorrect: 12,
            swapTotal: 12,
            bestStreak: cfg.rounds,
            reactionTimesMs: [450, 520, 610],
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

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }

      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
