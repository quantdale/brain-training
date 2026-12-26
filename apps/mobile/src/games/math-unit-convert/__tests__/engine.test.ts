import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  UNIT_ADAPTIVE_LEVELS,
  UNIT_ADAPTIVE_START_LEVEL,
  addExact,
  buildTutorialRound,
  computePointsForCorrectRound,
  computeSessionSummary,
  computeUnitAdaptiveChallengeRating,
  createEmptyStats,
  createInitialMeasureCraftState,
  createUnitStaircase,
  difficultyConfigFor,
  divideExactByInt,
  domainLabel,
  exactEquals,
  formatExactDecimal,
  formatWithUnit,
  generateAdaptiveUnitRound,
  generateUnitSession,
  getUnitAdaptiveLevel,
  makeExact,
  meanOf,
  measureCraftReducer,
  multiplyExactByInt,
  scaleExactByPow10,
  stepUnitAdaptiveStaircase,
  subExact,
  type MeasureCraftState,
  type UnitConvertRound,
} from '../engine';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function wrongOptionIndexFor(round: UnitConvertRound): number {
  return (round.correctIndex + 1) % round.options.length;
}

function assertRoundInvariants(round: UnitConvertRound) {
  expect(round.options.length).toBe(4);
  expect(round.correctIndex).toBeGreaterThanOrEqual(0);
  expect(round.correctIndex).toBeLessThan(4);
  expect(round.sourceDisplay.length).toBeGreaterThan(0);
  expect(round.targetUnit.length).toBeGreaterThan(0);
  expect(round.ruleText.length).toBeGreaterThan(0);
  expect(round.ruleText).toContain(round.answerDisplay);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(7000);

  // Correct option matches exact answer & formatted string.
  const correctOpt = round.options[round.correctIndex];
  expect(exactEquals(correctOpt.value, round.answer)).toBe(true);
  expect(correctOpt.display).toBe(round.answerDisplay);

  // All 4 options are strictly positive and distinct in both value and display text.
  const displays = new Set<string>();
  for (let i = 0; i < round.options.length; i += 1) {
    const opt = round.options[i];
    expect(opt.value.scaled).toBeGreaterThan(0);
    expect(opt.display.endsWith(` ${round.targetUnit}`)).toBe(true);
    expect(displays.has(opt.display)).toBe(false);
    displays.add(opt.display);
    for (let j = i + 1; j < round.options.length; j += 1) {
      expect(exactEquals(opt.value, round.options[j].value)).toBe(false);
    }
  }
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): MeasureCraftState {
  let state = createInitialMeasureCraftState();
  state = measureCraftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = measureCraftReducer(state, {
    type: 'start-session',
    sessionId: 'sim-unit-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 1_200;
    const optionIndex = answerCorrectly ? round.correctIndex : wrongOptionIndexFor(round);
    state = measureCraftReducer(state, { type: 'answer', optionIndex, nowMs: now });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.ruleText).toBe(round.ruleText);

    now += 800;
    state = measureCraftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('exact scaled-integer arithmetic and formatting', () => {
    it('performs exact decimal conversions without floating-point drift', () => {
      // 2.5 hr -> 150 min
      const twoPointFive = makeExact(25, 1);
      expect(formatExactDecimal(twoPointFive)).toBe('2.5');
      expect(formatWithUnit(multiplyExactByInt(twoPointFive, 60), 'min')).toBe('150 min');

      // 210 min -> 3.5 hr
      const min210 = makeExact(210, 0);
      const hr35 = divideExactByInt(min210, 60);
      expect(hr35).not.toBeNull();
      expect(formatWithUnit(hr35!, 'hr')).toBe('3.5 hr');

      // 3.4 km -> 3,400 m & 450 cm -> 4.5 m
      expect(formatWithUnit(scaleExactByPow10(makeExact(34, 1), 3), 'm')).toBe('3,400 m');
      expect(formatWithUnit(scaleExactByPow10(makeExact(450, 0), -2), 'm')).toBe('4.5 m');

      // 1.75 kg -> 1,750 g & 600 g -> 0.6 kg
      expect(formatWithUnit(scaleExactByPow10(makeExact(175, 2), 3), 'g')).toBe('1,750 g');
      expect(formatWithUnit(scaleExactByPow10(makeExact(600, 0), -3), 'kg')).toBe('0.6 kg');

      // 2.25 L -> 2,250 mL & 750 mL -> 0.75 L
      expect(formatWithUnit(scaleExactByPow10(makeExact(225, 2), 3), 'mL')).toBe('2,250 mL');
      expect(formatWithUnit(scaleExactByPow10(makeExact(750, 0), -3), 'L')).toBe('0.75 L');

      // 90 km/h for 40 min -> 60 km
      const dist = divideExactByInt(multiplyExactByInt(makeExact(40, 0), 90), 60);
      expect(dist).not.toBeNull();
      expect(formatWithUnit(dist!, 'km')).toBe('60 km');

      // Addition & subtraction canonicalization
      expect(formatExactDecimal(addExact(makeExact(75, 2), makeExact(25, 2)))).toBe('1');
      expect(formatExactDecimal(subExact(makeExact(25, 1), makeExact(15, 1))!)).toBe('1');
      expect(subExact(makeExact(1, 0), makeExact(2, 0))).toBeNull();

      // Domain labels & meanOf
      expect(domainLabel('time')).toBe('TIME');
      expect(domainLabel('length')).toBe('LENGTH');
      expect(domainLabel('weight')).toBe('WEIGHT');
      expect(domainLabel('volume')).toBe('VOLUME');
      expect(domainLabel('rate')).toBe('TRAVEL RATE');
      expect(meanOf([])).toBeNull();
      expect(meanOf([900, 1101])).toBe(1001);
    });

    it('builds exact 2-step tutorial rounds matching spec', () => {
      const step0 = buildTutorialRound(0);
      const step1 = buildTutorialRound(1);
      assertRoundInvariants(step0);
      assertRoundInvariants(step1);

      expect(step0.sourceDisplay).toBe('2.5 km');
      expect(step0.targetUnit).toBe('m');
      expect(step0.answerDisplay).toBe('2,500 m');

      expect(step1.sourceDisplay).toBe('1.5 hr');
      expect(step1.targetUnit).toBe('min');
      expect(step1.answerDisplay).toBe('90 min');
    });
  });

  describe('difficulty profiles and deterministic session generation', () => {
    it('defines valid finite configs and exact round counts for all 5 difficulty profiles', () => {
      expect(difficultyConfigFor('easy').rounds).toBe(10);
      expect(difficultyConfigFor('normal').rounds).toBe(12);
      expect(difficultyConfigFor('hard').rounds).toBe(14);
      expect(difficultyConfigFor('expert').rounds).toBe(16);
      expect(difficultyConfigFor('adaptive').rounds).toBe(12);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.tiers.length).toBeGreaterThan(0);
        expect(cfg.roundTimeMs).toBeGreaterThanOrEqual(7400);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
    });

    it('generates deterministic sessions across all 5 difficulties with zero duplicate prompts', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateUnitSession('measure-seed-1', level);
        const second = generateUnitSession('measure-seed-1', level);
        const other = generateUnitSession('measure-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.promptKey)).not.toEqual(
          other.rounds.map((r) => r.promptKey),
        );

        const seenPrompts = new Set<string>();
        for (const round of first.rounds) {
          assertRoundInvariants(round);
          expect(seenPrompts.has(round.promptKey)).toBe(false);
          seenPrompts.add(round.promptKey);
        }
      }
    });

    it('generates valid deterministic adaptive rounds across all 7 levels (0..6)', () => {
      for (const step of UNIT_ADAPTIVE_LEVELS) {
        const rA = generateAdaptiveUnitRound('adapt-unit-seed', 0, step.level, []);
        const rB = generateAdaptiveUnitRound('adapt-unit-seed', 0, step.level, []);
        expect(rA).toEqual(rB);
        assertRoundInvariants(rA);
        expect(rA.tier).toBe(step.level);
        expect(rA.timeLimitMs).toBe(step.roundTimeMs);
      }
    });
  });

  describe('real 2-up / 1-down adaptive staircase via @/sdk/adaptive', () => {
    it('steps up after 2 consecutive correct answers and down immediately on a miss', () => {
      const s0 = createUnitStaircase(UNIT_ADAPTIVE_START_LEVEL);
      expect(s0.level).toBe(2);

      const s1 = stepUnitAdaptiveStaircase(s0, true);
      expect(s1.level).toBe(2);
      expect(s1.consecutivePasses).toBe(1);

      const s2 = stepUnitAdaptiveStaircase(s1, true);
      expect(s2.level).toBe(3);
      expect(s2.consecutivePasses).toBe(0);

      const miss = stepUnitAdaptiveStaircase(s2, false);
      expect(miss.level).toBe(2);
      expect(miss.consecutivePasses).toBe(0);

      // Boundary clamping at 0 and 6.
      let top = createUnitStaircase(6);
      top = stepUnitAdaptiveStaircase(stepUnitAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      const bottom = stepUnitAdaptiveStaircase(createUnitStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('climbs on high-accuracy adaptive play and descends on low-accuracy play with live challengeRating', () => {
      const high = runAdaptiveReducerSession('adaptive-gauge-7', true);
      const low = runAdaptiveReducerSession('adaptive-gauge-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.staircase.level).toBe(6);
      expect(low.staircase.level).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getUnitAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeUnitAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeUnitAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('scoring, pause safety, timeouts, and normalizedResult bounds', () => {
    it('awards tier & travel-rate bonuses and excludes paused time from reactionMs', () => {
      const metricRound = buildTutorialRound(0);
      const rateRound: UnitConvertRound = {
        ...metricRound,
        domain: 'rate',
      };
      const pMetric = computePointsForCorrectRound(metricRound, 1500, 1);
      const pRate = computePointsForCorrectRound(rateRound, 1500, 1);
      expect(pRate - pMetric).toBe(25);

      let state = createInitialMeasureCraftState();
      state = measureCraftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-unit-s',
        startedAtMs: 2_000,
        nowMs: 2_000,
        seed: 'pause-unit-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = measureCraftReducer(state, { type: 'pause', nowMs: 3_100 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 1_100);

      state = measureCraftReducer(state, { type: 'resume', nowMs: 13_100 });
      expect(state.paused).toBe(false);
      state = measureCraftReducer(state, {
        type: 'answer',
        optionIndex: state.rounds[0].correctIndex,
        nowMs: 13_500,
      });
      expect(state.lastFeedback?.reactionMs).toBe(1_500);
    });

    it('records round-timeout and clamps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialMeasureCraftState();
      state = measureCraftReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-unit-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'timeout-unit-seed',
      });
      state = measureCraftReducer(state, { type: 'round-timeout', nowMs: 12_000 });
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
            reactionTimesMs: [800, 850, 900],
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
