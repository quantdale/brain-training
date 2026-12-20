/**
 * Quest Home shuffle (reroll) failure & workout-load recovery (`BrioTodayScreen`).
 *
 * Verifies:
 * - A rejected free shuffle surfaces a danger toast (`Couldn't shuffle daily quest`),
 *   resets the in-flight guard so the control stays retryable, and leaves the
 *   loaded quest stages intact.
 * - A paid shuffle arms with a two-step confirmation (`Shuffle · N` -> `Tap to spend N`)
 *   before reaching the DB transaction, and surfaces a failure toast without
 *   leaving the button wedged.
 * - A failed daily workout load surfaces `Retry Daily Quest`, keeps `home-hero-cta`
 *   disabled, and recovers cleanly when retried.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  fireEvent,
  renderRouter,
  screen,
  waitFor,
} from 'expo-router/testing-library';

import HomeScreen from '@/app/(tabs)/index';
import { ToastHost, resetToastQueueForTests } from '@/components/ui';
import type { AppDatabase, WorkoutInstance } from '@/db';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions } from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';
import { allowDbDataLoadLogs, expectConsoleNoise } from '@/test-utils';

const mockDbState: {
  db: AppDatabase | null;
  applyRerollCalls: number;
  paidTransactionCalls: number;
  loadFails: boolean;
  rerollAttempt: number;
  balance: number;
} = {
  db: null,
  applyRerollCalls: 0,
  paidTransactionCalls: 0,
  loadFails: false,
  rerollAttempt: 0,
  balance: 0,
};

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

jest.mock('@/progression', () => {
  const actual = jest.requireActual('@/progression') as Record<string, unknown>;
  return {
    ...actual,
    refreshProgression: jest.fn(async () => ({
      sessions: [],
      lifetime: { sessionCount: 0, totalXp: 0 },
    })),
  };
});

function makeDailyWorkout(): WorkoutInstance {
  return {
    date: '2026-09-14',
    gameIds: ['memory'],
    status: 'active',
    currentIndex: 0,
    rerollAttempt: mockDbState.rerollAttempt,
    seedVersion: 3,
    createdAt: 0,
    updatedAt: 0,
    skippedIndices: [],
  };
}

function makeFakeDb(): AppDatabase {
  return {
    transaction: async () => {
      mockDbState.paidTransactionCalls += 1;
      throw new Error('paid reroll boom');
    },
    ratings: { getRatings: async () => [] },
    sessions: {
      listRecent: async () => [],
      getCount: async () => 0,
      getGameIdCounts: async () => ({}),
      getDailySessionCounts: async () => [],
      getTotalXp: async () => 0,
      getDistinctActivityDates: async () => [],
      getAggregates: async () => [],
      listSummaries: async () => [],
      countSessions: async () => 0,
      listLightweight: async () => [],
    },
    ledger: {
      getBalance: async () => mockDbState.balance,
      getByOperation: async () => null,
    },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: { listProgressForQuest: async () => [] },
    workouts: {
      reconcile: async () => {
        if (mockDbState.loadFails) {
          throw new Error('workout load boom');
        }
        return makeDailyWorkout();
      },
      getOrCreate: async () => {
        if (mockDbState.loadFails) {
          throw new Error('workout load boom');
        }
        return makeDailyWorkout();
      },
      getByDate: async () => makeDailyWorkout(),
      applyReroll: async () => {
        mockDbState.applyRerollCalls += 1;
        throw new Error('reroll boom');
      },
      reconcileActiveInstances: async () => undefined,
      listHistory: async () => [],
      listRecentSummaries: async () => [],
    },
  } as unknown as AppDatabase;
}

async function renderHome(options?: { rerollAttempt?: number; balance?: number }) {
  mockDbState.applyRerollCalls = 0;
  mockDbState.paidTransactionCalls = 0;
  mockDbState.loadFails = false;
  mockDbState.rerollAttempt = options?.rerollAttempt ?? 0;
  mockDbState.balance = options?.balance ?? 0;
  mockDbState.db = makeFakeDb();

  await renderRouter(
    {
      index: () => (
        <>
          <ToastHost />
          <HomeScreen />
        </>
      ),
    },
    { initialUrl: '/' },
  );
  jest.useRealTimers();
  await screen.findByTestId('home-reroll-button', {}, { timeout: 10_000 });
}

beforeEach(() => {
  registerGameDefinitions(generatedRegistry);
  resetProgressionFocusSyncForTests();
  resetToastQueueForTests();
  allowDbDataLoadLogs();
});

describe('home workout reroll failure path', () => {
  it('surfaces a failed free shuffle via toast, keeps the control retryable, and leaves the plan intact', async () => {
    await renderHome();

    const shuffle = screen.getByTestId('home-reroll-button');
    expect(shuffle).toHaveTextContent('Shuffle');

    await fireEvent.press(shuffle);
    await waitFor(() => expect(mockDbState.applyRerollCalls).toBe(1));
    const toast = await screen.findByTestId('toast', {}, { timeout: 5_000 });
    expect(toast).toHaveTextContent("Couldn't shuffle daily quest");

    // Retryable: the `finally` guard cleared `rerolling`, so a second tap
    // reaches `applyReroll` again.
    await fireEvent.press(screen.getByTestId('home-reroll-button'));
    await waitFor(() => expect(mockDbState.applyRerollCalls).toBe(2));

    // The failed shuffle never cleared the plan stops or disabled the hero CTA.
    expect(screen.getByTestId('brio-workout-stop-0')).toBeOnTheScreen();
    expect(screen.getByTestId('home-hero-cta')).toBeEnabled();
  });

  it('requires two-step confirmation for paid shuffles and recovers cleanly when the write rejects', async () => {
    await renderHome({ rerollAttempt: 1, balance: 500 });

    const shuffle = screen.getByTestId('home-reroll-button');
    expect(shuffle).toHaveTextContent(/Shuffle · \d+/);

    // First tap arms paid confirmation without invoking the transaction.
    await fireEvent.press(shuffle);
    expect(mockDbState.paidTransactionCalls).toBe(0);
    expect(screen.getByTestId('home-reroll-button')).toHaveTextContent(/Tap to spend \d+/);

    // Second tap executes the paid reroll, surfaces the danger toast on failure,
    // and disarms back to the idle paid label.
    await fireEvent.press(screen.getByTestId('home-reroll-button'));
    await waitFor(() => expect(mockDbState.paidTransactionCalls).toBe(1));
    const toast = await screen.findByTestId('toast', {}, { timeout: 5_000 });
    expect(toast).toHaveTextContent("Couldn't shuffle daily quest");
    expect(screen.getByTestId('home-reroll-button')).toHaveTextContent(/Shuffle · \d+/);
  });

  it('surfaces Retry Daily Quest on a failed workout load and recovers on retry', async () => {
    mockDbState.loadFails = true;
    mockDbState.rerollAttempt = 0;
    mockDbState.balance = 0;
    mockDbState.db = makeFakeDb();

    await expectConsoleNoise(
      /\[workout\] load failed/,
      async () => {
        await renderRouter(
          {
            index: () => (
              <>
                <ToastHost />
                <HomeScreen />
              </>
            ),
          },
          { initialUrl: '/' },
        );
        jest.useRealTimers();
        await screen.findByText('Retry Daily Quest', {}, { timeout: 10_000 });
      },
      { max: 2 },
    );

    expect(screen.queryByTestId('brio-workout-stop-0')).toBeNull();
    expect(screen.getByTestId('home-hero-cta')).toBeDisabled();

    // Recovery: clearing the injected failure and pressing Retry Daily Quest
    // restores the workout stages and re-enables the hero CTA.
    mockDbState.loadFails = false;
    await fireEvent.press(screen.getByText('Retry Daily Quest'));

    expect(await screen.findByTestId('brio-workout-stop-0', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('home-reroll-button')).toBeOnTheScreen();
    expect(screen.getByTestId('home-hero-cta')).toBeEnabled();
    expect(screen.queryByText('Retry Daily Quest')).toBeNull();
  });
});
