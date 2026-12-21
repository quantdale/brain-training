/**
 * Regression test — `BrioTodayScreen` retired-leg 1-to-1 index preservation.
 *
 * When a workout's played prefix contains a retired game ID, `stops` must
 * still map `inst.gameIds` 1-to-1 via `resolveGameMetadata` so `currentIndex`,
 * `skippedIndices`, CTA game title, and completed counts never shift.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import HomeScreen from '@/app/(tabs)/index';
import { GamePreviewStage } from '@/brio/game-previews';
import type { AppDatabase, WorkoutInstance } from '@/db';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions } from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';
import { render } from '@testing-library/react-native';

const mockDbState: { db: AppDatabase | null } = { db: null };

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

const ACTIVE_GAMES = generatedRegistry.slice(0, 3);
const RETIRED_GAME_ID = 'attention-odd-one-out';

function makeInstance(overrides: Partial<WorkoutInstance> = {}): WorkoutInstance {
  return {
    date: '2026-10-18',
    gameIds: [RETIRED_GAME_ID, ACTIVE_GAMES[0].id, ACTIVE_GAMES[1].id, ACTIVE_GAMES[2].id],
    status: 'active',
    currentIndex: 1,
    rerollAttempt: 0,
    seedVersion: 1,
    createdAt: 0,
    updatedAt: 0,
    skippedIndices: [],
    ...overrides,
  };
}

function makeFakeDb(instance: WorkoutInstance): AppDatabase {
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
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: { listProgressForQuest: async () => [] },
    workouts: {
      getOrCreate: async () => instance,
      getByDate: async () => instance,
      reconcile: async () => instance,
      reconcileActiveInstances: async () => [],
      listHistory: async () => [],
      listRecentSummaries: async () => [],
    },
    favorites: { list: async () => [] },
  } as unknown as AppDatabase;
}

async function renderQuestHome(instance: WorkoutInstance) {
  mockDbState.db = makeFakeDb(instance);

  function WorkoutRunnerStub() {
    const { key } = useLocalSearchParams<{ key?: string }>();
    return <Text testID="workout-runner-route">{String(key ?? '')}</Text>;
  }

  function GameDetailStub() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    return <Text testID="game-detail-route">{String(id ?? '')}</Text>;
  }

  await renderRouter(
    {
      '/(tabs)/': HomeScreen,
      'workout/[key]': WorkoutRunnerStub,
      'game-detail/[id]': GameDetailStub,
    },
    { initialUrl: '/(tabs)/' },
  );
  jest.useRealTimers();
  await screen.findByTestId('brio-workout-stop-0', {}, { timeout: 10_000 });
}

beforeEach(() => {
  registerGameDefinitions(generatedRegistry);
  resetProgressionFocusSyncForTests();
  mockDbState.db = null;
});

describe('BrioTodayScreen — retired prefix leg index preservation', () => {
  it('preserves indices, CTA title, and completed counts when leg 0 is a retired game', async () => {
    await renderQuestHome(makeInstance({ currentIndex: 1, skippedIndices: [] }));

    const card = screen.getByTestId('brio-daily-workout-card');
    expect(within(card).getByText('1 of 4 complete')).toBeOnTheScreen();

    // Leg 0: retired game resolved via tombstone metadata, marked Cleared and non-playable.
    const stop0 = screen.getByTestId('brio-workout-stop-0');
    expect(within(stop0).getByText('Odd One Out')).toBeOnTheScreen();
    expect(within(stop0).getByText('ATTENTION')).toBeOnTheScreen();
    expect(within(stop0).getByText('Cleared')).toBeOnTheScreen();
    expect(stop0).toBeDisabled();
    await fireEvent.press(stop0);
    expect(screen.queryByTestId('game-detail-route')).toBeNull();

    // Leg 1: active current stage stays aligned with currentIndex=1 and CTA sublabel.
    const stop1 = screen.getByTestId('brio-workout-stop-1');
    expect(within(stop1).getByText(ACTIVE_GAMES[0].name)).toBeOnTheScreen();
    expect(within(stop1).getByText('NEXT')).toBeOnTheScreen();
    expect(stop1).toBeEnabled();

    const cta = screen.getByTestId('home-hero-cta');
    expect(within(cta).getByText('Play Stage 2')).toBeOnTheScreen();
    expect(within(cta).getByText(ACTIVE_GAMES[0].name)).toBeOnTheScreen();

    // Leg 2 & 3 remain at their true indices and locked.
    const stop2 = screen.getByTestId('brio-workout-stop-2');
    expect(within(stop2).getByText(ACTIVE_GAMES[1].name)).toBeOnTheScreen();
    expect(stop2).toBeDisabled();

    const stop3 = screen.getByTestId('brio-workout-stop-3');
    expect(within(stop3).getByText(ACTIVE_GAMES[2].name)).toBeOnTheScreen();
    expect(stop3).toBeDisabled();

    // Pressing leg 1 launches the workout cleanly.
    await fireEvent.press(stop1);
    expect(await screen.findByTestId('workout-runner-route')).toHaveTextContent('2026-10-18');
  });

  it('keeps skippedIndices aligned with a skipped retired leg 0 without shifting leg 1', async () => {
    await renderQuestHome(makeInstance({ currentIndex: 1, skippedIndices: [0] }));

    const card = screen.getByTestId('brio-daily-workout-card');
    expect(within(card).getByText('0 of 4 complete')).toBeOnTheScreen();

    const stop0 = screen.getByTestId('brio-workout-stop-0');
    expect(within(stop0).getByText('Odd One Out')).toBeOnTheScreen();
    expect(within(stop0).getByText('Skipped')).toBeOnTheScreen();
    expect(within(stop0).queryByText('Cleared')).toBeNull();
    expect(stop0).toBeDisabled();

    const stop1 = screen.getByTestId('brio-workout-stop-1');
    expect(within(stop1).getByText(ACTIVE_GAMES[0].name)).toBeOnTheScreen();
    expect(within(stop1).getByText('NEXT')).toBeOnTheScreen();
    expect(within(stop1).queryByText('Skipped')).toBeNull();
  });

  it('renders GamePreviewStage cleanly for all 30 active catalog games', async () => {
    expect(generatedRegistry.length).toBe(30);
    for (const game of generatedRegistry) {
      const { unmount } = await render(
        <GamePreviewStage
          gameId={game.id}
          category={game.primaryCategory}
          active={false}
          size="modal"
        />,
      );
      await unmount();
    }
  });
});
