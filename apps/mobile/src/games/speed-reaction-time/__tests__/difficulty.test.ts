// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { DEFAULT_CHALLENGE_RATINGS } from '@/sdk';

import {
  ADAPTIVE_PARAMS,
  DEFAULT_NO_GO_PROBABILITY,
  SPEED_DIFFICULTY_PARAMS,
  nextDelayMinMs,
  resolveSpeedDifficulty,
  sessionChallengeRating,
  speedParamsForLevel,
  speedParamsFromProfile,
} from '../difficulty';
import type { SpeedDifficultyParams } from '../types';

describe('Speed difficulty parameter mapping', () => {
  it('maps each fixed level to concrete rounds/delay/threshold tuning', () => {
    expect(SPEED_DIFFICULTY_PARAMS.easy).toEqual({
      rounds: 8,
      minDelayMs: 1200,
      maxDelayMs: 3500,
      falseStartBudget: 2,
      targetMs: 450,
      passMs: 700,
      failMs: 900,
      timeoutMs: 2500,
      noGoProbability: 0,
    });
    expect(SPEED_DIFFICULTY_PARAMS.normal).toEqual({
      rounds: 10,
      minDelayMs: 1000,
      maxDelayMs: 3000,
      falseStartBudget: 1,
      targetMs: 400,
      passMs: 600,
      failMs: 800,
      timeoutMs: 2200,
      noGoProbability: 0.15,
    });
    expect(SPEED_DIFFICULTY_PARAMS.hard).toEqual({
      rounds: 12,
      minDelayMs: 800,
      maxDelayMs: 2500,
      falseStartBudget: 1,
      targetMs: 350,
      passMs: 550,
      failMs: 700,
      timeoutMs: 2000,
      noGoProbability: 0.25,
    });
    expect(SPEED_DIFFICULTY_PARAMS.expert).toEqual({
      rounds: 15,
      minDelayMs: 700,
      maxDelayMs: 2000,
      falseStartBudget: 1,
      targetMs: 300,
      passMs: 500,
      failMs: 600,
      timeoutMs: 1800,
      noGoProbability: 0.35,
    });
  });

  it('raises the no-go probability with tier and keeps easy pure simple-RT', () => {
    const levels = ['easy', 'normal', 'hard', 'expert'] as const;
    expect(SPEED_DIFFICULTY_PARAMS.easy.noGoProbability).toBe(0);
    for (let i = 1; i < levels.length; i += 1) {
      expect(SPEED_DIFFICULTY_PARAMS[levels[i]].noGoProbability).toBeGreaterThan(
        SPEED_DIFFICULTY_PARAMS[levels[i - 1]].noGoProbability,
      );
    }
    expect(ADAPTIVE_PARAMS.noGoProbability).toBe(0.2);
  });

  it('defines adaptive tuning with delay bounds and step', () => {
    expect(ADAPTIVE_PARAMS).toEqual({
      rounds: 10,
      minDelayMs: 1000,
      maxDelayMs: 2500,
      falseStartBudget: 1,
      targetMs: 400,
      passMs: 600,
      failMs: 800,
      timeoutMs: 2200,
      minDelayBoundMs: 600,
      maxDelayBoundMs: 2200,
      delayStepMs: 150,
      noGoProbability: 0.2,
    });
  });

  it('resolves levels through the SDK with the game parameters attached', () => {
    for (const level of ['easy', 'normal', 'hard', 'expert'] as const) {
      const profile = resolveSpeedDifficulty(level);
      expect(profile.level).toBe(level);
      expect(profile.challengeRating).toBe(DEFAULT_CHALLENGE_RATINGS[level]);
      expect(profile.parameters).toEqual(speedParamsForLevel(level));
    }
    const adaptive = resolveSpeedDifficulty('adaptive');
    expect(adaptive.challengeRating).toBe(0.5);
    expect(adaptive.parameters).toEqual(ADAPTIVE_PARAMS);
  });

  it('returns fresh param objects (never mutates the frozen defaults)', () => {
    const a = speedParamsForLevel('normal');
    const b = speedParamsForLevel('normal');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a).not.toBe(SPEED_DIFFICULTY_PARAMS.normal);
  });

  it('round-trips parameters through a resolved profile', () => {
    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const params = speedParamsFromProfile(resolveSpeedDifficulty(level));
      expect(params).toEqual(speedParamsForLevel(level));
    }
  });

  it('rejects profiles missing a required parameter', () => {
    const profile = resolveSpeedDifficulty('normal');
    const { targetMs: _omitted, ...incomplete } = profile.parameters;
    expect(() => speedParamsFromProfile({ ...profile, parameters: incomplete })).toThrow(
      /targetMs/,
    );
  });

  it('defaults noGoProbability to 0 for profiles persisted before Go/No-Go', () => {
    const profile = resolveSpeedDifficulty('normal');
    const { noGoProbability: _legacy, ...legacyParameters } = profile.parameters;
    const params = speedParamsFromProfile({ ...profile, parameters: legacyParameters });
    expect(params.noGoProbability).toBe(DEFAULT_NO_GO_PROBABILITY);
    expect(params.noGoProbability).toBe(0);
  });
});

