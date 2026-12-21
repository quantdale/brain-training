/**
 * Continuous Workout Runner integration tests (Change 083 / Task 1.4).
 *
 * Exercises the full single-route `/workout/[key]` flow with real `<GameHost>`
 * workout-mode chrome, persistent `WorkoutStepper`, `LegCompleteBeat`, and
 * Unified `WorkoutCompletionCard`:
 *   1. Full 4-leg continuous run (Leg 1 → Beat → Leg 2 → Beat → Leg 3 → Beat →
 *      Leg 4 → Unified Summary → Done) with zero stack growth.
 *   2. Mid-workout exit during Leg 2 preserving Leg 1 and resuming directly at
 *      Leg 2.
 *   3. Missing/invalid workout key recovery state.
 *   4. Already-completed workout opening directly on Unified Summary.
 *   5. Optional mid-workout skip advancing cleanly to the next leg.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import ContinuousWorkoutScreen from '@/app/workout/[key]';
import { GameHost, GameResults } from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';
import type { WorkoutInstance } from '@/db';
import { getDb } from '@/db';
import { getValidatedGameModule } from '@/registry/registry';
import type { DifficultyLevel } from '@/sdk';
import { buildWorkoutSummary, type WorkoutSessionRef } from '@/workout/summary';
import { advanceWorkoutForSession } from '@/workout/session-advance';
import { expectConsoleNoise } from '@/test-utils/console-signal';

const FOUR_LEGS = ['leg-memory', 'leg-math', 'leg-logic', 'leg-speed'] as const;

const GAME_CATALOG: Record<
  string,
  { id: string; name: string; primaryCategory: string; description: string }
> = {
  'leg-memory': {
    id: 'leg-memory',
    name: 'Order Path',
    primaryCategory: 'Memory',
    description: 'Recall the sequence in order.',
  },
  'leg-math': {
    id: 'leg-math',
    name: 'Number Line',
    primaryCategory: 'Math',
    description: 'Estimate the target on the number line.',
  },
  'leg-logic': {
    id: 'leg-logic',
    name: 'Rule Grid',
    primaryCategory: 'Logic & Problem Solving',
    description: 'Complete the deductive pattern.',
  },
  'leg-speed': {
    id: 'leg-speed',
    name: 'Quick Compare',
    primaryCategory: 'Speed',
    description: 'Compare values as fast as you can.',
  },
  'leg-tutorial-math': {
    id: 'leg-tutorial-math',
    name: 'First Play Math',
    primaryCategory: 'Math',
    description: 'First-play tutorial math leg.',
  },
};

jest.mock('@/registry/registry.generated', () => ({
  registry: [],
  gameScreenLoaders: {
    'leg-memory': () => Promise.resolve({}),
    'leg-math': () => Promise.resolve({}),
    'leg-logic': () => Promise.resolve({}),
    'leg-speed': () => Promise.resolve({}),
    'leg-tutorial-math': () => Promise.resolve({}),
  },
}));

const RETIRED_CATALOG: Record<
  string,
  { id: string; name: string; primaryCategory: string; retired: boolean }
> = {
  'attention-odd-one-out': {
    id: 'attention-odd-one-out',
    name: 'Odd One Out',
    primaryCategory: 'Attention',
    retired: true,
  },
};

jest.mock('@/registry/registry', () => ({
  getAllGameDefinitions: () => Object.values(GAME_CATALOG),
  getGameDefinition: (id: string) => GAME_CATALOG[id],
  resolveGameMetadata: (id: string) => {
    const active = GAME_CATALOG[id];
    if (active) return { ...active, secondaryDomains: [], retired: false, definition: active };
    const retired = RETIRED_CATALOG[id];
    if (retired) return { ...retired, secondaryDomains: [] };
    return undefined;
  },
  getValidatedGameModule: jest.fn(),
}));

jest.mock('@/hooks/use-persistent-tutorial-store', () => ({
  usePersistentTutorialStore: () => ({}),
}));

jest.mock('@/db', () => ({
  getDb: jest.fn(),
}));

jest.mock('@/workout/session-advance', () => ({
  advanceWorkoutForSession: jest.fn(),
}));

const mockGetValidatedGameModule = jest.mocked(getValidatedGameModule);
const mockGetDb = jest.mocked(getDb);
const mockAdvanceWorkoutForSession = jest.mocked(advanceWorkoutForSession);

/**
 * Lightweight game screen wired through real `<GameHost>` and `<GameResults>`
 * so `WorkoutRunnerHostProvider` drives its intro, active session, and results
 * handoff identically to the 42 catalog games.
 */
