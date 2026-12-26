import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ALL_DIMENSIONS,
  CARD_COUNTS,
  CARD_FILLS,
  CARD_SHAPES,
  FACET_ADAPTIVE_LEVELS,
  FACET_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TWO_DIMENSIONS,
  cardSummaryLabel,
  cardsMatchOnDimension,
  choiceLabel,
  computeFacetAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  countInactiveConflicts,
  createEmptyStats,
  createFacetStaircase,
  createInitialFacetShiftState,
  difficultyConfigFor,
  dimensionShortLabel,
  dimensionTitle,
  expectedChoiceFor,
  facetShiftReducer,
  fillLabel,
  generateAdaptiveFacetShiftRound,
  generateFacetShiftSession,
  getFacetAdaptiveLevel,
  meanOf,
  oppositeChoice,
  shapeLabel,
  stepFacetAdaptiveStaircase,
  type FacetShiftRound,
  type FacetShiftState,
  type RelicCard,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(
  round: FacetShiftRound,
  prevRound: FacetShiftRound | null = null,
) {
  expect(ALL_DIMENSIONS).toContain(round.dimension);
  expect(CARD_SHAPES).toContain(round.leftCard.shape);
  expect(CARD_SHAPES).toContain(round.rightCard.shape);
  expect(CARD_COUNTS).toContain(round.leftCard.count);
  expect(CARD_COUNTS).toContain(round.rightCard.count);
  expect(CARD_FILLS).toContain(round.leftCard.fill);
  expect(CARD_FILLS).toContain(round.rightCard.fill);

  const expected = expectedChoiceFor(round.leftCard, round.rightCard, round.dimension);
  expect(round.expectedChoice).toBe(expected);

  const conflicts = countInactiveConflicts(
    round.leftCard,
    round.rightCard,
    round.dimension,
  );
  expect(round.inactiveConflictCount).toBe(conflicts);
  expect(round.isHighConflict).toBe(conflicts === 2);

  if (prevRound === null) {
    expect(round.isRuleSwitch).toBe(false);
    expect(round.isStay).toBe(false);
  } else {
    expect(round.isRuleSwitch).toBe(round.dimension !== prevRound.dimension);
    expect(round.isStay).toBe(round.dimension === prevRound.dimension);
    expect(round.isRuleSwitch).not.toBe(round.isStay);
  }

  expect(round.timeLimitMs).toBeGreaterThanOrEqual(1300);
}

