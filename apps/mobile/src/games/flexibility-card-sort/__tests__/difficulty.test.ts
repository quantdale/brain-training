// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { DEFAULT_CHALLENGE_RATINGS } from '@/sdk';

import {
  ADAPTIVE_PARAMS,
  FLEXIBILITY_DIFFICULTY_PARAMS,
  flexibilityParamsForLevel,
  flexibilityParamsFromProfile,
  nextSwitchEvery,
  resolveFlexibilityDifficulty,
  sessionChallengeRating,
} from '../difficulty';
import type { FlexibilityDifficultyParams } from '../types';

describe('Flexibility difficulty parameter mapping', () => {
  it('maps each fixed level to concrete alphabet/rounds/switch/notice/speed tuning', () => {
    expect(FLEXIBILITY_DIFFICULTY_PARAMS.easy).toEqual({
      numShapes: 3,
      numColors: 3,
      numCounts: 3,
      numFills: 1,
      numDimensions: 3,
      rounds: 8,
      switchEvery: 4,
      noticeMs: 2000,
      speedTargetMs: 6000,
      discoveryRate: 0,
    });
    expect(FLEXIBILITY_DIFFICULTY_PARAMS.normal).toEqual({
      numShapes: 3,
      numColors: 3,
      numCounts: 3,
      numFills: 1,
      numDimensions: 3,
      rounds: 10,
      switchEvery: 3,
      noticeMs: 1600,
      speedTargetMs: 5000,
      discoveryRate: 0.34,
    });
    expect(FLEXIBILITY_DIFFICULTY_PARAMS.hard).toEqual({
      numShapes: 4,
      numColors: 4,
      numCounts: 4,
      numFills: 3,
      numDimensions: 4,
      rounds: 12,
      switchEvery: 3,
      noticeMs: 1200,
      speedTargetMs: 4000,
      discoveryRate: 0.6,
    });
    expect(FLEXIBILITY_DIFFICULTY_PARAMS.expert).toEqual({
      numShapes: 4,
      numColors: 4,
      numCounts: 4,
      numFills: 3,
      numDimensions: 4,
      rounds: 12,
      switchEvery: 3,
      noticeMs: 900,
      speedTargetMs: 3000,
      discoveryRate: 0.75,
    });
  });

  it('enforces switchEvery >= 3 whenever discoveryRate > 0', () => {
    for (const params of [...Object.values(FLEXIBILITY_DIFFICULTY_PARAMS), ADAPTIVE_PARAMS]) {
      if (params.discoveryRate > 0) {
        expect(params.switchEvery).toBeGreaterThanOrEqual(3);
        if (params.minSwitchEvery !== undefined) {
          expect(params.minSwitchEvery).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('weights discovery stretches heavier on hard/expert than normal', () => {
    const params = FLEXIBILITY_DIFFICULTY_PARAMS;
    expect(params.easy.discoveryRate).toBe(0); // tutorial contract stays cued
    expect(params.normal.discoveryRate).toBeGreaterThan(0);
    expect(params.hard.discoveryRate).toBeGreaterThan(params.normal.discoveryRate);
    expect(params.expert.discoveryRate).toBeGreaterThan(params.hard.discoveryRate);
  });

  it('defines adaptive tuning with switch-frequency bounds', () => {
    expect(ADAPTIVE_PARAMS).toEqual({
      numShapes: 3,
      numColors: 3,
      numCounts: 3,
      numFills: 3,
      numDimensions: 4,
      rounds: 12,
      switchEvery: 4,
      noticeMs: 1200,
      speedTargetMs: 4000,
      discoveryRate: 0.5,
      minSwitchEvery: 3,
      maxSwitchEvery: 6,
    });
  });

  it('resolves levels through the SDK with the game parameters attached', () => {
    for (const level of ['easy', 'normal', 'hard', 'expert'] as const) {
      const profile = resolveFlexibilityDifficulty(level);
      expect(profile.level).toBe(level);
      expect(profile.challengeRating).toBe(DEFAULT_CHALLENGE_RATINGS[level]);
      expect(profile.parameters).toEqual(flexibilityParamsForLevel(level));
    }
    const adaptive = resolveFlexibilityDifficulty('adaptive');
    expect(adaptive.challengeRating).toBe(0.5);
    expect(adaptive.parameters).toEqual(ADAPTIVE_PARAMS);
  });

  it('returns fresh param objects (never mutates the frozen defaults)', () => {
    const a = flexibilityParamsForLevel('easy');
    const b = flexibilityParamsForLevel('easy');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a).not.toBe(FLEXIBILITY_DIFFICULTY_PARAMS.easy);
  });

  it('round-trips parameters through a resolved profile', () => {
    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const params = flexibilityParamsFromProfile(resolveFlexibilityDifficulty(level));
      expect(params).toEqual(flexibilityParamsForLevel(level));
    }
  });

  it('rejects profiles missing a required parameter', () => {
    const profile = resolveFlexibilityDifficulty('normal');
    const { noticeMs: _omitted, ...incomplete } = profile.parameters;
    expect(() => flexibilityParamsFromProfile({ ...profile, parameters: incomplete })).toThrow(
      /noticeMs/,
    );
  });
});

describe('nextSwitchEvery', () => {
  const fixed: FlexibilityDifficultyParams = FLEXIBILITY_DIFFICULTY_PARAMS.normal;
  const adaptive: FlexibilityDifficultyParams = ADAPTIVE_PARAMS;

  it('keeps fixed levels constant regardless of block accuracy', () => {
    expect(nextSwitchEvery('normal', 3, 1, fixed)).toBe(3);
    expect(nextSwitchEvery('normal', 3, 0, fixed)).toBe(3);
  });

  it('adaptive gets harder (shorter block) after a perfect block while clamping >= 3 for discovery', () => {
    expect(nextSwitchEvery('adaptive', 4, 1, adaptive)).toBe(3);
    expect(nextSwitchEvery('adaptive', 3, 1, adaptive)).toBe(3); // clamped at min >= 3
  });

  it('adaptive gets easier (longer block) after a poor block', () => {
    expect(nextSwitchEvery('adaptive', 4, 0.5, adaptive)).toBe(5);
    expect(nextSwitchEvery('adaptive', 4, 0, adaptive)).toBe(5);
    expect(nextSwitchEvery('adaptive', 6, 0.5, adaptive)).toBe(6); // clamped at max
  });

  it('adaptive holds when the block was mixed', () => {
    expect(nextSwitchEvery('adaptive', 4, 0.75, adaptive)).toBe(4);
  });
});

describe('sessionChallengeRating', () => {
  it('reports the SDK default rating for fixed levels', () => {
    const profile = resolveFlexibilityDifficulty('hard');
    expect(sessionChallengeRating('hard', profile, 3)).toBe(profile.challengeRating);
  });

  it('maps the adaptive final switch frequency linearly into [0, 1]', () => {
    const profile = resolveFlexibilityDifficulty('adaptive');
    // Fewer rounds per block = harder = higher rating ([3, 6] → 3=1, 4.5=0.5, 6=0).
    expect(sessionChallengeRating('adaptive', profile, 3)).toBe(1);
    expect(sessionChallengeRating('adaptive', profile, 4.5)).toBe(0.5);
    expect(sessionChallengeRating('adaptive', profile, 6)).toBe(0);
  });
});
