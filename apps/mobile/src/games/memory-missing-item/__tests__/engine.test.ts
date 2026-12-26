import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  CHOICE_COUNT,
  CURTAIN_MS,
  GAME_ID,
  RELIC_ADAPTIVE_LEVELS,
  RELIC_ADAPTIVE_START_LEVEL,
  RELIC_CATALOG,
  SCORING_VERSION,
  computeRelicAdaptiveChallengeRating,
  computeRoundPoints,
  computeSessionSummary,
  createEmptyStats,
  createInitialVanishedRelicState,
  createRelicStaircase,
  difficultyConfigFor,
  generateAdaptiveRelicRound,
  generateRelicSession,
  getRelicAdaptiveLevel,
  getRelicMeta,
  stepRelicAdaptiveStaircase,
  vanishedRelicReducer,
  type RelicRound,
  type VanishedRelicState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: RelicRound) {
  expect(round.studyItems.length).toBe(round.itemCount);
  expect(new Set(round.studyItems).size).toBe(round.itemCount);

  expect(round.studyItems).toContain(round.vanishedRelic);
  expect(round.recallItems.length).toBe(round.itemCount - 1);
  expect(new Set(round.recallItems).size).toBe(round.itemCount - 1);
  expect(round.recallItems).not.toContain(round.vanishedRelic);

  // Every recall item must have been on the study tray.
  const studySet = new Set(round.studyItems);
  for (const item of round.recallItems) {
    expect(studySet.has(item)).toBe(true);
  }

  // If keep-positions mode, recallItems preserves relative order from studyItems.
  const expectedInOrder = round.studyItems.filter((id) => id !== round.vanishedRelic);
  if (!round.shuffleOnRecall) {
    expect(round.recallItems).toEqual(expectedInOrder);
  } else {
    expect(round.recallItems).not.toEqual(expectedInOrder);
  }

  // Choices invariant: 4 distinct items containing the exact vanished relic.
  expect(round.choices.length).toBe(CHOICE_COUNT);
  expect(new Set(round.choices).size).toBe(CHOICE_COUNT);
  expect(round.choices).toContain(round.vanishedRelic);
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'all-correct' | 'all-wrong',
): VanishedRelicState {
  let state = createInitialVanishedRelicState();
  state = vanishedRelicReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = vanishedRelicReducer(state, {
    type: 'start-session',
    sessionId: 'sim-adaptive',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const plannedRounds = state.config.rounds;
  for (let r = 0; r < plannedRounds; r += 1) {
    expect(state.phase).toBe('study');
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 600;
    state = vanishedRelicReducer(state, { type: 'end-study', nowMs: now });
    expect(state.phase).toBe('curtain');

    now += CURTAIN_MS;
    state = vanishedRelicReducer(state, { type: 'end-curtain', nowMs: now });
    expect(state.phase).toBe('recall');

    now += 1_100;
    const pick =
      mode === 'all-correct'
        ? round.vanishedRelic
        : round.choices.find((id) => id !== round.vanishedRelic)!;

    state = vanishedRelicReducer(state, {
      type: 'select-choice',
      relicId: pick,
      nowMs: now,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastOutcome?.correct).toBe(mode === 'all-correct');

    now += 1_000;
    state = vanishedRelicReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, 12 sculpted relics, and difficulty profiles', () => {
    it('exports canonical version metadata and 12 distinct relics', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(RELIC_CATALOG.length).toBe(12);

      const ids = new Set(RELIC_CATALOG.map((r) => r.id));
      const labels = new Set(RELIC_CATALOG.map((r) => r.label));
      expect(ids.size).toBe(12);
      expect(labels.size).toBe(12);

      for (const relic of RELIC_CATALOG) {
        expect(getRelicMeta(relic.id)).toEqual(relic);
      }
    });

    it('defines valid finite configs for all 5 difficulty profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBeGreaterThanOrEqual(8);
        expect(cfg.itemCount).toBeGreaterThanOrEqual(5);
        expect(cfg.itemCount).toBeLessThanOrEqual(10);
        expect(cfg.studyMs).toBeGreaterThanOrEqual(3000);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('easy').shuffleOnRecall).toBe(false);
      expect(difficultyConfigFor('normal').rounds).toBe(10);
      expect(difficultyConfigFor('normal').shuffleOnRecall).toBe(true);
      expect(difficultyConfigFor('hard').rounds).toBe(12);
      expect(difficultyConfigFor('hard').shuffleOnRecall).toBe(true);
      expect(difficultyConfigFor('expert').rounds).toBe(12);
      expect(difficultyConfigFor('expert').itemCount).toBe(10);
      expect(difficultyConfigFor('adaptive').rounds).toBe(10);
    });
  });

  describe('deterministic seeded round generation', () => {
    it('generates identical sessions for identical (seed, level) and satisfies all round invariants', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateRelicSession('courtyard-relic-seed-1', level);
        const second = generateRelicSession('courtyard-relic-seed-1', level);
        const other = generateRelicSession('courtyard-relic-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }

        const firstVanished = first.rounds.map((r) => r.vanishedRelic).join(',');
        const otherVanished = other.rounds.map((r) => r.vanishedRelic).join(',');
        expect(firstVanished).not.toEqual(otherVanished);
      }
    });

    it('generates valid rounds across all 7 adaptive levels with expected itemCount, studyMs, and shuffle rules', () => {
      expect(RELIC_ADAPTIVE_LEVELS.length).toBe(7);
      for (let lvl = 0; lvl < RELIC_ADAPTIVE_LEVELS.length; lvl += 1) {
        const expected = getRelicAdaptiveLevel(lvl);
        const round = generateAdaptiveRelicRound('adapt-relic-grid', lvl, lvl);
        expect(round.itemCount).toBe(expected.itemCount);
        expect(round.studyMs).toBe(expected.studyMs);
        expect(round.shuffleOnRecall).toBe(expected.shuffleOnRecall);
        expect(round.adaptiveLevel).toBe(lvl);
        assertRoundInvariants(round);
      }

      expect(getRelicAdaptiveLevel(0)).toMatchObject({
        itemCount: 5,
        studyMs: 3800,
        shuffleOnRecall: false,
        challengeRating: 0.16,
      });
      expect(getRelicAdaptiveLevel(1)).toMatchObject({
        itemCount: 6,
        studyMs: 3600,
        shuffleOnRecall: false,
        challengeRating: 0.30,
      });
      expect(getRelicAdaptiveLevel(2)).toMatchObject({
        itemCount: 6,
        studyMs: 3500,
        shuffleOnRecall: true,
        challengeRating: 0.46,
      });
      expect(getRelicAdaptiveLevel(6)).toMatchObject({
        itemCount: 10,
        studyMs: 3000,
        shuffleOnRecall: true,
        challengeRating: 1.00,
      });
    });
  });

  describe('7-level 2-up / 1-down adaptive staircase and dynamic challengeRating', () => {
    it('steps up after 2 consecutive correct rounds and steps down immediately on wrong with clamps at 0 and 6', () => {
      let sc = createRelicStaircase(RELIC_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepRelicAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepRelicAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepRelicAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);

      // Clamp at ceiling (6) and floor (0).
      let top = createRelicStaircase(6);
      top = stepRelicAdaptiveStaircase(stepRelicAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      let bottom = createRelicStaircase(0);
      bottom = stepRelicAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('ramps up to level 6 on flawless Adaptive runs and drops to level 0 on misses with distinct challengeRatings', () => {
      const high = runAdaptiveReducerSession('relic-adapt-77', 'all-correct');
      const low = runAdaptiveReducerSession('relic-adapt-77', 'all-wrong');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      // 10 passing rounds from level 2: rises every 2 passes -> reaches ceiling 6!
      expect(high.staircase.level).toBe(6);
      expect(high.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
      expect(high.rounds[9].itemCount).toBe(10);
      expect(high.rounds[9].shuffleOnRecall).toBe(true);

      // 10 failing rounds from level 2: drops immediately -> hits floor 0 (5 relics, keep positions)!
      expect(low.staircase.level).toBe(0);
      expect(low.adaptiveLevelsHistory).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(low.rounds[2].itemCount).toBe(5);
      expect(low.rounds[2].shuffleOnRecall).toBe(false);

      expect(high.config.challengeRating).toBeGreaterThan(0.8);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.26);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeRelicAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeRelicAdaptiveChallengeRating(0, [2, 1, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('curtain flow, pause safety, timeout handling, and scoring bounds', () => {
    it('preserves study and recall timers across pause/resume and handles recall timeout', () => {
      let state = createInitialVanishedRelicState();
      state = vanishedRelicReducer(state, {
        type: 'start-session',
        sessionId: 'pause-relic-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const studyMs = state.rounds[0].studyMs;
      state = vanishedRelicReducer(state, { type: 'pause', nowMs: 1_500 });
      expect(state.paused).toBe(true);
      expect(state.studyRemainingMs).toBe(studyMs - 500);

      // Resume 10s later — remaining study time is preserved.
      state = vanishedRelicReducer(state, { type: 'resume', nowMs: 11_500 });
      expect(state.paused).toBe(false);
      expect(state.studyDeadlineMs).toBe(11_500 + studyMs - 500);

      // Study -> Curtain -> Recall -> Pause/Resume -> Timeout
      state = vanishedRelicReducer(state, { type: 'end-study', nowMs: 12_000 });
      expect(state.phase).toBe('curtain');
      state = vanishedRelicReducer(state, { type: 'end-curtain', nowMs: 12_450 });
      expect(state.phase).toBe('recall');

      const recallLimit = state.rounds[0].recallTimeLimitMs;
      state = vanishedRelicReducer(state, { type: 'pause', nowMs: 14_450 });
      expect(state.recallRemainingMs).toBe(recallLimit - 2_000);
      state = vanishedRelicReducer(state, { type: 'resume', nowMs: 24_450 });
      expect(state.recallDeadlineMs).toBe(24_450 + recallLimit - 2_000);

      state = vanishedRelicReducer(state, { type: 'recall-timeout', nowMs: 40_000 });
      expect(state.phase).toBe('feedback');
      expect(state.lastOutcome?.timedOut).toBe(true);
      expect(state.lastOutcome?.correct).toBe(false);
      expect(state.stats.timeouts).toBe(1);
    });

    it('awards tiered streak/speed points and keeps normalizedResult strictly within [0, 1]', () => {
      const easyPts = computeRoundPoints({
        itemCount: 5,
        shuffleOnRecall: false,
        remainingMs: 6000,
        timeLimitMs: 12000,
        nextStreak: 1,
      });
      const hardPts = computeRoundPoints({
        itemCount: 10,
        shuffleOnRecall: true,
        remainingMs: 8000,
        timeLimitMs: 9000,
        nextStreak: 5,
      });
      expect(easyPts).toBeGreaterThan(100);
      expect(hardPts).toBeGreaterThan(easyPts);

      const cases = [
        computeSessionSummary(createEmptyStats()),
        computeSessionSummary({
          ...createEmptyStats(),
          roundsPlayed: 10,
          correctRounds: 10,
          bestStreak: 10,
          recallTimesMs: [900, 1100, 1000],
        }),
        computeSessionSummary(createEmptyStats(), 1.9),
        computeSessionSummary(createEmptyStats(), -0.5),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeGreaterThan(0.9);
      expect(cases[1].meanRecallTimeMs).toBe(1000);
      expect(cases[2].normalizedResult).toBe(1);
      expect(cases[3].normalizedResult).toBe(0);
    });
  });
});
