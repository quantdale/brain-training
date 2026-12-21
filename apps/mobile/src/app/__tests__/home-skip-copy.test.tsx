/**
 * Change 073 §3/§4 — Quest Home stage-status honesty (`BrioTodayScreen`).
 *
 * A skipped stage is its own outcome and must never render as "Cleared" or
 * count toward the completed total. Tapping any stage stop on the Quest map
 * routes cleanly to `/workout/[key]` without silently mutating skipped legs
 * from Home.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import HomeScreen from '@/app/(tabs)/index';
import type { AppDatabase, WorkoutInstance } from '@/db';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions } from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';

const mockDbState: {
  db: AppDatabase | null;
  skipCalls: number[];
} = { db: null, skipCalls: [] };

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

const GAMES = generatedRegistry.slice(0, 4).map((g) => g.id);

function makeInstance(overrides: Partial<WorkoutInstance> = {}): WorkoutInstance {
  return {
    date: '2026-09-30',
    gameIds: GAMES,
    status: 'active',
    currentIndex: 1,
    rerollAttempt: 0,
    seedVersion: 1,
    createdAt: 0,
    updatedAt: 0,
    skippedIndices: [0],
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
      skipToLeg: jest.fn(async (_date: string, targetIndex: number) => {
        mockDbState.skipCalls.push(targetIndex);
        const skipped = new Set(instance.skippedIndices);
        for (let i = instance.currentIndex; i < targetIndex; i += 1) skipped.add(i);
        return {
          ...instance,
          currentIndex: targetIndex,
          skippedIndices: [...skipped].sort((a, b) => a - b),
        };
      }),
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

  await renderRouter(
    {
      '/(tabs)/': HomeScreen,
      'workout/[key]': WorkoutRunnerStub,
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
  mockDbState.skipCalls = [];
});

describe('Quest home plan copy and stage launches (073 §3/§4)', () => {
  it('excludes skipped stages from the completed count on a completed plan', async () => {
    await renderQuestHome(makeInstance({ currentIndex: 4, status: 'completed' }));

    const card = screen.getByTestId('brio-daily-workout-card');
    expect(within(card).getByText('3 of 4 complete')).toBeOnTheScreen();
    expect(within(card).queryByText('4 of 4 complete')).toBeNull();

    const skippedStop = screen.getByTestId('brio-workout-stop-0');
    expect(within(skippedStop).getByText('Skipped')).toBeOnTheScreen();
    expect(within(skippedStop).queryByText('Cleared')).toBeNull();
    expect(skippedStop.props.accessibilityLabel).toContain(', skipped');

    for (const idx of [1, 2, 3]) {
      const doneStop = screen.getByTestId(`brio-workout-stop-${idx}`);
      expect(within(doneStop).getByText('Cleared')).toBeOnTheScreen();
      expect(doneStop.props.accessibilityLabel).toContain(', completed');
    }

    expect(within(screen.getByTestId('home-hero-cta')).getByText('Done for today')).toBeOnTheScreen();
  });

  it('renders a skipped stage as Skipped, never as Cleared, on an active plan', async () => {
    await renderQuestHome(makeInstance());

    // Skipped stage 0 does not count toward completed stages.
    expect(within(screen.getByTestId('brio-daily-workout-card')).getByText('0 of 4 complete')).toBeOnTheScreen();

    const stop0 = screen.getByTestId('brio-workout-stop-0');
    expect(within(stop0).getByText('Skipped')).toBeOnTheScreen();
    expect(within(stop0).queryByText('Cleared')).toBeNull();
    expect(stop0.props.accessibilityLabel).toContain(', skipped');

    // Stage 1 is current.
    const stop1 = screen.getByTestId('brio-workout-stop-1');
    expect(within(stop1).getByText('NEXT')).toBeOnTheScreen();
    expect(stop1.props.accessibilityLabel).toContain(', play next');

    // Stage 2 is upcoming.
    const stop2 = screen.getByTestId('brio-workout-stop-2');
    expect(within(stop2).queryByText('Cleared')).toBeNull();
    expect(within(stop2).queryByText('Skipped')).toBeNull();
    expect(within(stop2).queryByText('NEXT')).toBeNull();

    expect(within(screen.getByTestId('home-hero-cta')).getByText('Play Stage 2')).toBeOnTheScreen();
  });

  it('counts completed non-skipped stages truthfully alongside the active stage', async () => {
    await renderQuestHome(makeInstance({ skippedIndices: [] }));

    expect(within(screen.getByTestId('brio-daily-workout-card')).getByText('1 of 4 complete')).toBeOnTheScreen();
    expect(within(screen.getByTestId('brio-workout-stop-0')).getByText('Cleared')).toBeOnTheScreen();
    expect(within(screen.getByTestId('brio-workout-stop-1')).getByText('NEXT')).toBeOnTheScreen();
  });

  it('routes tapping the active stage stop to /workout/[key] and disables locked future stops', async () => {
    await renderQuestHome(makeInstance({ skippedIndices: [] }));

    // Stage 2 is locked while Stage 1 is current: disabled, clear accessible label, no navigation.
    const lockedStop = screen.getByTestId('brio-workout-stop-2');
    expect(lockedStop).toBeDisabled();
    expect(lockedStop.props.accessibilityLabel).toContain(', locked');
    await fireEvent.press(lockedStop);
    expect(screen.queryByTestId('workout-runner-route')).toBeNull();
    expect(mockDbState.skipCalls).toEqual([]);

    // Stage 1 is current: launches /workout/[key] cleanly without mutating skipped legs.
    await fireEvent.press(screen.getByTestId('brio-workout-stop-1'));
    expect(await screen.findByTestId('workout-runner-route')).toHaveTextContent('2026-09-30');
    expect(mockDbState.skipCalls).toEqual([]);
  });
});
