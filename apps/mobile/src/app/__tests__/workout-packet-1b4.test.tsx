/**
 * Packet 1B-4 Workout Runner contracts:
 *  1. Live `streakDays` rendered on `<WorkoutCompletionCard>` upon completion.
 *  2. Leg-1 first-play tutorial dismissal goes straight into play (no double-gate).
 *  3. Multi-leg Quest Pack (`?games=<csv>&title=<label>`) runs all 3 games
 *     sequentially with the pack title without touching Daily Workout DB rows.
 *  4. Day-1 Golden Trio curates `Beacon Drift -> Grid Recall -> Deal Hunter`
 *     for brand-new 0-session users with the 1-line offline privacy pill on Leg 1.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import ContinuousWorkoutScreen from '@/app/workout/[key]';
import { GameHost, GameResults, type GameHostView } from '@/components/game-host';
import { getDb, type WorkoutInstance } from '@/db';
import { getValidatedGameModule } from '@/registry/registry';
import { logicalDateKey, previousDate } from '@/streaks';
import { GOLDEN_TRIO_GAME_IDS, GOLDEN_TRIO_WELCOME_PILL } from '@/workout/golden-trio';
import { advanceWorkoutForSession } from '@/workout/session-advance';
import { buildWorkoutSummary, type WorkoutSessionRef } from '@/workout/summary';

const CATALOG: Record<
  string,
  { id: string; name: string; primaryCategory: string; description: string }
> = {
  'attention-flanker-arrows': {
    id: 'attention-flanker-arrows',
    name: 'Beacon Drift',
    primaryCategory: 'Attention',
    description: 'Track the center glider.',
  },
  'memory-grid-recall': {
    id: 'memory-grid-recall',
    name: 'Grid Recall',
    primaryCategory: 'Memory',
    description: 'Recall the lit lantern cells.',
  },
  'math-deal-hunter': {
    id: 'math-deal-hunter',
    name: 'Deal Hunter',
    primaryCategory: 'Math',
    description: 'Pick the better bargain.',
  },
  'speed-quick-compare': {
    id: 'speed-quick-compare',
    name: 'Quick Compare',
    primaryCategory: 'Speed',
    description: 'Compare quickly.',
  },
};

jest.mock('@/registry/registry.generated', () => ({
  registry: [],
  gameScreenLoaders: {
    'attention-flanker-arrows': () => Promise.resolve({}),
    'memory-grid-recall': () => Promise.resolve({}),
    'math-deal-hunter': () => Promise.resolve({}),
    'speed-quick-compare': () => Promise.resolve({}),
  },
}));

jest.mock('@/registry/registry', () => ({
  getGameDefinition: (id: string) => CATALOG[id],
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

function makeGameScreen(
  gameId: string,
  options: { normalizedResult?: number; xp?: number; coins?: number; openTutorial?: boolean } = {},
) {
  const { normalizedResult = 0.85, xp = 30, coins = 6, openTutorial = false } = options;
  return function SyntheticScreen() {
    const [view, setView] = useState<GameHostView>('intro');
    const [tutorialOpen, setTutorialOpen] = useState(openTutorial);
    return (
      <GameHost
        gameId={gameId}
        sessionId={`sess-${gameId}`}
        description={CATALOG[gameId]?.description}
        view={view}
        paused={false}
        difficulty="adaptive"
        onSelectDifficulty={() => undefined}
        onStart={() => setView('session')}
        onHelp={() => setTutorialOpen(true)}
        onPause={() => undefined}
        onResume={() => undefined}
        onQuit={() => undefined}
        tutorialOpen={tutorialOpen}
        tutorial={
          <Pressable testID={`tut-done-${gameId}`} onPress={() => setTutorialOpen(false)}>
            <Text>Start Playing</Text>
          </Pressable>
        }>
        {view === 'session' ? (
          <View testID={`active-${gameId}`}>
            <Pressable testID={`finish-${gameId}`} onPress={() => setView('results')}>
              <Text>Finish {gameId}</Text>
            </Pressable>
          </View>
        ) : null}
        {view === 'results' ? (
          <GameResults
            gameId={gameId}
            normalizedResult={normalizedResult}
            persistState="succeeded"
            reward={{ xp, coins }}
            onRestart={() => setView('session')}
            onQuit={() => undefined}>
            <Text>Done</Text>
          </GameResults>
        ) : null}
      </GameHost>
    );
  };
}

describe('ContinuousWorkoutScreen — Packet 1B-4 features', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes live streakDays to WorkoutCompletionCard and skips Leg-1 Begin double-gate after tutorial', async () => {
    const todayKey = logicalDateKey(new Date());
    const yesterdayKey = previousDate(todayKey);
    const twoDaysAgoKey = previousDate(yesterdayKey);

    let stored: WorkoutInstance = {
      date: todayKey,
      gameIds: ['speed-quick-compare'],
      status: 'active',
      currentIndex: 0,
      rerollAttempt: 0,
      seedVersion: 1,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      skippedIndices: [],
    };
    const sessions: WorkoutSessionRef[] = [];

    mockGetValidatedGameModule.mockResolvedValue({
      default: makeGameScreen('speed-quick-compare', { openTutorial: true }),
    } as never);

    mockGetDb.mockReturnValue({
      workouts: {
        getByDate: jest.fn(async () => ({ ...stored })),
        getWorkoutSummary: jest.fn(async () => buildWorkoutSummary(stored, sessions)),
        skipToLeg: jest.fn(async () => null),
      },
      sessions: {
        getCount: jest.fn(async () => 4),
        getDistinctActivityDates: jest.fn(async () => [twoDaysAgoKey, yesterdayKey, todayKey]),
      },
      profile: {
        get: jest.fn(async () => ({ settings: {} })),
      },
    } as never);

    mockAdvanceWorkoutForSession.mockImplementation(async (signal) => {
      sessions.push({
        gameId: signal.gameId,
        normalizedResult: 0.85,
        xp: 30,
        durationMs: 25_000,
        completedAt: Date.now(),
        workoutProvenance: signal.workoutProvenance ?? undefined,
      });
      stored = { ...stored, currentIndex: 1, status: 'completed' };
      return {
        advanced: true,
        instance: stored,
        nextGameId: null,
        nextProvenance: null,
        completed: true,
      };
    });

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: `/workout/${todayKey}` },
    );

    // Dismissing Leg-1 tutorial enters gameplay directly without a redundant Begin Leg 1 tap.
    await fireEvent.press(await screen.findByTestId('tut-done-speed-quick-compare'));
    expect(await screen.findByTestId('active-speed-quick-compare')).toBeOnTheScreen();
    expect(screen.queryByTestId('workout-begin-leg')).toBeNull();

    // Finishing the workout renders the live 3-day streak badge on WorkoutCompletionCard.
    await fireEvent.press(screen.getByTestId('finish-speed-quick-compare'));
    expect(await screen.findByTestId('workout-runner-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-unified-summary-streak')).toHaveTextContent('3-day streak');
  });

  it('runs a 3-leg Quest Pack via ?games=&title= sequentially without touching the Daily Workout DB row', async () => {
    const getByDate = jest.fn(async () => null);
    const applyReroll = jest.fn(async () => null);
    const todayKey = logicalDateKey(new Date());

    const screens: Record<string, ReturnType<typeof makeGameScreen>> = {
      'attention-flanker-arrows': makeGameScreen('attention-flanker-arrows', { xp: 20, coins: 4 }),
      'memory-grid-recall': makeGameScreen('memory-grid-recall', { xp: 25, coins: 5 }),
      'math-deal-hunter': makeGameScreen('math-deal-hunter', { xp: 30, coins: 6 }),
    };
    mockGetValidatedGameModule.mockImplementation(async (id: string) => ({
      default: screens[id],
    }) as never);

    mockGetDb.mockReturnValue({
      workouts: { getByDate, applyReroll, getWorkoutSummary: jest.fn(), skipToLeg: jest.fn() },
      sessions: {
        getCount: jest.fn(async () => 5),
        getDistinctActivityDates: jest.fn(async () => [todayKey]),
      },
      profile: { get: jest.fn(async () => ({ settings: {} })) },
    } as never);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      {
        initialUrl:
          '/workout/pack-morning-spark?games=attention-flanker-arrows,memory-grid-recall,math-deal-hunter&title=Morning%20Spark',
      },
    );

    expect(await screen.findByTestId('workout-pack-title')).toHaveTextContent('Morning Spark');
    expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('1 / 3');

    // Leg 1 -> Beat -> Leg 2 -> Beat -> Leg 3 -> Summary
    await fireEvent.press(await screen.findByTestId('workout-begin-leg'));
    await fireEvent.press(await screen.findByTestId('finish-attention-flanker-arrows'));
    expect(await screen.findByTestId('workout-leg-complete-beat')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));

    await waitFor(() => expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('2 / 3'));
    await fireEvent.press(await screen.findByTestId('finish-memory-grid-recall'));
    expect(await screen.findByTestId('workout-leg-complete-beat')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('workout-continue-next-leg'));

    await waitFor(() => expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('3 / 3'));
    await fireEvent.press(await screen.findByTestId('finish-math-deal-hunter'));

    expect(await screen.findByTestId('workout-runner-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('workout-pack-title')).toHaveTextContent('Morning Spark');
    expect(screen.getByText('+75')).toBeOnTheScreen(); // 20 + 25 + 30 XP
    // Daily Workout DB rows were never read or overwritten by the Quest Pack.
    expect(getByDate).not.toHaveBeenCalled();
    expect(applyReroll).not.toHaveBeenCalled();
    expect(mockAdvanceWorkoutForSession).not.toHaveBeenCalled();
  });

  it('activates the Day-1 Golden Trio with offline welcome pill for brand-new 0-session users', async () => {
    const todayKey = '2026-12-21';
    const initialDaily: WorkoutInstance = {
      date: todayKey,
      gameIds: ['speed-quick-compare', 'memory-grid-recall', 'math-deal-hunter', 'attention-flanker-arrows'],
      status: 'active',
      currentIndex: 0,
      rerollAttempt: 0,
      seedVersion: 1,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      skippedIndices: [],
    };
    const applyReroll = jest.fn(async (_key: string, nextIds: string[]) => ({
      ...initialDaily,
      gameIds: nextIds,
    }));

    mockGetValidatedGameModule.mockImplementation(async (id: string) => ({
      default: makeGameScreen(id),
    }) as never);

    mockGetDb.mockReturnValue({
      workouts: {
        getByDate: jest.fn(async () => ({ ...initialDaily })),
        applyReroll,
        getWorkoutSummary: jest.fn(async () => null),
        skipToLeg: jest.fn(async () => null),
      },
      sessions: {
        getCount: jest.fn(async () => 0),
        getDistinctActivityDates: jest.fn(async () => []),
      },
      profile: { get: jest.fn(async () => ({ settings: {} })) },
    } as never);

    await renderRouter(
      {
        index: () => <Text testID="home-screen">Home</Text>,
        'workout/[key]': ContinuousWorkoutScreen,
      },
      { initialUrl: `/workout/${todayKey}` },
    );

    expect(await screen.findByTestId('workout-golden-trio-pill')).toHaveTextContent(
      GOLDEN_TRIO_WELCOME_PILL,
    );
    expect(screen.getByTestId('workout-leg-label')).toHaveTextContent('1 / 3');
    expect(screen.getByTestId('game-title')).toHaveTextContent('Beacon Drift');
    expect(applyReroll).toHaveBeenCalledWith(
      todayKey,
      [...GOLDEN_TRIO_GAME_IDS],
      0,
      expect.objectContaining({ rerollAttempt: 0, currentIndex: 0 }),
    );
  });
});
