import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import HomeScreen from '@/app/(tabs)/index';
import type { AppDatabase, GameSessionRecord } from '@/db';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions, type GameDefinition } from '@/registry/registry';
import { allowDbDataLoadLogs } from '@/test-utils';

const mockDbState: { db: AppDatabase | null; getOrCreateCalls: number } = {
  db: null,
  getOrCreateCalls: 0,
};

jest.mock('@/db', () => ({
  ...(jest.requireActual('@/db') as Record<string, unknown>),
  getDb: () => mockDbState.db,
}));

jest.mock('@/progression', () => ({
  ...(jest.requireActual('@/progression') as Record<string, unknown>),
  refreshProgression: jest.fn(async () => ({
    sessions: [],
    lifetime: { sessionCount: 0, totalXp: 0 },
  })),
}));

const FIXED_NOW_MS = new Date(2026, 9, 15, 12, 0, 0).getTime();
let nowSpy: ReturnType<typeof jest.spyOn> | null = null;

const SAMPLE_GAME: GameDefinition = {
  id: 'memory',
  name: 'Pattern Memory',
  primaryCategory: 'Memory',
  description: 'Recall lit tiles.',
  sdkVersion: '0.1.0',
  gameVersion: '1.0.0',
  generatorVersion: '1.0.0',
  contentVersion: null,
  hasTutorial: false,
};

function database(
  getTotalXp: () => Promise<number>,
  balance = 0,
  activityDates: readonly string[] = [],
  recent: readonly GameSessionRecord[] = [],
): AppDatabase {
  return {
    ratings: { getRatings: async () => [] },
    sessions: {
      listRecent: async () => [...recent],
      getCount: async () => recent.length,
      getGameIdCounts: async () =>
        recent.reduce<Record<string, number>>((acc, s) => {
          acc[s.gameId] = (acc[s.gameId] ?? 0) + 1;
          return acc;
        }, {}),
      getDailySessionCounts: async () => [],
      getTotalXp,
      getDistinctActivityDates: async () => [...activityDates],
      getAggregates: async () => [],
      listSummaries: async () => [],
      getMasteryInputs: async () => [],
      countSessions: async () => recent.length,
    },
    ledger: { getBalance: async () => balance },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: { listProgressForQuest: async () => [] },
    workouts: {
      getOrCreate: async (date: string) => {
        mockDbState.getOrCreateCalls += 1;
        return {
          date,
          gameIds: [],
          status: 'active',
          currentIndex: 0,
          rerollAttempt: 0,
          seedVersion: 3,
          createdAt: 0,
          updatedAt: 0,
          skippedIndices: [],
        };
      },
      getByDate: async () => null,
      reconcile: async () => null,
      reconcileActiveInstances: async () => [],
      listHistory: async () => [],
      listRecentSummaries: async () => [],
    },
  } as unknown as AppDatabase;
}

beforeEach(() => {
  nowSpy = jest.spyOn(Date, 'now').mockReturnValue(FIXED_NOW_MS);
  registerGameDefinitions([SAMPLE_GAME]);
  resetProgressionFocusSyncForTests();
  mockDbState.getOrCreateCalls = 0;
  allowDbDataLoadLogs();
});

afterEach(() => {
  nowSpy?.mockRestore();
  nowSpy = null;
});

