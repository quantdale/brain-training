import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import RewardsScreen from '@/app/rewards';
import type { AppDatabase } from '@/db';
import { makeDb, T0 } from '@/data-portability/__tests__/helpers';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { LONGTERM_PERIOD_KEY } from '@/quests';

let mockDb: AppDatabase;
jest.mock('@/db', () => ({ ...jest.requireActual<typeof import('@/db')>('@/db'), getDb: () => mockDb }));

afterEach(() => {
  resetProgressionFocusSyncForTests();
  jest.useRealTimers();
});

describe('reward claims that unlock lifetime XP quests', () => {
  it('shows XP Legend immediately after claiming the achievement that reaches the threshold', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(T0));
    mockDb = await makeDb();
    await mockDb.sessions.completeSession({ session: {
      id: 'xp-chain-session', gameId: 'memory', gameVersion: 1, generatorVersion: 1, scoringVersion: 1,
      seed: 1, startedAt: T0 - 2_000, completedAt: T0 - 1_000, durationMs: 1_000,
      difficulty: {}, rawResult: {}, normalizedResult: 0.5, xp: 49_990,
    } });

    await renderRouter({ rewards: RewardsScreen }, { initialUrl: '/rewards' });
    const claim = await screen.findByTestId('reward-claim-achievement-ach-first');
    expect(await mockDb.quests.listProgressForQuest('qt-xp-50000')).toEqual([
      expect.objectContaining({ period: LONGTERM_PERIOD_KEY, progress: 49_990, completedAt: null }),
    ]);
    await fireEvent.press(claim);
    // The next claimable item is first in the collapsed inbox, not necessarily
    // the quest we just earned. Open the disclosure without refocusing.
    await screen.findByTestId('reward-claim-achievement-ach-xp-5000');
    expect(await mockDb.xpAwards.getTotalAwardedXp()).toBe(50);
    await fireEvent.press(screen.getByTestId('rewards-inbox-toggle'));
    expect(await screen.findByRole('button', { name: 'Claim XP Legend' })).toBeOnTheScreen();
    expect(Date.now() - T0).toBeLessThan(5_000);
  });
});
