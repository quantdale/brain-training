// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';

import {
  MIN_BLITZ_SOLVED_FOR_REWARD,
  computeBlitzRewards,
} from '../screens/blitz-screen';

describe('Blitz Arcade reward gating (GAME-01 Zen/Pause farm guard)', () => {
  it('requires at least 3 genuine solved puzzles before awarding XP or coins', () => {
    expect(MIN_BLITZ_SOLVED_FOR_REWARD).toBe(3);

    expect(computeBlitzRewards(0, 0, 0)).toEqual({ xpEarned: 0, coinsEarned: 0 });
    expect(computeBlitzRewards(1, 150, 1)).toEqual({ xpEarned: 0, coinsEarned: 0 });
    expect(computeBlitzRewards(2, 300, 2)).toEqual({ xpEarned: 0, coinsEarned: 0 });
  });

  it('awards bounded positive XP and coins once >= 3 puzzles are solved', () => {
    const minQualified = computeBlitzRewards(3, 360, 3);
    expect(minQualified.xpEarned).toBeGreaterThanOrEqual(15);
    expect(minQualified.coinsEarned).toBeGreaterThanOrEqual(5);

    const hugeRun = computeBlitzRewards(100, 999_999, 100);
    expect(hugeRun.xpEarned).toBe(250);
    expect(hugeRun.coinsEarned).toBe(120);
  });
});