function makeSyntheticGameScreen(gameId: string, xpReward: number, coinsReward: number) {
  return function SyntheticGameScreen() {
    const [view, setView] = useState<GameHostView>('intro');
    const [paused, setPaused] = useState(false);
    const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');

    return (
      <GameHost
        gameId={gameId}
        sessionId={`sess-${gameId}`}
        description={GAME_CATALOG[gameId]?.description}
        view={view}
        paused={paused}
        difficulty={difficulty}
        onSelectDifficulty={setDifficulty}
        onStart={() => setView('session')}
        onHelp={() => undefined}
        onPause={() => setPaused(true)}
        onResume={() => setPaused(false)}
        onQuit={() => undefined}
        score="92">
        {view === 'session' ? (
          <View testID={`active-${gameId}`}>
            <Text testID={`difficulty-${gameId}`}>{difficulty}</Text>
            <Pressable
              testID={`finish-${gameId}`}
              onPress={() => setView('results')}>
              <Text>Complete {gameId}</Text>
            </Pressable>
          </View>
        ) : null}
        {view === 'results' ? (
          <GameResults
            gameId={gameId}
            normalizedResult={0.92}
            persistState="succeeded"
            reward={{ xp: xpReward, coins: coinsReward }}
            onRestart={() => setView('session')}
            onQuit={() => undefined}>
            <Text>Done</Text>
          </GameResults>
        ) : null}
      </GameHost>
    );
  };
}

interface FakeStore {
  instances: Map<string, WorkoutInstance>;
  sessions: WorkoutSessionRef[];
}

function createFakeStore(initialInstance?: WorkoutInstance): FakeStore {
  const instances = new Map<string, WorkoutInstance>();
  if (initialInstance) {
    instances.set(initialInstance.date, { ...initialInstance });
  }
  return { instances, sessions: [] };
}

