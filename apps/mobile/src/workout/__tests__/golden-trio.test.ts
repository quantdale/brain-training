import { describe, expect, it } from '@jest/globals';

import {
  GOLDEN_TRIO_GAME_IDS,
  GOLDEN_TRIO_WELCOME_PILL,
  shouldUseGoldenTrio,
} from '../golden-trio';

describe('Day-1 Golden Trio onboarding helper', () => {
  it('curates the 3 flagship Day-1 games in order', () => {
    expect(GOLDEN_TRIO_GAME_IDS).toEqual([
      'attention-flanker-arrows',
      'memory-grid-recall',
      'math-deal-hunter',
    ]);
    expect(GOLDEN_TRIO_WELCOME_PILL).toBe('100% offline · stays on your device');
  });

  it('returns true only when totalCompletedSessions is 0', () => {
    expect(shouldUseGoldenTrio(0)).toBe(true);
    expect(shouldUseGoldenTrio(1)).toBe(false);
    expect(shouldUseGoldenTrio(12)).toBe(false);
    expect(shouldUseGoldenTrio(-1)).toBe(false);
    expect(shouldUseGoldenTrio(Number.NaN)).toBe(false);
    expect(shouldUseGoldenTrio(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
