import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  BEARING_DRIFT_ADAPTIVE_LEVELS,
  BEARING_DRIFT_ADAPTIVE_START_LEVEL,
  CARDINAL_HEADINGS,
  CARDINAL_TURNS,
  COMPASS_HEADINGS,
  FULL_MIXED_TURNS,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  INTERCARDINAL_TURNS,
  SCORING_VERSION,
  TURN_135_CCW,
  TURN_135_CW,
  TURN_180_FLIP,
  TURN_45_CCW,
  TURN_45_CW,
  TURN_90_CCW,
  TURN_90_CW,
  applyCompassTurn,
  applyCompassTurns,
  bearingDriftReducer,
  buildBearingDriftRound,
  compassHeadingToCartesian,
  computeBearingDriftAdaptiveChallengeRating,
  computeSessionSummary,
  createBearingDriftStaircase,
  createInitialBearingDriftState,
  difficultyConfigFor,
  generateAdaptiveBearingDriftRound,
  generateBearingDriftSession,
  headingDistanceDeg,
  headingToDegrees,
  headingToIndex,
  indexToHeading,
  netTurnSteps,
  stepBearingDriftAdaptiveStaircase,
  type BearingDriftRound,
  type CompassHeading,
} from '../engine';
import { versionToNumber } from '../versions';

function wrongHeadingFor(target: CompassHeading): CompassHeading {
  return COMPASS_HEADINGS.find((h) => h !== target) ?? 'N';
}

describe('spatial-compass-turn engine: modular compass arithmetic & round invariants', () => {
  it('computes exact mod-8 compass rotations across all 8 bearings and all 7 turn angles', () => {
    expect(COMPASS_HEADINGS).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

    for (let i = 0; i < COMPASS_HEADINGS.length; i += 1) {
      const heading = COMPASS_HEADINGS[i];
      expect(headingToIndex(heading)).toBe(i);
      expect(headingToDegrees(heading)).toBe(i * 45);
      expect(indexToHeading(i)).toBe(heading);
      expect(indexToHeading(i + 8)).toBe(heading);
      expect(indexToHeading(i - 8)).toBe(heading);

      for (const turn of FULL_MIXED_TURNS) {
        const expected = COMPASS_HEADINGS[((i + turn.steps) % 8 + 8) % 8];
        expect(applyCompassTurn(heading, turn)).toBe(expected);
        expect(applyCompassTurns(heading, [turn])).toBe(expected);
      }
    }

    // Multi-turn chained examples with wrap-around across North (0°/360°).
    expect(applyCompassTurns('N', [TURN_90_CW])).toBe('E');
    expect(applyCompassTurns('E', [TURN_90_CW, TURN_45_CCW])).toBe('SE');
    expect(applyCompassTurns('NW', [TURN_90_CW, TURN_135_CW])).toBe('S');
    expect(applyCompassTurns('NE', [TURN_135_CCW, TURN_180_FLIP, TURN_45_CW])).toBe('SE');
    expect(applyCompassTurns('N', [TURN_45_CCW])).toBe('NW');

    // Angular distances & compass polar projection.
    expect(headingDistanceDeg('N', 'N')).toBe(0);
    expect(headingDistanceDeg('N', 'NW')).toBe(45);
    expect(headingDistanceDeg('N', 'S')).toBe(180);
    expect(headingDistanceDeg('NE', 'W')).toBe(135);

    expect(compassHeadingToCartesian(100, 100, 50, 'N')).toEqual({ x: 100, y: 50 });
    expect(compassHeadingToCartesian(100, 100, 50, 'E')).toEqual({ x: 150, y: 100 });
    expect(compassHeadingToCartesian(100, 100, 50, 'S')).toEqual({ x: 100, y: 150 });
    expect(compassHeadingToCartesian(100, 100, 50, 'W')).toEqual({ x: 50, y: 100 });
  });

  it('enforces non-trivial net rotation invariants on explicit rounds', () => {
    const valid = buildBearingDriftRound({
      index: 0,
      startHeading: 'E',
      turns: [TURN_90_CW, TURN_45_CCW],
      timeLimitMs: 11800,
    });
    expect(valid.targetHeading).toBe('SE');
    expect(valid.netSteps).toBe(1);
    expect(valid.targetHeading).not.toBe(valid.startHeading);

    expect(() =>
      buildBearingDriftRound({
        index: 0,
        startHeading: 'N',
        turns: [],
        timeLimitMs: 14000,
      }),
    ).toThrow(/at least 1 turn/);

    expect(() =>
      buildBearingDriftRound({
        index: 0,
        startHeading: 'N',
        turns: [TURN_90_CW, TURN_90_CCW],
        timeLimitMs: 11800,
      }),
    ).toThrow(/net-0/);

    expect(() =>
      buildBearingDriftRound({
        index: 0,
        startHeading: 'SW',
        turns: [TURN_180_FLIP, TURN_180_FLIP],
        timeLimitMs: 11800,
      }),
    ).toThrow(/net-0/);

    expect(() =>
      buildBearingDriftRound({
        index: 0,
        startHeading: 'E',
        turns: [TURN_135_CW, TURN_135_CW, TURN_90_CW],
        timeLimitMs: 9000,
      }),
    ).toThrow(/net-0/);
  });
});

