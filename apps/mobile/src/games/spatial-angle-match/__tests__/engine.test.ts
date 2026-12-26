import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ANGLE_MATCH_ADAPTIVE_LEVELS,
  ANGLE_MATCH_ADAPTIVE_START_LEVEL,
  CARDINAL_ANGLES,
  CHOICE_INDICES,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  MAX_ANGLE_DEG,
  MIN_ANGLE_DEG,
  SCORING_VERSION,
  buildAngleMatchRound,
  circularDistanceDeg,
  compassWedgeReducer,
  computeAngleMatchAdaptiveChallengeRating,
  computeWedgeGeometry,
  createAngleMatchStaircase,
  createInitialCompassWedgeState,
  difficultyConfigFor,
  generateAdaptiveAngleMatchRound,
  generateAngleMatchSession,
  normalizeDeg,
  polarToCartesian,
  stepAngleMatchAdaptiveStaircase,
  type AngleMatchRound,
  type ChoiceIndex,
} from '../engine';
import { versionToNumber } from '../versions';

function wrongChoiceIndexFor(correctIndex: ChoiceIndex): ChoiceIndex {
  return CHOICE_INDICES.find((idx) => idx !== correctIndex) ?? 0;
}

describe('spatial-angle-match engine: SVG polar geometry & round validation', () => {
  it('computes exact polar coordinates, circular distances, and astrolabe SVG paths', () => {
    expect(normalizeDeg(0)).toBe(0);
    expect(normalizeDeg(360)).toBe(0);
    expect(normalizeDeg(-30)).toBe(330);
    expect(normalizeDeg(725)).toBe(5);

    expect(circularDistanceDeg(10, 350)).toBe(20);
    expect(circularDistanceDeg(45, 225)).toBe(180);
    expect(circularDistanceDeg(90, 90)).toBe(0);

    // 0° points East (+X), 90° points North (-Y in SVG).
    expect(polarToCartesian(100, 100, 50, 0)).toEqual({ x: 150, y: 100 });
    expect(polarToCartesian(100, 100, 50, 90)).toEqual({ x: 100, y: 50 });
    expect(polarToCartesian(100, 100, 50, 180)).toEqual({ x: 50, y: 100 });

    const rightAngle = computeWedgeGeometry({
      cx: 100,
      cy: 100,
      rayRadius: 80,
      arcRadius: 40,
      labelRadius: 60,
      startDeg: 0,
      angleDeg: 90,
    });
    expect(rightAngle.startPoint).toEqual({ x: 180, y: 100 });
    expect(rightAngle.endPoint).toEqual({ x: 100, y: 20 });
    expect(rightAngle.midDeg).toBe(45);
    expect(rightAngle.bisectorPoint.x).toBeGreaterThan(100);
    expect(rightAngle.bisectorPoint.y).toBeLessThan(100);
    expect(rightAngle.sectorPath).toContain('M 100 100 L 180 100 A 80 80 0 0 0 100 20 Z');
    expect(rightAngle.arcPath).toContain('M 140 100 A 40 40 0 0 0 100 60');
  });

  it('validates explicit round construction and rejects invalid gaps or duplicate targets', () => {
    const valid = buildAngleMatchRound({
      index: 0,
      mode: 'measure',
      targetAngleDeg: 90,
      targetStartDeg: 35,
      optionAngles: [45, 90, 120, 150],
      minGapDeg: 30,
      timeLimitMs: 11000,
    });
    expect(valid.correctIndex).toBe(1);
    expect(valid.options[1].isCorrect).toBe(true);
    expect(valid.options.filter((o) => o.isCorrect)).toHaveLength(1);

    expect(() =>
      buildAngleMatchRound({
        index: 0,
        mode: 'measure',
        targetAngleDeg: 90,
        targetStartDeg: 0,
        optionAngles: [30, 60, 120, 150],
        minGapDeg: 30,
        timeLimitMs: 11000,
      }),
    ).toThrow(/missing from options/);

    expect(() =>
      buildAngleMatchRound({
        index: 0,
        mode: 'measure',
        targetAngleDeg: 90,
        targetStartDeg: 0,
        optionAngles: [60, 90, 90, 150],
        minGapDeg: 25,
        timeLimitMs: 11000,
      }),
    ).toThrow(/Duplicate correct angle/);

    expect(() =>
      buildAngleMatchRound({
        index: 0,
        mode: 'match-wedge',
        targetAngleDeg: 90,
        targetStartDeg: 0,
        optionAngles: [80, 90, 120, 150],
        minGapDeg: 15,
        timeLimitMs: 10000,
      }),
    ).toThrow(/violate minGapDeg/);
  });
});