describe('Home distinguishes unread progress from genuine empty progress', () => {
  it('shows loading without invented zero streak, coins, daily quest, or recent history', async () => {
    mockDbState.db = database(() => new Promise<number>(() => undefined));
    await renderRouter({ index: HomeScreen }, { initialUrl: '/' });

    expect(screen.getByTestId('home-loading')).toHaveTextContent(/Loading progress/i);
    expect(screen.queryByTestId('home-streak-card')).toBeNull();
    expect(screen.queryByTestId('home-stat-coins')).toBeNull();
    expect(screen.queryByTestId('brio-streak-strip')).toBeNull();
    expect(screen.queryByTestId('brio-daily-workout-card')).toBeNull();
    expect(screen.queryByTestId('home-hero-cta')).toBeNull();
    expect(screen.queryByText('RECENT REALMS')).toBeNull();
    // Evidence gate: do not create an unpersisted workout while the journal is unread.
    expect(mockDbState.getOrCreateCalls).toBe(0);
  });

  it('shows a recoverable unavailable state after a failed read without inventing empty history', async () => {
    mockDbState.db = database(async () => {
      throw new Error('fixture progress read failed');
    });
    await renderRouter({ index: HomeScreen }, { initialUrl: '/' });
    await waitFor(() => expect(screen.queryByTestId('home-loading')).toBeNull());

    expect(screen.getByTestId('home-error')).toHaveTextContent(/couldn't be read/i);
    expect(screen.queryByTestId('home-streak-card')).toBeNull();
    expect(screen.queryByTestId('home-stat-coins')).toBeNull();
    expect(screen.queryByTestId('brio-daily-workout-card')).toBeNull();
    expect(screen.getByTestId('home-error-action')).toBeEnabled();

    mockDbState.db = database(async () => 186, 49, ['2026-10-14', '2026-10-15']);
    await fireEvent.press(screen.getByTestId('home-error-action'));
    await waitFor(() =>
      expect(screen.getByTestId('home-stat-coins')).toHaveTextContent('49'),
    );
    expect(screen.getByTestId('home-streak-card')).toHaveTextContent('2');
    expect(screen.queryByTestId('home-error')).toBeNull();
  });

  it('still shows genuine zero progress after a successful first-use read', async () => {
    mockDbState.db = database(async () => 0);
    await renderRouter({ index: HomeScreen }, { initialUrl: '/' });
    await waitFor(() => expect(screen.queryByTestId('home-loading')).toBeNull());

    expect(screen.queryByTestId('home-error')).toBeNull();
    expect(screen.getByTestId('home-streak-card')).toHaveTextContent('0');
    expect(screen.getByTestId('home-stat-coins')).toHaveTextContent('0');
    expect(screen.getByTestId('brio-streak-strip')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-daily-workout-card')).toBeOnTheScreen();
    expect(screen.queryByText('RECENT REALMS')).toBeNull();
  });

  it('shows actual retained engagement and recent realms after a successful existing-profile read', async () => {
    const recentSession = {
      id: 'sess-1',
      gameId: 'memory',
      normalizedResult: 0.85,
      completedAt: Date.UTC(2026, 9, 15, 10, 0, 0),
    } as unknown as GameSessionRecord;
    mockDbState.db = database(async () => 186, 49, ['2026-10-15'], [recentSession]);
    await renderRouter({ index: HomeScreen }, { initialUrl: '/' });
    await waitFor(() => expect(screen.queryByTestId('home-loading')).toBeNull());

    expect(screen.getByTestId('home-streak-card')).toHaveTextContent('1');
    expect(screen.getByTestId('home-stat-coins')).toHaveTextContent('49');
    expect(screen.getByText('RECENT REALMS')).toBeOnTheScreen();
    expect(screen.getByLabelText('Play recent game Pattern Memory')).toBeOnTheScreen();
  });

  it.each([
    { activityDates: [], count: 0, label: '0 day streak' },
    { activityDates: ['2026-10-15'], count: 1, label: '1 day streak' },
    { activityDates: ['2026-10-14', '2026-10-15'], count: 2, label: '2 day streak' },
  ])(
    'keeps the $count-day streak compact visually and complete for assistive technology',
    async ({ activityDates, count, label }) => {
      mockDbState.db = database(async () => 186, 49, activityDates);
      await renderRouter({ index: HomeScreen }, { initialUrl: '/' });
      await waitFor(() => expect(screen.queryByTestId('home-loading')).toBeNull());

      const metric = screen.getByTestId('home-streak-card');
      expect(metric).toHaveTextContent(String(count));
      expect(screen.getByLabelText(label)).toBe(metric);
      expect(screen.getByTestId('home-stat-coins')).toHaveTextContent('49');
      expect(screen.getByLabelText('49 coins')).toBe(screen.getByTestId('home-stat-coins'));
    },
  );
});