describe('nextDelayMinMs', () => {
  const params: SpeedDifficultyParams = {
    rounds: 10,
    minDelayMs: 1000,
    maxDelayMs: 3000,
    falseStartBudget: 1,
    targetMs: 400,
    passMs: 600,
    failMs: 800,
    timeoutMs: 2200,
    noGoProbability: 0.15,
  };

  it('keeps the constant minimum for fixed levels', () => {
    expect(nextDelayMinMs(500, true, 'normal', params)).toBe(1000);
    expect(nextDelayMinMs(2000, false, 'hard', SPEED_DIFFICULTY_PARAMS.hard)).toBe(800);
  });

  it('moves ±step for adaptive, within [minDelayBoundMs, maxDelayBoundMs]', () => {
    const adaptive: SpeedDifficultyParams = {
      ...params,
      minDelayBoundMs: 600,
      maxDelayBoundMs: 2200,
      delayStepMs: 150,
    };
    expect(nextDelayMinMs(1000, true, 'adaptive', adaptive)).toBe(850);
    expect(nextDelayMinMs(1000, false, 'adaptive', adaptive)).toBe(1150);
    expect(nextDelayMinMs(650, true, 'adaptive', adaptive)).toBe(600); // lower bound
    expect(nextDelayMinMs(2150, false, 'adaptive', adaptive)).toBe(2200); // upper bound
  });
});

describe('sessionChallengeRating', () => {
  it('reports the SDK default rating for fixed levels', () => {
    const profile = resolveSpeedDifficulty('hard');
    expect(sessionChallengeRating('hard', profile, 800)).toBe(profile.challengeRating);
  });

  it('maps adaptive finalDelayMinMs piecewise-linearly into [0, 1] around neutral 1000 ms', () => {
    const profile = resolveSpeedDifficulty('adaptive');
    // Bounds: 600 ms (hardest) → 1, 1000 ms (neutral start) → 0.5, 2200 ms (easiest) → 0.
    expect(sessionChallengeRating('adaptive', profile, 600)).toBe(1);
    expect(sessionChallengeRating('adaptive', profile, 1000)).toBe(0.5);
    expect(sessionChallengeRating('adaptive', profile, 2200)).toBe(0);
    // 1 step harder (850 ms): 0.5 + 0.5 * (150 / 400) = 0.6875.
    expect(sessionChallengeRating('adaptive', profile, 850)).toBeCloseTo(0.6875);
    // 1 step easier (1150 ms): 0.5 * ((2200 - 1150) / 1200) = 0.4375.
    expect(sessionChallengeRating('adaptive', profile, 1150)).toBeCloseTo(0.4375);
    expect(sessionChallengeRating('adaptive', profile, 400)).toBe(1); // clamps above
    expect(sessionChallengeRating('adaptive', profile, 3000)).toBe(0); // clamps below
  });

  it('falls back to profile baseline when finalDelayMinMs is null or non-finite (adaptive)', () => {
    const profile = resolveSpeedDifficulty('adaptive');
    expect(sessionChallengeRating('adaptive', profile, null)).toBe(0.5);
    expect(sessionChallengeRating('adaptive', profile, Number.NaN)).toBe(0.5);
  });
});