describe('spatial-angle-match engine: difficulties, determinism, and adaptive staircase', () => {
  it('exposes canonical provenance metadata and all 5 difficulty configurations', () => {
    expect(GAME_ID).toBe('spatial-angle-match');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 10,
      normal: 12,
      hard: 14,
      expert: 16,
      adaptive: 12,
    };

    for (const [level, rounds] of Object.entries(expectedRounds) as [DifficultyLevel, number][]) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.level).toBe(level);
      expect(cfg.rounds).toBe(rounds);
      expect(cfg.challengeRating).toBeGreaterThan(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }

    expect(difficultyConfigFor('easy').minGapDeg).toBe(30);
    expect(difficultyConfigFor('expert').minGapDeg).toBe(12);
  });

  it('generates deterministic seeded sessions with visually separable distractors and distinct rotations', () => {
    const a = generateAngleMatchSession('astrolabe-seed-1', 'hard');
    const b = generateAngleMatchSession('astrolabe-seed-1', 'hard');
    const c = generateAngleMatchSession('astrolabe-seed-2', 'hard');

    expect(a.rounds).toEqual(b.rounds);
    expect(a.rounds).not.toEqual(c.rounds);
    expect(a.rounds).toHaveLength(14);

    for (const level of ['easy', 'normal', 'hard', 'expert'] as const) {
      const session = generateAngleMatchSession(`verify-${level}`, level);
      for (const round of session.rounds) {
        expect(round.options).toHaveLength(4);
        expect(round.targetAngleDeg).toBeGreaterThanOrEqual(MIN_ANGLE_DEG);
        expect(round.targetAngleDeg).toBeLessThanOrEqual(MAX_ANGLE_DEG);

        const correctOptions = round.options.filter((o) => o.isCorrect);
        expect(correctOptions).toHaveLength(1);
        expect(round.options[round.correctIndex].angleDeg).toBe(round.targetAngleDeg);

        // Pairwise angle separation >= minGapDeg and within bounds.
        for (let i = 0; i < 4; i += 1) {
          expect(round.options[i].angleDeg).toBeGreaterThanOrEqual(MIN_ANGLE_DEG);
          expect(round.options[i].angleDeg).toBeLessThanOrEqual(MAX_ANGLE_DEG);
          for (let j = i + 1; j < 4; j += 1) {
            expect(Math.abs(round.options[i].angleDeg - round.options[j].angleDeg)).toBeGreaterThanOrEqual(
              round.minGapDeg,
            );
          }
        }

        // In 'match-wedge' mode, every option wedge is distinctly rotated away from the reference
        // and from the other 3 option wedges.
        if (round.mode === 'match-wedge') {
          for (let i = 0; i < 4; i += 1) {
            expect(
              circularDistanceDeg(round.options[i].startDeg, round.targetStartDeg),
            ).toBeGreaterThanOrEqual(45);
            for (let j = i + 1; j < 4; j += 1) {
              expect(
                circularDistanceDeg(round.options[i].startDeg, round.options[j].startDeg),
              ).toBeGreaterThanOrEqual(45);
            }
          }
        }
      }
    }
  });

  it('implements all 7 adaptive levels (0..6) with exact level-0 horizontal baseline and level-6 12° gap', () => {
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(ANGLE_MATCH_ADAPTIVE_START_LEVEL).toBe(2);

    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[0].minGapDeg).toBe(30);
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[0].roundTimeMs).toBe(11000);
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.16);
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[0].rotateTarget).toBe(false);

    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[6].minGapDeg).toBe(12);
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[6].roundTimeMs).toBe(8200);
    expect(ANGLE_MATCH_ADAPTIVE_LEVELS[6].challengeRating).toBe(1.0);

    // Level 0 produces only horizontal-baseline cardinal 'measure' rounds.
    for (let i = 0; i < 6; i += 1) {
      const r0 = generateAdaptiveAngleMatchRound('lvl0-seed', i, 0, []);
      expect(r0.mode).toBe('measure');
      expect(r0.targetStartDeg).toBe(0);
      expect(CARDINAL_ANGLES).toContain(r0.targetAngleDeg);
      expect(r0.minGapDeg).toBe(30);
    }

    // Level 1 produces 'measure' rounds with cardinal angles and arbitrary rotations.
    const l1Starts = new Set<number>();
    for (let i = 0; i < 10; i += 1) {
      const r1 = generateAdaptiveAngleMatchRound('lvl1-seed', i, 1, []);
      expect(r1.mode).toBe('measure');
      expect(CARDINAL_ANGLES).toContain(r1.targetAngleDeg);
      expect(r1.minGapDeg).toBe(25);
      l1Starts.add(r1.targetStartDeg);
    }
    expect(l1Starts.size).toBeGreaterThan(1);

    // Level 5 is mostly 'match-wedge'.
    let matchCount = 0;
    for (let i = 0; i < 20; i += 1) {
      const r5 = generateAdaptiveAngleMatchRound('lvl5-seed', i, 5, []);
      if (r5.mode === 'match-wedge') matchCount += 1;
      expect(r5.minGapDeg).toBe(15);
    }
    expect(matchCount).toBeGreaterThanOrEqual(11);

    // Staircase 2-up/1-down dynamics via @/sdk/adaptive.
    let sc = createAngleMatchStaircase();
    expect(sc.level).toBe(2);

    sc = stepAngleMatchAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    sc = stepAngleMatchAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    sc = stepAngleMatchAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    sc = stepAngleMatchAdaptiveStaircase(sc, false);
    sc = stepAngleMatchAdaptiveStaircase(sc, false);
    sc = stepAngleMatchAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    for (let i = 0; i < 12; i += 1) {
      sc = stepAngleMatchAdaptiveStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeAngleMatchAdaptiveChallengeRating(
      6,
      [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6],
    );
    const lowRating = computeAngleMatchAdaptiveChallengeRating(
      0,
      [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    );
    expect(highRating).toBeGreaterThan(0.85);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('advances adaptive rounds through the pure reducer and handles pause/resume & timeout', () => {
    let state = createInitialCompassWedgeState();
    state = compassWedgeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = compassWedgeReducer(state, {
      type: 'start-session',
      sessionId: 'sess-angle-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'adaptive-angle-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    expect(state.staircase.level).toBe(2);

    // Pause freezes remaining time; resume shifts deadline without losing time.
    state = compassWedgeReducer(state, { type: 'pause', nowMs: 3000 });
    expect(state.paused).toBe(true);
    const frozenRemaining = state.roundRemainingMs;
    expect(frozenRemaining).toBe(state.rounds[0].timeLimitMs - 2000);

    state = compassWedgeReducer(state, { type: 'resume', nowMs: 9000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9000 + frozenRemaining);

    // 2 consecutive corrects step staircase up from level 2 to level 3.
    const r0 = state.rounds[0];
    state = compassWedgeReducer(state, {
      type: 'answer',
      choiceIndex: r0.correctIndex,
      nowMs: 9600,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.lastFeedback?.targetAngleDeg).toBe(r0.targetAngleDeg);
    expect(state.staircase.level).toBe(2);

    state = compassWedgeReducer(state, { type: 'advance-round', nowMs: 10100 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    const r1 = state.rounds[1];
    state = compassWedgeReducer(state, {
      type: 'answer',
      choiceIndex: r1.correctIndex,
      nowMs: 11200,
    });
    expect(state.staircase.level).toBe(3);

    state = compassWedgeReducer(state, { type: 'advance-round', nowMs: 11700 });
    expect(state.roundIndex).toBe(2);
    expect(state.adaptiveLevelsHistory).toEqual([2, 2, 3]);
    expect(state.rounds[2]).toEqual(
      generateAdaptiveAngleMatchRound('adaptive-angle-seed', 2, 3, [r0, r1] as AngleMatchRound[]),
    );

    // Timeout steps staircase down from 3 to 2.
    state = compassWedgeReducer(state, { type: 'round-timeout', nowMs: 30000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(2);
    expect(state.stats.timeoutCount).toBe(1);

    // Force-complete win transitions directly to results.
    state = compassWedgeReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.config.challengeRating).toBe(1);

    expect(wrongChoiceIndexFor(0)).toBe(1);
  });
});
