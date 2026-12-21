import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { getDb, initDatabase, resetDatabaseForTests } from '@/db';
import { registerGameDefinitions } from '@/registry/registry';
import { registry } from '@/registry/registry.generated';
import {
  GOLDEN_TRIO_GAME_IDS,
  GOLDEN_TRIO_WELCOME_PILL,
  isGoldenTrioGameIds,
  shouldUseGoldenTrio,
} from '../golden-trio';
import { useWorkout } from '../use-workout';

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

  it('matches exact Golden Trio game id arrays in order', () => {
    expect(isGoldenTrioGameIds([...GOLDEN_TRIO_GAME_IDS])).toBe(true);
    expect(isGoldenTrioGameIds([...GOLDEN_TRIO_GAME_IDS].reverse())).toBe(false);
    expect(isGoldenTrioGameIds(GOLDEN_TRIO_GAME_IDS.slice(0, 2))).toBe(false);
    expect(isGoldenTrioGameIds([])).toBe(false);
  });
});

describe('useWorkout Day-1 Golden Trio seeding (no bait-and-switch)', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
    await initDatabase();
    registerGameDefinitions(registry);
  });

  it('seeds GOLDEN_TRIO_GAME_IDS on Day 1 for 0-session users and honors explicit Quick (2) and Classic (4) toggles', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    expect(result.current.instance?.gameIds).toEqual([...GOLDEN_TRIO_GAME_IDS]);

    const quick = await act(async () => result.current.setRitualLength('short'));
    expect(quick?.gameIds).toHaveLength(2);
    expect(result.current.instance?.gameIds).toHaveLength(2);

    const classic = await act(async () => result.current.setRitualLength('standard'));
    expect(classic?.gameIds).toHaveLength(4);
    expect(result.current.instance?.gameIds).toHaveLength(4);
  });

  it('transitions an unstarted Golden Trio into a 4-game V4 workout on Shuffle', async () => {
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    expect(result.current.instance?.gameIds).toEqual([...GOLDEN_TRIO_GAME_IDS]);

    const shuffled = await act(async () => result.current.reroll());
    expect(shuffled?.instance?.rerollAttempt).toBe(1);
    expect(shuffled?.instance?.gameIds).toHaveLength(4);
  });

  it('respects a pre-saved Quick (2) preference instead of seeding Golden Trio', async () => {
    await getDb().profile.update({ settings: { dailyRitualLength: 'short' } });
    const { result } = await renderHook(() =>
      useWorkout({ domainRatings: [], recentGameIds: [], balance: 0 }),
    );
    await waitFor(() => expect(result.current.loadStatus).toBe('present'));
    expect(result.current.instance?.gameIds).toHaveLength(2);
  });
});