describe('spatial-compass-turn engine: difficulties, determinism, and 7-tier staircase', () => {
  it('exposes provenance metadata and all 5 difficulty configurations', () => {
    expect(GAME_ID).toBe('spatial-compass-turn');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 8,
      normal: 10,
      hard: 12,
      expert: 14,
      adaptive: 10,
    };

    for (const [level, rounds] of Object.entries(expectedRounds) as [
      DifficultyLevel,
      number,
    ][]) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.level).toBe(level);
      expect(cfg.rounds).toBe(rounds);
      expect(cfg.challengeRating).toBeGreaterThan(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }

    expect(difficultyConfigFor('easy').roundLimitMs).toBe(14000);
    expect(difficultyConfigFor('expert').roundLimitMs).toBe(8500);
  });

  it('generates deterministic seeded sessions with verified non-zero net rotation', () => {
    const a = generateBearingDriftSession('compass-seed-1', 'hard');
    const b = generateBearingDriftSession('compass-seed-1', 'hard');
    const c = generateBearingDriftSession('compass-seed-2', 'hard');

    expect(a.rounds).toEqual(b.rounds);
    expect(a.rounds).not.toEqual(c.rounds);
    expect(a.rounds).toHaveLength(12);

    for (const level of ['easy', 'normal', 'hard', 'expert'] as const) {
      const session = generateBearingDriftSession(`verify-${level}`, level);
      expect(session.rounds).toHaveLength(session.config.rounds);
      for (const round of session.rounds) {
        expect(round.turns.length).toBeGreaterThanOrEqual(session.config.minTurns);
        expect(round.turns.length).toBeLessThanOrEqual(session.config.maxTurns);
        expect(netTurnSteps(round.turns)).not.toBe(0);
        expect(round.targetHeading).not.toBe(round.startHeading);
        expect(applyCompassTurns(round.startHeading, round.turns)).toBe(
          round.targetHeading,
        );
      }
    }
  });

  it('implements all 7 adaptive tiers (0..6) with monotonic roundLimitMs and challengeRating', () => {
    expect(BEARING_DRIFT_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(BEARING_DRIFT_ADAPTIVE_START_LEVEL).toBe(2);

    expect(BEARING_DRIFT_ADAPTIVE_LEVELS[0].roundLimitMs).toBe(14000);
    expect(BEARING_DRIFT_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.22);
    expect(BEARING_DRIFT_ADAPTIVE_LEVELS[6].roundLimitMs).toBe(8500);
    expect(BEARING_DRIFT_ADAPTIVE_LEVELS[6].challengeRating).toBe(0.94);

    for (let lvl = 1; lvl < BEARING_DRIFT_ADAPTIVE_LEVELS.length; lvl += 1) {
      expect(BEARING_DRIFT_ADAPTIVE_LEVELS[lvl].roundLimitMs).toBeLessThan(
        BEARING_DRIFT_ADAPTIVE_LEVELS[lvl - 1].roundLimitMs,
      );
      expect(BEARING_DRIFT_ADAPTIVE_LEVELS[lvl].challengeRating).toBeGreaterThan(
        BEARING_DRIFT_ADAPTIVE_LEVELS[lvl - 1].challengeRating,
      );
    }

    // Levels 0..1: 1 cardinal turn from a cardinal heading.
    for (const lvl of [0, 1]) {
      for (let i = 0; i < 8; i += 1) {
        const round = generateAdaptiveBearingDriftRound(`tier-${lvl}`, i, lvl, []);
        expect(round.turns).toHaveLength(1);
        expect(CARDINAL_HEADINGS).toContain(round.startHeading);
        expect(CARDINAL_TURNS).toContain(round.turns[0]);
        expect(netTurnSteps(round.turns)).not.toBe(0);
      }
    }

    // Levels 2..3: 2 chained turns from 45°/90°/180°, never net-0.
    for (const lvl of [2, 3]) {
      for (let i = 0; i < 10; i += 1) {
        const round = generateAdaptiveBearingDriftRound(`tier-${lvl}`, i, lvl, []);
        expect(round.turns).toHaveLength(2);
        for (const turn of round.turns) {
          expect(INTERCARDINAL_TURNS).toContain(turn);
        }
        expect(netTurnSteps(round.turns)).not.toBe(0);
      }
    }

    // Levels 4..6: 2..3 chained mixed turns including 135° from any of 8 bearings.
    let saw135 = false;
    let sawIntercardinalStart = false;
    for (const lvl of [4, 5, 6]) {
      for (let i = 0; i < 12; i += 1) {
        const round = generateAdaptiveBearingDriftRound(`tier-${lvl}`, i, lvl, []);
        expect(round.turns.length).toBeGreaterThanOrEqual(2);
        expect(round.turns.length).toBeLessThanOrEqual(3);
        expect(netTurnSteps(round.turns)).not.toBe(0);
        if (round.turns.some((t) => t.degrees === 135)) saw135 = true;
        if (!CARDINAL_HEADINGS.includes(round.startHeading)) {
          sawIntercardinalStart = true;
        }
      }
    }
    expect(saw135).toBe(true);
    expect(sawIntercardinalStart).toBe(true);

    // 2-up-1-down staircase stepping via @/sdk/adaptive.
    let sc = createBearingDriftStaircase();
    expect(sc.level).toBe(2);

    sc = stepBearingDriftAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    sc = stepBearingDriftAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    sc = stepBearingDriftAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    sc = stepBearingDriftAdaptiveStaircase(sc, false);
    sc = stepBearingDriftAdaptiveStaircase(sc, false);
    sc = stepBearingDriftAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    for (let i = 0; i < 12; i += 1) {
      sc = stepBearingDriftAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeBearingDriftAdaptiveChallengeRating(
      6,
      [2, 2, 3, 3, 4, 4, 5, 5, 6, 6],
    );
    const lowRating = computeBearingDriftAdaptiveChallengeRating(
      0,
      [2, 1, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    expect(highRating).toBeGreaterThan(0.8);
    expect(highRating).toBeLessThanOrEqual(0.94);
    expect(lowRating).toBeGreaterThanOrEqual(0.22);
    expect(lowRating).toBeLessThan(0.28);
  });

  it('tracks meanCorrectRtMs, maxStreak, accuracy, pause/resume, timeout, and adaptive rounds in the reducer', () => {
    let state = createInitialBearingDriftState();
    state = bearingDriftReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = bearingDriftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-compass-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'adaptive-compass-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    expect(state.staircase.level).toBe(2);

    // Pause freezes remaining time; resume shifts deadline cleanly.
    state = bearingDriftReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    const frozenRemaining = state.roundRemainingMs;
    expect(frozenRemaining).toBe(state.rounds[0].timeLimitMs - 2000);

    state = bearingDriftReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + frozenRemaining);

    // 2 consecutive correct answers step staircase from 2 -> 3.
    const r0 = state.rounds[0];
    state = bearingDriftReducer(state, {
      type: 'answer',
      heading: r0.targetHeading,
      nowMs: 9500,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.correctReactionTimesMs).toEqual([2500]);

    state = bearingDriftReducer(state, { type: 'advance-round', nowMs: 10100 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    const r1 = state.rounds[1];
    state = bearingDriftReducer(state, {
      type: 'answer',
      heading: r1.targetHeading,
      nowMs: 11600,
    });
    expect(state.staircase.level).toBe(3);
    expect(state.stats.maxStreak).toBe(2);
    expect(state.stats.correctReactionTimesMs).toEqual([2500, 1500]);

    state = bearingDriftReducer(state, { type: 'advance-round', nowMs: 12200 });
    expect(state.roundIndex).toBe(2);
    expect(state.adaptiveLevelsHistory).toEqual([2, 2, 3]);
    expect(state.rounds[2]).toEqual(
      generateAdaptiveBearingDriftRound(
        'adaptive-compass-seed',
        2,
        3,
        [r0, r1] as BearingDriftRound[],
      ),
    );

    // Wrong answer does not pollute correctReactionTimesMs and steps staircase down.
    const r2 = state.rounds[2];
    state = bearingDriftReducer(state, {
      type: 'answer',
      heading: wrongHeadingFor(r2.targetHeading),
      nowMs: 15200,
    });
    expect(state.lastFeedback?.kind).toBe('wrong');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.maxStreak).toBe(2);
    expect(state.stats.correctReactionTimesMs).toEqual([2500, 1500]);

    const midSummary = computeSessionSummary(state.stats, state.config);
    expect(midSummary.meanCorrectRtMs).toBe(2000);
    expect(midSummary.maxStreak).toBe(2);
    expect(midSummary.accuracy).toBeCloseTo(2 / 3, 5);
    expect(midSummary.accuracy).toBeGreaterThanOrEqual(0);
    expect(midSummary.accuracy).toBeLessThanOrEqual(1);

    // Advance and trigger timeout -> steps staircase from 2 -> 1.
    state = bearingDriftReducer(state, { type: 'advance-round', nowMs: 16200 });
    state = bearingDriftReducer(state, { type: 'round-timeout', nowMs: 30000 });
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(1);
    expect(state.stats.timeoutCount).toBe(1);

    // Force-complete win transitions directly to results with max tier rating.
    state = bearingDriftReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.config.challengeRating).toBe(0.94);
  });
});