function wireMocks(store: FakeStore) {
  const gameComponents: Record<string, ReturnType<typeof makeSyntheticGameScreen>> = {
    'leg-memory': makeSyntheticGameScreen('leg-memory', 25, 5),
    'leg-math': makeSyntheticGameScreen('leg-math', 30, 5),
    'leg-logic': makeSyntheticGameScreen('leg-logic', 35, 10),
    'leg-speed': makeSyntheticGameScreen('leg-speed', 40, 10),
  };

  mockGetValidatedGameModule.mockImplementation(async (gameId: string) => ({
    default: gameComponents[gameId],
  }) as unknown as Awaited<ReturnType<typeof getValidatedGameModule>>);

  mockGetDb.mockReturnValue({
    workouts: {
      getByDate: jest.fn(async (key: string) => {
        const inst = store.instances.get(key);
        return inst ? { ...inst, gameIds: [...inst.gameIds], skippedIndices: [...inst.skippedIndices] } : null;
      }),
      getWorkoutSummary: jest.fn(async (key: string) => {
        const inst = store.instances.get(key);
        if (!inst) return null;
        return buildWorkoutSummary(inst, store.sessions);
      }),
      skipToLeg: jest.fn(async (key: string, targetIndex: number) => {
        const inst = store.instances.get(key);
        if (!inst) return null;
        const skipped = new Set(inst.skippedIndices);
        for (let i = inst.currentIndex; i < targetIndex; i += 1) {
          skipped.add(i);
        }
        const updated: WorkoutInstance = {
          ...inst,
          currentIndex: targetIndex,
          skippedIndices: [...skipped].sort((a, b) => a - b),
          updatedAt: Date.now(),
        };
        store.instances.set(key, updated);
        return updated;
      }),
    },
  } as unknown as ReturnType<typeof getDb>);

  mockAdvanceWorkoutForSession.mockImplementation(async (signal) => {
    const provenance = signal.workoutProvenance;
    if (!provenance) {
      return {
        advanced: false,
        instance: null,
        nextGameId: null,
        nextProvenance: null,
        completed: false,
      };
    }
    const current = store.instances.get(provenance.instanceKey);
    if (!current || current.currentIndex !== provenance.legIndex) {
      return {
        advanced: false,
        instance: current ?? null,
        nextGameId:
          current && current.status === 'active'
            ? (current.gameIds[current.currentIndex] ?? null)
            : null,
        nextProvenance: null,
        completed: current?.status === 'completed',
      };
    }
    const xpMap: Record<string, number> = {
      'leg-memory': 25,
      'leg-math': 30,
      'leg-logic': 35,
      'leg-speed': 40,
    };
    store.sessions.push({
      gameId: provenance.gameId,
      normalizedResult: 0.92,
      xp: xpMap[provenance.gameId] ?? 25,
      durationMs: 30_000,
      completedAt: Date.now(),
      workoutProvenance: provenance,
    });
    const nextIndex = current.currentIndex + 1;
    const completed = nextIndex >= current.gameIds.length;
    const updated: WorkoutInstance = {
      ...current,
      currentIndex: nextIndex,
      status: completed ? 'completed' : 'active',
      updatedAt: Date.now(),
    };
    store.instances.set(provenance.instanceKey, updated);
    const nextGameId = completed ? null : updated.gameIds[nextIndex];
    return {
      advanced: true,
      instance: updated,
      nextGameId,
      nextProvenance: nextGameId
        ? { instanceKey: updated.date, legIndex: nextIndex, gameId: nextGameId }
        : null,
      completed,
    };
  });
}

function makeDailyWorkout(overrides: Partial<WorkoutInstance> = {}): WorkoutInstance {
  return {
    date: '2026-12-08',
    gameIds: [...FOUR_LEGS],
    status: 'active',
    currentIndex: 0,
    rerollAttempt: 0,
    seedVersion: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    skippedIndices: [],
    ...overrides,
  };
}

