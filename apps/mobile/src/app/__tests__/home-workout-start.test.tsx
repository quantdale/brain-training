/**
 * Quest Home daily workout launch & quick portal navigation (`BrioTodayScreen`).
 *
 * Exercises the real `HomeScreen` (`/(tabs)/index`) with `@/db` mocked to verify:
 * - Quest HUD, 7-day cadence strip, Daily Quest map, and hero CTA routing to `/workout/[key]`
 * - Stage stop medallion launch to `/workout/[key]`
 * - In-progress (`Play Stage N`) and completed (`Done for today`) CTA state transitions
 * - Disabled CTA guard while the daily workout instance is still loading
 * - Quick Portals routing (`60s Blitz Arena` -> `/(tabs)/flow`, Daily Pick -> `/game/[id]`)
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import HomeScreen from '@/app/(tabs)/index';
import { ToastHost, resetToastQueueForTests } from '@/components/ui';
import type { AppDatabase, WorkoutInstance } from '@/db';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions } from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';

const PLAN_GAMES = generatedRegistry.slice(0, 4);

const mockDbState: {
  db: AppDatabase | null;
} = { db: null };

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

function makeDailyWorkout(overrides: Partial<WorkoutInstance> = {}): WorkoutInstance {
  return {
    date: '2026-10-15',
    gameIds: [PLAN_GAMES[0].id],
    status: 'active',
    currentIndex: 0,
    rerollAttempt: 0,
    seedVersion: 3,
    createdAt: 0,
    updatedAt: 0,
    skippedIndices: [],
    ...overrides,
  };
}

function makeFakeDb(
  workout: WorkoutInstance | 'pending' = makeDailyWorkout(),
): AppDatabase {
  let currentWorkout: WorkoutInstance | 'pending' = workout;
  const resolveWorkout = () =>
    currentWorkout === 'pending'
      ? new Promise<WorkoutInstance | null>(() => undefined)
      : Promise.resolve(currentWorkout);

  return {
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
      getMasteryInputs: async () => [],
      countSessions: async () => 0,
    },
    ledger: { getBalance: async () => 0 },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    profile: {
      get: async () => ({ settings: {} }),
      update: async () => undefined,
    },
    achievements: { listUnlocks: async () => [] },
    quests: { listProgressForQuest: async () => [] },
    workouts: {
      reconcile: async () => resolveWorkout(),
      getOrCreate: async () => {
        const resolved = await resolveWorkout();
        return resolved ?? makeDailyWorkout();
      },
      getByDate: async () => resolveWorkout(),
      applyReroll: async (_date: string, newGameIds: string[], newAttempt: number) => {
        const base =
          currentWorkout === 'pending' ? makeDailyWorkout() : currentWorkout;
        currentWorkout = {
          ...base,
          gameIds: newGameIds,
          rerollAttempt: newAttempt,
        };
        return currentWorkout;
      },
      reconcileActiveInstances: async () => undefined,
      listHistory: async () => [],
      listRecentSummaries: async () => [],
    },
  } as unknown as AppDatabase;
}

async function renderHome(workout: WorkoutInstance | 'pending' = makeDailyWorkout()) {
  mockDbState.db = makeFakeDb(workout);

  function WorkoutRunnerStub() {
    const { key, difficulty } = useLocalSearchParams<{ key?: string; difficulty?: string }>();
    return (
      <Text testID="workout-runner-route">{`${String(key ?? '')}|${String(difficulty ?? '')}`}</Text>
    );
  }

  function BlitzStub() {
    return <Text testID="blitz-tab-route">blitz</Text>;
  }

  function GameStub() {
    const { id, difficulty } = useLocalSearchParams<{ id?: string; difficulty?: string }>();
    return (
      <Text testID="spotlight-game-route">{`${String(id ?? '')}|${String(difficulty ?? '')}`}</Text>
    );
  }

  await renderRouter(
    {
      index: () => (
        <>
          <ToastHost />
          <HomeScreen />
        </>
      ),
      'workout/[key]': WorkoutRunnerStub,
      '(tabs)/flow': BlitzStub,
      'game/[id]': GameStub,
    },
    { initialUrl: '/' },
  );
  jest.useRealTimers();
  await screen.findByTestId('home-hero-cta', {}, { timeout: 10_000 });
}

beforeEach(() => {
  registerGameDefinitions(generatedRegistry);
  resetProgressionFocusSyncForTests();
  resetToastQueueForTests();
});

describe('Quest home workout launch and portals', () => {
  it('renders the Quest header, 7-day cadence strip, Daily Quest count, and launches /workout/[key]', async () => {
    await renderHome();

    expect(screen.getByText('Brain Training')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-streak-strip')).toBeOnTheScreen();
    expect(within(screen.getByTestId('brio-daily-workout-card')).getByText('0 of 1 complete')).toBeOnTheScreen();

    const cta = screen.getByTestId('home-hero-cta');
    expect(within(cta).getByText('Begin Daily Quest')).toBeOnTheScreen();
    expect(within(cta).getByText(PLAN_GAMES[0].name)).toBeOnTheScreen();
    expect(cta).toBeEnabled();

    await fireEvent.press(cta);
    expect(await screen.findByTestId('workout-runner-route')).toHaveTextContent(
      '2026-10-15|adaptive',
    );
  });

  it('launches /workout/[key] with adaptive difficulty when tapping a biome island stage stop', async () => {
    await renderHome(
      makeDailyWorkout({
        date: '2026-10-16',
        gameIds: PLAN_GAMES.map((g) => g.id),
      }),
    );

    const firstStop = await screen.findByTestId('brio-workout-stop-0');
    await fireEvent.press(firstStop);
    expect(await screen.findByTestId('workout-runner-route')).toHaveTextContent(
      '2026-10-16|adaptive',
    );
  });

  it('exposes the Quick (2) · Classic (4) toggle when unstarted and hides it once in progress', async () => {
    await renderHome(
      makeDailyWorkout({
        gameIds: PLAN_GAMES.map((g) => g.id),
        currentIndex: 0,
        status: 'active',
      }),
    );

    expect(await screen.findByTestId('home-ritual-length-toggle')).toBeOnTheScreen();
    expect(screen.getByTestId('home-ritual-length-short')).toHaveTextContent('Quick (2)');
    expect(screen.getByTestId('home-ritual-length-standard')).toHaveTextContent('Classic (4)');

    await fireEvent.press(screen.getByTestId('home-ritual-length-short'));
    expect(
      await within(screen.getByTestId('brio-daily-workout-card')).findByText('0 of 2 complete'),
    ).toBeOnTheScreen();

    await screen.unmount();

    await renderHome(
      makeDailyWorkout({
        gameIds: PLAN_GAMES.map((g) => g.id),
        currentIndex: 1,
        status: 'active',
      }),
    );
    expect(screen.queryByTestId('home-ritual-length-toggle')).toBeNull();
  });

  it('reflects mid-workout progress and completed state in the hero CTA', async () => {
    await renderHome(
      makeDailyWorkout({
        gameIds: PLAN_GAMES.map((g) => g.id),
        currentIndex: 1,
        status: 'active',
      }),
    );

    expect(within(screen.getByTestId('brio-daily-workout-card')).getByText('1 of 4 complete')).toBeOnTheScreen();
    expect(within(screen.getByTestId('home-hero-cta')).getByText('Play Stage 2')).toBeOnTheScreen();
    expect(within(screen.getByTestId('home-hero-cta')).getByText(PLAN_GAMES[1].name)).toBeOnTheScreen();

    await screen.unmount();

    await renderHome(
      makeDailyWorkout({
        gameIds: PLAN_GAMES.map((g) => g.id),
        currentIndex: 4,
        status: 'completed',
      }),
    );

    expect(within(screen.getByTestId('brio-daily-workout-card')).getByText('4 of 4 complete')).toBeOnTheScreen();
    expect(within(screen.getByTestId('home-hero-cta')).getByText('Done for today')).toBeOnTheScreen();
    expect(within(screen.getByTestId('home-hero-cta')).getByText('View summary')).toBeOnTheScreen();
  });

  it('keeps the hero CTA disabled while the workout instance has not loaded yet', async () => {
    await renderHome('pending');

    const cta = screen.getByTestId('home-hero-cta');
    expect(cta).toBeDisabled();
    await fireEvent.press(cta);
    expect(screen.queryByTestId('workout-runner-route')).toBeNull();
  });

  it('routes Quick Portals to Blitz Arena and the Daily Pick game', async () => {
    await renderHome();

    await fireEvent.press(screen.getByTestId('brio-blitz-card'));
    expect(await screen.findByTestId('blitz-tab-route')).toHaveTextContent('blitz');

    await screen.unmount();

    await renderHome();
    await fireEvent.press(screen.getByTestId('brio-spotlight-card'));
    const launched = await screen.findByTestId('spotlight-game-route');
    expect(launched).toHaveTextContent(/\|adaptive$/);
  });
});