function runAdaptiveReducerSession(
  seed: string,
  answerCorrectly: boolean,
): FacetShiftState {
  let state = createInitialFacetShiftState();
  state = facetShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = facetShiftReducer(state, {
    type: 'start-session',
    sessionId: 'facet-sim-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    const prev = i > 0 ? state.rounds[i - 1] : null;
    expect(round).toBeDefined();
    assertRoundInvariants(round, prev);

    // Deterministic 190ms switch cost: 430ms stay vs 620ms switch.
    const rtMs = round.isRuleSwitch ? 620 : 430;
    now += rtMs;
    const choice = answerCorrectly
      ? round.expectedChoice
      : oppositeChoice(round.expectedChoice);
    state = facetShiftReducer(state, { type: 'answer', choice, nowMs: now });
    expect(state.phase).toBe('feedback');

    now += 300;
    state = facetShiftReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, difficulty profiles, and card helpers', () => {
    it('exports canonical versions and packed SQLite version numbers', () => {
      expect(GAME_ID).toBe('flexibility-category-shift');
      expect(GAME_VERSION).toBe('1.0.0');
      expect(GENERATOR_VERSION).toBe('1.0.0');
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    });

    it('defines valid finite configs and exact trial counts for all 5 difficulty profiles', () => {
      const expectedRounds: Record<DifficultyLevel, number> = {
        easy: 16,
        normal: 20,
        hard: 22,
        expert: 26,
        adaptive: 20,
      };
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBe(expectedRounds[level]);
        expect(Number.isFinite(cfg.roundTimeMs) && cfg.roundTimeMs >= 1300).toBe(true);
        expect(cfg.dimensions.length).toBeGreaterThanOrEqual(2);
        expect(cfg.highConflictRate).toBeGreaterThanOrEqual(0);
        expect(cfg.highConflictRate).toBeLessThanOrEqual(1);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }
      expect(difficultyConfigFor('easy').dimensions).toEqual(TWO_DIMENSIONS);
      expect(difficultyConfigFor('normal').dimensions).toEqual(ALL_DIMENSIONS);
    });

    it('evaluates dimension matches, inactive conflicts, and labels accurately', () => {
      const left: RelicCard = { shape: 'star', count: 2, fill: 'solid' };
      const right: RelicCard = { shape: 'star', count: 1, fill: 'hollow' };

      expect(cardsMatchOnDimension(left, right, 'shape')).toBe(true);
      expect(cardsMatchOnDimension(left, right, 'count')).toBe(false);
      expect(cardsMatchOnDimension(left, right, 'fill')).toBe(false);

      expect(expectedChoiceFor(left, right, 'shape')).toBe('same');
      expect(expectedChoiceFor(left, right, 'count')).toBe('different');
      expect(expectedChoiceFor(left, right, 'fill')).toBe('different');

      // On shape: active matches, both count & fill differ -> 2 conflicts (high-conflict lure!)
      expect(countInactiveConflicts(left, right, 'shape')).toBe(2);
      // On count: active differs, shape matches (1 conflict), fill differs (0 conflict) -> 1 conflict
      expect(countInactiveConflicts(left, right, 'count')).toBe(1);

      expect(oppositeChoice('same')).toBe('different');
      expect(oppositeChoice('different')).toBe('same');
      expect(choiceLabel('same')).toBe('Same');
      expect(choiceLabel('different')).toBe('Different');
      expect(dimensionTitle('shape')).toBe('MATCH SHAPE?');
      expect(dimensionTitle('count')).toBe('MATCH COUNT?');
      expect(dimensionTitle('fill')).toBe('MATCH FILL?');
      expect(dimensionShortLabel('shape')).toBe('Shape');
      expect(dimensionShortLabel('count')).toBe('Count');
      expect(dimensionShortLabel('fill')).toBe('Fill');
      expect(shapeLabel('diamond')).toBe('Diamond');
      expect(fillLabel('striped')).toBe('Striped');
      expect(cardSummaryLabel(left)).toBe('2 Solid Stars');
      expect(cardSummaryLabel(right)).toBe('1 Hollow Star');
      expect(meanOf([])).toBeNull();
      expect(meanOf([400, 501])).toBe(451);
    });
  });

  describe('deterministic seeded generation', () => {
    it('produces identical sessions for the same seed, exact 50/50 SAME/DIFFERENT balance, and high-conflict lures', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateFacetShiftSession('facet-seed-1', level);
        const second = generateFacetShiftSession('facet-seed-1', level);
        const other = generateFacetShiftSession('facet-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(
          first.rounds.map(
            (r) =>
              `${r.dimension}:${r.leftCard.shape}${r.leftCard.count}${r.leftCard.fill}-${r.rightCard.shape}${r.rightCard.count}${r.rightCard.fill}`,
          ),
        ).not.toEqual(
          other.rounds.map(
            (r) =>
              `${r.dimension}:${r.leftCard.shape}${r.leftCard.count}${r.leftCard.fill}-${r.rightCard.shape}${r.rightCard.count}${r.rightCard.fill}`,
          ),
        );

        let sameCount = 0;
        let diffCount = 0;
        let sameChoiceRun = 0;
        let prevChoice: string | null = null;
        let switches = 0;
        let stays = 0;
        let highConflicts = 0;

        for (let i = 0; i < first.rounds.length; i += 1) {
          const round = first.rounds[i];
          assertRoundInvariants(round, i > 0 ? first.rounds[i - 1] : null);
          expect(first.config.dimensions).toContain(round.dimension);

          if (round.expectedChoice === 'same') sameCount += 1;
          else diffCount += 1;

          if (round.isRuleSwitch) switches += 1;
          if (round.isStay) stays += 1;
          if (round.isHighConflict) highConflicts += 1;

          if (round.expectedChoice === prevChoice) {
            sameChoiceRun += 1;
          } else {
            prevChoice = round.expectedChoice;
            sameChoiceRun = 1;
          }
          expect(sameChoiceRun).toBeLessThanOrEqual(2);
        }

        expect(sameCount).toBe(first.config.rounds / 2);
        expect(diffCount).toBe(first.config.rounds / 2);
        expect(switches).toBeGreaterThan(0);
        expect(stays).toBeGreaterThan(0);
        expect(highConflicts).toBeGreaterThan(0);
      }
    });

    it('generates deterministic single adaptive rounds respecting level dimension sets and switch cadence', () => {
      const r0a = generateAdaptiveFacetShiftRound(
        'adapt-1',
        0,
        FACET_ADAPTIVE_START_LEVEL,
        [],
      );
      const r0b = generateAdaptiveFacetShiftRound(
        'adapt-1',
        0,
        FACET_ADAPTIVE_START_LEVEL,
        [],
      );
      expect(r0a).toEqual(r0b);
      expect(r0a.dimension).toBe('shape');
      expect(r0a.isRuleSwitch).toBe(false);
      expect(r0a.isStay).toBe(false);
      assertRoundInvariants(r0a, null);

      // Level 0 uses only 2 dimensions (shape, count) and switches every 6 trials.
      const lvl0Rounds: FacetShiftRound[] = [];
      for (let i = 0; i < 12; i += 1) {
        const next = generateAdaptiveFacetShiftRound('lvl0-cadence', i, 0, lvl0Rounds);
        assertRoundInvariants(next, i > 0 ? lvl0Rounds[i - 1] : null);
        expect(TWO_DIMENSIONS).toContain(next.dimension);
        lvl0Rounds.push(next);
      }
      expect(lvl0Rounds[5].isRuleSwitch).toBe(false);
      expect(lvl0Rounds[6].isRuleSwitch).toBe(true);
      expect(lvl0Rounds[6].dimension).toBe('count');
    });
  });

  describe('real adaptive 3-up / 1-down staircase via @/sdk/adaptive', () => {
    it('defines all 7 discrete levels (0..6) with exact parameters', () => {
      expect(FACET_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(FACET_ADAPTIVE_START_LEVEL).toBe(2);

      expect(FACET_ADAPTIVE_LEVELS[0]).toMatchObject({
        level: 0,
        dimensions: TWO_DIMENSIONS,
        switchEvery: 6,
        roundTimeMs: 3200,
        challengeRating: 0.16,
      });
      expect(FACET_ADAPTIVE_LEVELS[1]).toMatchObject({
        level: 1,
        dimensions: TWO_DIMENSIONS,
        switchEvery: 4,
        roundTimeMs: 2800,
        challengeRating: 0.30,
      });
      expect(FACET_ADAPTIVE_LEVELS[2]).toMatchObject({
        level: 2,
        dimensions: ALL_DIMENSIONS,
        switchEvery: 4,
        roundTimeMs: 2600,
        challengeRating: 0.46,
      });
      expect(FACET_ADAPTIVE_LEVELS[3]).toMatchObject({
        level: 3,
        dimensions: ALL_DIMENSIONS,
        switchRate: 0.38,
        roundTimeMs: 2350,
        challengeRating: 0.62,
      });
      expect(FACET_ADAPTIVE_LEVELS[4]).toMatchObject({
        level: 4,
        dimensions: ALL_DIMENSIONS,
        switchRate: 0.50,
        roundTimeMs: 2100,
        challengeRating: 0.76,
      });
      expect(FACET_ADAPTIVE_LEVELS[5]).toMatchObject({
        level: 5,
        dimensions: ALL_DIMENSIONS,
        switchRate: 0.62,
        roundTimeMs: 1880,
        challengeRating: 0.88,
      });
      expect(FACET_ADAPTIVE_LEVELS[6]).toMatchObject({
        level: 6,
        dimensions: ALL_DIMENSIONS,
        switchRate: 0.72,
        roundTimeMs: 1680,
        challengeRating: 1.00,
      });
    });

    it('steps up on 3 consecutive passes and steps down immediately on a miss with boundary clamping', () => {
      let sc = createFacetStaircase(2);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepFacetAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepFacetAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(2);

      sc = stepFacetAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepFacetAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(0);

      let top = createFacetStaircase(6);
      top = stepFacetAdaptiveStaircase(top, true);
      top = stepFacetAdaptiveStaircase(top, true);
      top = stepFacetAdaptiveStaircase(top, true);
      expect(top.level).toBe(6);

      const bottom = stepFacetAdaptiveStaircase(createFacetStaircase(0), false);
      expect(bottom.level).toBe(0);
    });

    it('steps UP on high accuracy and DOWN on low accuracy with dynamic challengeRating in [0, 1]', () => {
      const high = runAdaptiveReducerSession('adaptive-facet-9', true);
      const low = runAdaptiveReducerSession('adaptive-facet-9', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(FACET_ADAPTIVE_LEVELS.length - 1);
      expect(low.adaptiveLevel).toBe(0);

      expect(high.config.roundTimeMs).toBeLessThan(low.config.roundTimeMs);
      expect(high.config.dimensions.length).toBe(3);
      expect(low.config.dimensions.length).toBe(2);
      expect(high.config.highConflictRate).toBeGreaterThan(low.config.highConflictRate);

      expect(high.config.challengeRating).toBeGreaterThan(0.85);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(
        getFacetAdaptiveLevel(0).challengeRating,
      );
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      const highSummary = computeSessionSummary(high.stats, high.config);
      expect(highSummary.switchCostMs).toBe(190);
      expect(highSummary.switchAccuracy).toBe(1);
      expect(highSummary.stayAccuracy).toBe(1);

      expect(computeFacetAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeFacetAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('switchCostMs, accuracy splits, pause safety, and normalizedResult bounds', () => {
    it('computes switchCostMs, switchAccuracy, stayAccuracy, and highConflictAccuracy accurately', () => {
      const cfg = difficultyConfigFor('normal');
      const summary = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 7,
          correctCount: 6,
          wrongCount: 1,
          switchCorrect: 3,
          switchTotal: 4,
          stayCorrect: 2,
          stayTotal: 2,
          highConflictCorrect: 3,
          highConflictTotal: 4,
          bestStreak: 4,
          reactionTimesMs: [400, 420, 440, 610, 630, 650, 700],
          stayCorrectReactionTimesMs: [400, 440], // mean 420
          switchCorrectReactionTimesMs: [610, 630, 650], // mean 630
        },
        cfg,
      );

      expect(summary.switchCostMs).toBe(210);
      expect(summary.switchAccuracy).toBeCloseTo(0.75, 5);
      expect(summary.stayAccuracy).toBeCloseTo(1, 5);
      expect(summary.highConflictAccuracy).toBeCloseTo(0.75, 5);

      const missingSwitch = computeSessionSummary(
        {
          ...createEmptyStats(),
          roundsPlayed: 2,
          correctCount: 2,
          stayCorrect: 1,
          stayTotal: 1,
          stayCorrectReactionTimesMs: [450],
          reactionTimesMs: [450, 470],
        },
        cfg,
      );
      expect(missingSwitch.switchCostMs).toBeNull();
    });

    it('awards high-conflict and rule-switch bonuses and preserves remaining time across pause/resume', () => {
      const baseRound: FacetShiftRound = {
        index: 1,
        dimension: 'shape',
        isRuleSwitch: false,
        isStay: true,
        leftCard: { shape: 'circle', count: 1, fill: 'solid' },
        rightCard: { shape: 'circle', count: 1, fill: 'solid' },
        expectedChoice: 'same',
        inactiveConflictCount: 0,
        isHighConflict: false,
        timeLimitMs: 2550,
      };
      const conflictRound: FacetShiftRound = {
        ...baseRound,
        rightCard: { shape: 'circle', count: 3, fill: 'hollow' },
        inactiveConflictCount: 2,
        isHighConflict: true,
      };
      const switchRound: FacetShiftRound = {
        ...conflictRound,
        isRuleSwitch: true,
        isStay: false,
      };

      const pBase = computePointsForCorrectRound(baseRound, 500, 1);
      const pConflict = computePointsForCorrectRound(conflictRound, 500, 1);
      const pSwitch = computePointsForCorrectRound(switchRound, 500, 1);
      expect(pConflict - pBase).toBe(25);
      expect(pSwitch - pConflict).toBe(30);

      // Pause/resume freezes remaining time and excludes pause gap from reaction time.
      let state = createInitialFacetShiftState();
      state = facetShiftReducer(state, {
        type: 'start-session',
        sessionId: 'pause-s',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;
      state = facetShiftReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 600);

      state = facetShiftReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      state = facetShiftReducer(state, {
        type: 'answer',
        choice: state.rounds[0].expectedChoice,
        nowMs: 11_800,
      });
      expect(state.lastFeedback?.reactionMs).toBe(800);
    });

    it('handles round timeouts and keeps normalizedResult strictly within [0, 1]', () => {
      let state = createInitialFacetShiftState();
      state = facetShiftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = facetShiftReducer(state, {
        type: 'start-session',
        sessionId: 'timeout-s',
        startedAtMs: 0,
        nowMs: 0,
        seed: 'timeout-seed',
      });
      state = facetShiftReducer(state, { type: 'round-timeout', nowMs: 3200 });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('timeout');
      expect(state.stats.timeoutCount).toBe(1);
      expect(state.adaptiveLevel).toBe(1);

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            correctCount: cfg.rounds,
            switchCorrect: 8,
            switchTotal: 8,
            bestStreak: cfg.rounds,
            reactionTimesMs: [120, 160, 200],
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