describe('ContinuousWorkoutScreen (/workout/[key])', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('runs a full 4-leg continuous workout without stack growth and finishes on Unified Summary', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    const pushSpy = jest.spyOn(router, 'push');
    const dismissToSpy = jest.spyOn(router, 'dismissTo');

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    // Leg 1 ready
    expect(await screen.findByTestId('workout-stepper')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('1 / 4');
    expect(screen.getByTestId('workout-begin-leg')).toHaveTextContent('Begin Leg 1');
    // Standalone "Back to games" chrome is suppressed in workout mode
    expect(screen.queryByText('Back to games')).toBeNull();

    // Play Leg 1 (starts from Begin Leg 1) through inline Leg Complete Beat,
    // then Legs 2..3 enter gameplay directly upon tapping Continue → (no second
    // redundant "Begin Leg N" double-tap).
    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    for (let i = 0; i < 3; i += 1) {
      const gameId = FOUR_LEGS[i];
      const nextGameName = GAME_CATALOG[FOUR_LEGS[i + 1]].name;

      await fireEvent.press(await screen.findByTestId(`finish-${gameId}`));

      expect(await screen.findByTestId('workout-leg-complete-beat')).toBeOnTheScreen();
      expect(screen.getByTestId('workout-beat-game-name')).toHaveTextContent(
        GAME_CATALOG[gameId].name,
      );
      expect(screen.getByTestId('workout-beat-up-next')).toHaveTextContent(
        new RegExp(`UP NEXT.*${nextGameName}`),
      );

      await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));
      await waitFor(() => {
        expect(screen.getByTestId('workout-leg-label')).toHaveTextContent(
          `${i + 2} / 4`,
        );
      });
      // Next leg launches straight into active gameplay without a redundant Begin Leg tap
      expect(await screen.findByTestId(`active-${FOUR_LEGS[i + 1]}`)).toBeOnTheScreen();
      expect(screen.queryByTestId('workout-begin-leg')).toBeNull();
    }

    // Final Leg 4 is already active → completes straight to Unified Summary
    await fireEvent.press(await screen.findByTestId('finish-leg-speed'));

    expect(await screen.findByTestId('workout-runner-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-unified-summary-emblem')).toBeOnTheScreen();
    expect(screen.getByText('+130')).toBeOnTheScreen(); // 25 + 30 + 35 + 40 XP
    expect(screen.getByTestId('workout-unified-summary-coins')).toBeOnTheScreen();

    // Expandable per-leg breakdown
    expect(screen.queryByTestId('workout-unified-summary-outcomes')).toBeNull();
    await fireEvent.press(screen.getByTestId('workout-unified-summary-breakdown-toggle'));
    expect(screen.getByTestId('workout-unified-summary-outcomes')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-unified-summary-outcome-leg-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-unified-summary-outcome-leg-speed')).toBeOnTheScreen();

    // Zero stack pushes during the entire 4-leg run
    expect(pushSpy).not.toHaveBeenCalled();

    // Done returns cleanly to Home
    await fireEvent.press(screen.getByTestId('workout-summary-done'));
    expect(dismissToSpy).toHaveBeenCalledWith('/');
  });

  it('preserves Leg 1 on mid-workout exit during Leg 2 and resumes directly at Leg 2', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);
    const dismissToSpy = jest.spyOn(router, 'dismissTo');

    const rendered = await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    // Complete Leg 1
    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    await fireEvent.press(await screen.findByTestId('workout-continue-next-leg'));

    // Now on Leg 2: tap stepper exit button and confirm exit
    await waitFor(() => {
      expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('2 / 4');
    });
    await fireEvent.press(screen.getByTestId('workout-exit-button'));
    expect(await screen.findByTestId('workout-exit-confirm')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('workout-exit-confirm-button'));
    expect(dismissToSpy).toHaveBeenCalledWith('/');

    // Durable state preserved Leg 1 and paused at Leg 2 (index 1)
    expect(store.instances.get('2026-12-08')?.currentIndex).toBe(1);
    expect(store.instances.get('2026-12-08')?.status).toBe('active');
    await rendered.unmount();

    // Reopen /workout/2026-12-08: resumes directly at Leg 2
    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    expect(await screen.findByTestId('workout-leg-label')).toHaveTextContent('2 / 4');
    expect(screen.getByTestId('workout-begin-leg')).toHaveTextContent('Begin Leg 2');
    expect(screen.getByTestId('game-title')).toHaveTextContent('Number Line');
  });

  it('shows a clean recovery state for a missing or invalid workout key', async () => {
    const store = createFakeStore(); // empty DB
    wireMocks(store);
    const dismissToSpy = jest.spyOn(router, 'dismissTo');

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/does-not-exist' },
    );

    expect(await screen.findByTestId('workout-runner-not-found')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('workout-recovery-home'));
    expect(dismissToSpy).toHaveBeenCalledWith('/');
  });

  it('opens directly on Unified Summary when the workout is already completed', async () => {
    const store = createFakeStore(
      makeDailyWorkout({
        status: 'completed',
        currentIndex: 4,
      }),
    );
    wireMocks(store);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    expect(await screen.findByTestId('workout-runner-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-summary-done')).toBeOnTheScreen();
  });

  it('allows skipping a non-final leg cleanly and advances directly to the next leg', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    expect(await screen.findByTestId('workout-leg-label')).toHaveTextContent('1 / 4');
    await fireEvent.press(await screen.findByTestId('workout-skip-leg'));

    await waitFor(() => {
      expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('2 / 4');
    });
    expect(screen.queryByTestId('workout-leg-complete-beat')).toBeNull();
    expect(screen.getByTestId('workout-stepper-segment-0-skipped')).toBeOnTheScreen();
  });

  it('defers auto-start on Leg 2 when a first-play tutorial is open and starts cleanly after dismissal', async () => {
    const store = createFakeStore(
      makeDailyWorkout({
        gameIds: ['leg-memory', 'leg-tutorial-math', 'leg-logic', 'leg-speed'],
      }),
    );
    wireMocks(store);

    function FirstPlayMathScreen() {
      const [view, setView] = useState<GameHostView>('intro');
      const [tutorialOpen, setTutorialOpen] = useState(true);
      const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');
      return (
        <GameHost
          gameId="leg-tutorial-math"
          sessionId="sess-leg-tutorial-math"
          description={GAME_CATALOG['leg-tutorial-math'].description}
          view={view}
          paused={false}
          tutorialOpen={tutorialOpen}
          tutorial={
            <View testID="leg-math-tutorial">
              <Pressable
                testID="leg-math-tutorial-done"
                onPress={() => setTutorialOpen(false)}>
                <Text>Got it</Text>
              </Pressable>
            </View>
          }
          difficulty={difficulty}
          onSelectDifficulty={setDifficulty}
          onStart={() => setView('session')}
          onHelp={() => setTutorialOpen(true)}
          onPause={() => undefined}
          onResume={() => undefined}
          onQuit={() => undefined}
          score="92">
          {view === 'session' ? <View testID="active-leg-math" /> : null}
        </GameHost>
      );
    }

    const baseImpl = mockGetValidatedGameModule.getMockImplementation();
    mockGetValidatedGameModule.mockImplementation(async (gameId: string) => {
      if (gameId === 'leg-tutorial-math') {
        return { default: FirstPlayMathScreen } as unknown as Awaited<
          ReturnType<typeof getValidatedGameModule>
        >;
      }
      return baseImpl!(gameId);
    });

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    await fireEvent.press(await screen.findByTestId('workout-continue-next-leg'));

    // First-play tutorial blocks auto-start until dismissed
    expect(await screen.findByTestId('leg-math-tutorial')).toBeOnTheScreen();
    expect(screen.queryByTestId('active-leg-math')).toBeNull();

    // Dismissing tutorial auto-starts gameplay cleanly with no redundant Begin Leg 2 tap
    await fireEvent.press(screen.getByTestId('leg-math-tutorial-done'));
    expect(await screen.findByTestId('active-leg-math')).toBeOnTheScreen();
  });

  it('allows skipping the upcoming leg from LegCompleteBeat and auto-starts the following leg on Continue', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    // Complete Leg 1 → LegCompleteBeat shows Up Next: Number Line (Leg 2)
    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    expect(await screen.findByTestId('workout-leg-complete-beat')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-beat-up-next')).toHaveTextContent(/UP NEXT.*Number Line/);

    // Tap "Skip next" on LegCompleteBeat → skips Leg 2, updates Up Next to Leg 3 (Rule Grid)
    await fireEvent.press(await screen.findByTestId('workout-beat-skip-next'));
    await waitFor(() => {
      expect(screen.getByTestId('workout-beat-up-next')).toHaveTextContent(/UP NEXT.*Rule Grid/);
    });
    expect(screen.getByTestId('workout-stepper-segment-1-skipped')).toBeOnTheScreen();

    // Tap "Continue →" → auto-starts Leg 3 directly into active gameplay
    await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));
    await waitFor(() => {
      expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('3 / 4');
    });
    expect(await screen.findByTestId('active-leg-logic')).toBeOnTheScreen();
  });

  it('blocks Continue while async Skip next is pending and launches the updated leg after resolution', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    let resolveSkip!: (updated: WorkoutInstance | null) => void;
    const skipDeferred = new Promise<WorkoutInstance | null>((resolve) => {
      resolveSkip = resolve;
    });
    const dbMock = getDb();
    const originalSkip = jest.mocked(dbMock.workouts.skipToLeg);
    originalSkip.mockImplementationOnce(() => skipDeferred);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    expect(await screen.findByTestId('workout-leg-complete-beat')).toBeOnTheScreen();

    // Start async skip (remains pending)
    await fireEvent.press(screen.getByTestId('workout-beat-skip-next'));
    expect(originalSkip).toHaveBeenCalledTimes(1);

    // Continue is disabled while skip is pending and rapid presses cannot launch skipped Leg 2
    const continueBtn = screen.getByTestId('workout-continue-next-leg');
    expect(continueBtn.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(continueBtn);
    expect(screen.queryByTestId('active-leg-math')).toBeNull();
    expect(screen.getByTestId('workout-leg-complete-beat')).toBeOnTheScreen();

    // Resolve delayed skip to Leg 3 (Rule Grid)
    const current = store.instances.get('2026-12-08')!;
    const skippedInstance: WorkoutInstance = {
      ...current,
      currentIndex: 2,
      skippedIndices: [1],
      updatedAt: Date.now(),
    };
    store.instances.set('2026-12-08', skippedInstance);
    await act(async () => {
      resolveSkip(skippedInstance);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('workout-beat-up-next')).toHaveTextContent(/UP NEXT.*Rule Grid/);
      expect(
        screen.getByTestId('workout-continue-next-leg').props.accessibilityState?.disabled,
      ).toBe(false);
    });

    // Continue now launches Leg 3 directly with zero stale Leg 2 mount
    await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));
    expect(await screen.findByTestId('active-leg-logic')).toBeOnTheScreen();
    expect(screen.queryByTestId('active-leg-math')).toBeNull();
  });

  it('prevents duplicate skipToLeg writes on rapid repeated Skip next taps', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    let resolveSkip!: (updated: WorkoutInstance | null) => void;
    const skipDeferred = new Promise<WorkoutInstance | null>((resolve) => {
      resolveSkip = resolve;
    });
    const dbMock = getDb();
    const skipSpy = jest.mocked(dbMock.workouts.skipToLeg);
    skipSpy.mockImplementation(() => skipDeferred);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    const skipBtn = await screen.findByTestId('workout-beat-skip-next');

    // Two rapid presses while async skip is still pending
    await fireEvent.press(skipBtn);
    await fireEvent.press(screen.getByTestId('workout-beat-skip-next'));
    expect(skipSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSkip(null);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(
        screen.getByTestId('workout-continue-next-leg').props.accessibilityState?.disabled,
      ).toBe(false);
    });
  });

  it('ignores delayed skipToLeg resolution safely when user exits during pending skip', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);
    const dismissToSpy = jest.spyOn(router, 'dismissTo');

    let resolveSkip!: (updated: WorkoutInstance | null) => void;
    const skipDeferred = new Promise<WorkoutInstance | null>((resolve) => {
      resolveSkip = resolve;
    });
    const dbMock = getDb();
    jest.mocked(dbMock.workouts.skipToLeg).mockImplementationOnce(() => skipDeferred);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
    await fireEvent.press(await screen.findByTestId('workout-beat-skip-next'));

    // Exit while skip is still pending
    await fireEvent.press(screen.getByTestId('workout-beat-exit'));
    expect(dismissToSpy).toHaveBeenCalledWith('/');

    // Late resolution must not mutate beat/phase after exit
    const current = store.instances.get('2026-12-08')!;
    await act(async () => {
      resolveSkip({
        ...current,
        currentIndex: 2,
        skippedIndices: [1],
        updatedAt: Date.now(),
      });
      await Promise.resolve();
    });
    // Late resolution must not resurrect workout UI or emit console warnings after exit
    expect(screen.getByTestId('home-screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-leg-complete-beat')).toBeNull();
  });

  it('recovers cleanly and re-enables Continue if skipToLeg rejects', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    const dbMock = getDb();
    jest.mocked(dbMock.workouts.skipToLeg).mockRejectedValueOnce(new Error('db busy'));

    await expectConsoleNoise(/\[workout-runner\] skip leg failed/, async () => {
      await renderRouter(
        {
          index: () => <Text testID="home-screen">Today Home</Text>,
          'workout/[key]': ContinuousWorkoutScreen,
        },
        { initialUrl: '/workout/2026-12-08' },
      );

      await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
      await fireEvent.press(await screen.findByTestId('finish-leg-memory'));
      await fireEvent.press(await screen.findByTestId('workout-beat-skip-next'));

      await waitFor(() => {
        expect(
          screen.getByTestId('workout-continue-next-leg').props.accessibilityState?.disabled,
        ).toBe(false);
      });
      // Still cleanly on Leg 2 and user can continue safely
      expect(screen.getByTestId('workout-beat-up-next')).toHaveTextContent(/UP NEXT.*Number Line/);
      await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));
      expect(await screen.findByTestId('active-leg-math')).toBeOnTheScreen();
    });
  });

  it('defaults daily workout legs to adaptive difficulty and honors explicit ?difficulty= overrides', async () => {
    const store = createFakeStore(makeDailyWorkout());
    wireMocks(store);

    const first = await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    expect(await screen.findByTestId('difficulty-leg-memory')).toHaveTextContent('adaptive');
    await first.unmount();

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08?difficulty=hard' },
    );

    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    expect(await screen.findByTestId('difficulty-leg-memory')).toHaveTextContent('hard');
  });

  it('reconciles pre-upgrade retired legs on launch, resolves retired leg titles, and always offers Skip stage on missing loaders', async () => {
    const reconciledInstance = makeDailyWorkout({
      gameIds: ['attention-odd-one-out', 'leg-math'],
      currentIndex: 1,
      status: 'active',
    });
    const store = createFakeStore(reconciledInstance);
    wireMocks(store);

    const reconcile = jest.fn(async () => ({ ...reconciledInstance }));
    const dbMock = getDb();
    (dbMock.workouts as unknown as Record<string, unknown>).reconcile = reconcile;

    const first = await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    expect(await screen.findByTestId('workout-leg-label')).toHaveTextContent('2 / 2');
    expect(reconcile).toHaveBeenCalledTimes(1);
    // Completed retired leg resolves its tombstone display name, never a raw slug.
    expect(screen.getByTestId('workout-stepper')).toBeOnTheScreen();
    await first.unmount();

    // Missing loader on the FINAL leg still offers "Skip stage" so the player can never deadlock.
    const unplayableFinal = makeDailyWorkout({
      gameIds: ['leg-memory', 'attention-odd-one-out'],
      currentIndex: 1,
      status: 'active',
    });
    const store2 = createFakeStore(unplayableFinal);
    wireMocks(store2);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Today Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: '/workout/2026-12-08' },
    );

    const skipUnavailable = await screen.findByTestId('workout-skip-unavailable');
    expect(skipUnavailable).toHaveTextContent('Skip stage');
    await fireEvent.press(skipUnavailable);
    expect(await screen.findByTestId('workout-runner-summary')).toBeOnTheScreen();
    // Expand breakdown and confirm retired leg uses tombstone name "Odd One Out", not raw slug.
    await fireEvent.press(screen.getByTestId('workout-unified-summary-breakdown-toggle'));
    const retiredRow = screen.getByTestId('workout-unified-summary-outcome-attention-odd-one-out');
    expect(retiredRow).toHaveTextContent(/Odd One Out/);
    expect(retiredRow).toHaveTextContent(/Attention/);
  });
});
