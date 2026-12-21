import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect, useReducer, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';

import { StatRow } from '@/components/game-ui';
import { GameHost, WorkoutRunnerHostProvider, type WorkoutLegOutcome } from '../game-host';
import { GameLaunchParamsProvider } from '../launch-params';
import { GameResults } from '../results';
import type { DifficultyLevel } from '@/sdk';

function Harness({
  initialDifficulty,
  skipIntro,
  openTutorialInMountEffect = false,
  onStarted,
}: {
  initialDifficulty?: DifficultyLevel;
  skipIntro: boolean;
  openTutorialInMountEffect?: boolean;
  onStarted: (difficulty: DifficultyLevel) => void;
}) {
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('normal');
  const [view, setView] = useState<'intro' | 'session'>('intro');
  const [tutorialOpen, dispatchTutorial] = useReducer(
    (_prev: boolean, next: boolean) => next,
    false,
  );

  // Mirror real game screens: first-play tutorials open inside the parent
  // screen's own mount useEffect (which runs AFTER child GameHost mount effects).
  useEffect(() => {
    if (openTutorialInMountEffect) {
      dispatchTutorial(true);
    }
  }, [openTutorialInMountEffect]);

  return (
    <GameLaunchParamsProvider value={{ initialDifficulty, skipIntro }}>
      <GameHost
        gameId="math-fast-math"
        sessionId={view === 'session' ? 'sess-1' : null}
        view={view}
        paused={false}
        difficulty={difficulty}
        onSelectDifficulty={setDifficulty}
        onStart={() => {
          onStarted(difficulty);
          setView('session');
        }}
        onPause={jest.fn()}
        onResume={jest.fn()}
        onHelp={jest.fn()}
        onQuit={jest.fn()}
        tutorialOpen={tutorialOpen}
        tutorial={
          <Pressable
            testID="mock-tutorial-complete"
            onPress={() => dispatchTutorial(false)}
          >
            <Text>Complete Tutorial</Text>
          </Pressable>
        }
      >
        <Text testID="session-body">{`playing:${difficulty}`}</Text>
      </GameHost>
    </GameLaunchParamsProvider>
  );
}

describe('GameHost launch params and workout external pause', () => {
  it('applies initialDifficulty and auto-starts when skipIntro is true and tutorial is closed', async () => {
    const onStarted = jest.fn();
    await render(
      <Harness initialDifficulty="hard" skipIntro onStarted={onStarted} />,
    );

    const body = await screen.findByTestId('session-body');
    expect(body.props.children).toBe('playing:hard');
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onStarted).toHaveBeenCalledWith('hard');
  });

  it('preserves first-play tutorial opened in parent mount effect, then auto-starts with selected difficulty on completion', async () => {
    const onStarted = jest.fn();
    await render(
      <Harness
        initialDifficulty="expert"
        skipIntro
        openTutorialInMountEffect
        onStarted={onStarted}
      />,
    );

    const completeBtn = await screen.findByTestId('mock-tutorial-complete');
    expect(onStarted).not.toHaveBeenCalled();
    expect(screen.queryByTestId('session-body')).toBeNull();

    await fireEvent.press(completeBtn);
    const body = await screen.findByTestId('session-body');
    expect(body.props.children).toBe('playing:expert');
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onStarted).toHaveBeenCalledWith('expert');
  });

  it('pauses and resumes an active workout leg via externalPaused without unmounting or overriding manual pause', async () => {
    const onPause = jest.fn();
    const onResume = jest.fn();

    const makeTree = (externalPaused: boolean, paused: boolean) => (
      <WorkoutRunnerHostProvider value={{ mode: 'workout', externalPaused }}>
        <GameHost
          gameId="math-fast-math"
          sessionId="sess-w1"
          view="session"
          paused={paused}
          difficulty="normal"
          onSelectDifficulty={jest.fn()}
          onStart={jest.fn()}
          onPause={onPause}
          onResume={onResume}
          onHelp={jest.fn()}
          onQuit={jest.fn()}
        >
          <Text testID="active-leg-body">active</Text>
        </GameHost>
      </WorkoutRunnerHostProvider>
    );

    const view = await render(makeTree(false, false));
    expect(screen.getByTestId('active-leg-body', { includeHiddenElements: true })).toBeTruthy();

    // Opening exit confirmation pauses the active leg.
    await view.rerender(makeTree(true, false));
    await waitFor(() => expect(onPause).toHaveBeenCalledTimes(1));

    // Dismissing exit confirmation resumes the leg that externalPaused paused.
    await view.rerender(makeTree(false, true));
    await waitFor(() => expect(onResume).toHaveBeenCalledTimes(1));

    // If the leg was ALREADY manually paused before externalPaused opened,
    // dismissing externalPaused must NOT unexpectedly resume it.
    onPause.mockClear();
    onResume.mockClear();
    await view.rerender(makeTree(false, true));
    await view.rerender(makeTree(true, true));
    expect(onPause).not.toHaveBeenCalled();
    await view.rerender(makeTree(false, true));
    expect(onResume).not.toHaveBeenCalled();
    expect(screen.getByTestId('active-leg-body', { includeHiddenElements: true })).toBeTruthy();
  });

  it('defaults standalone routed launches to adaptive difficulty when unspecified, while honoring explicit overrides', async () => {
    const onSelectUnspecified = jest.fn();
    await render(
      <NavigationContext.Provider
        value={{ setOptions: jest.fn(), isFocused: () => true, addListener: () => () => undefined } as never}>
        <GameLaunchParamsProvider value={{ initialDifficulty: undefined, skipIntro: false }}>
          <GameHost
            gameId="math-fast-math"
            view="intro"
            paused={false}
            difficulty="normal"
            onSelectDifficulty={onSelectUnspecified}
            onStart={jest.fn()}
            onPause={jest.fn()}
            onResume={jest.fn()}
            onHelp={jest.fn()}
            onQuit={jest.fn()}
          />
        </GameLaunchParamsProvider>
      </NavigationContext.Provider>,
    );
    await waitFor(() => expect(onSelectUnspecified).toHaveBeenCalledWith('adaptive'));

    const onSelectExplicit = jest.fn();
    await render(
      <NavigationContext.Provider
        value={{ setOptions: jest.fn(), isFocused: () => true, addListener: () => () => undefined } as never}>
        <GameLaunchParamsProvider value={{ initialDifficulty: 'hard', skipIntro: false }}>
          <GameHost
            gameId="math-fast-math"
            view="intro"
            paused={false}
            difficulty="normal"
            onSelectDifficulty={onSelectExplicit}
            onStart={jest.fn()}
            onPause={jest.fn()}
            onResume={jest.fn()}
            onHelp={jest.fn()}
            onQuit={jest.fn()}
          />
        </GameLaunchParamsProvider>
      </NavigationContext.Provider>,
    );
    await waitFor(() => expect(onSelectExplicit).toHaveBeenCalledWith('hard'));
    expect(onSelectExplicit).not.toHaveBeenCalledWith('adaptive');
  });

  it('reports real Accuracy stat in workout leg outcomes without mislabeling composite normalizedResult as Accuracy', async () => {
    const onCompleteWithAccuracy = jest.fn<(outcome: WorkoutLegOutcome) => void>();
    await render(
      <WorkoutRunnerHostProvider
        value={{ mode: 'workout', onWorkoutLegComplete: onCompleteWithAccuracy }}>
        <GameHost
          gameId="attention-flanker-arrows"
          sessionId="sess-acc-1"
          view="results"
          paused={false}
          difficulty="adaptive"
          onSelectDifficulty={jest.fn()}
          onStart={jest.fn()}
          onPause={jest.fn()}
          onResume={jest.fn()}
          onHelp={jest.fn()}
          onQuit={jest.fn()}>
          <GameResults
            gameId="attention-flanker-arrows"
            normalizedResult={0.62}
            persistState="succeeded"
            reward={{ xp: 25, coins: 5 }}
            onRestart={jest.fn()}
            onQuit={jest.fn()}>
            <StatRow label="Accuracy" value="80% (8/10)" />
          </GameResults>
        </GameHost>
      </WorkoutRunnerHostProvider>,
    );

    await waitFor(() => expect(onCompleteWithAccuracy).toHaveBeenCalledTimes(1));
    expect(onCompleteWithAccuracy).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizedResult: 0.62,
        accuracy: 80,
      }),
    );

    // Without a genuine accuracy stat, accuracy stays null (never fabricated from 0.62).
    const onCompleteCompositeOnly = jest.fn<(outcome: WorkoutLegOutcome) => void>();
    await render(
      <WorkoutRunnerHostProvider
        value={{ mode: 'workout', onWorkoutLegComplete: onCompleteCompositeOnly }}>
        <GameHost
          gameId="math-deal-hunter"
          sessionId="sess-comp-1"
          view="results"
          paused={false}
          difficulty="adaptive"
          onSelectDifficulty={jest.fn()}
          onStart={jest.fn()}
          onPause={jest.fn()}
          onResume={jest.fn()}
          onHelp={jest.fn()}
          onQuit={jest.fn()}>
          <GameResults
            gameId="math-deal-hunter"
            normalizedResult={0.62}
            persistState="succeeded"
            reward={{ xp: 20, coins: 4 }}
            onRestart={jest.fn()}
            onQuit={jest.fn()}>
            <StatRow label="Score" value="310" />
          </GameResults>
        </GameHost>
      </WorkoutRunnerHostProvider>,
    );

    await waitFor(() => expect(onCompleteCompositeOnly).toHaveBeenCalledTimes(1));
    expect(onCompleteCompositeOnly).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizedResult: 0.62,
        accuracy: null,
        scoreLabel: 'Score 62%',
      }),
    );
  });

  it('transitions directly into play after Leg-1 tutorial dismissal in workout mode (no double-gate) and offers Retry Save on failure', async () => {
    const onRetrySave = jest.fn<() => void>();
    function WorkoutTutorialHarness() {
      const [view, setView] = useState<'intro' | 'session' | 'results'>('intro');
      const [tutorialOpen, setTutorialOpen] = useState(true);
      return (
        <WorkoutRunnerHostProvider value={{ mode: 'workout', workoutLegInfo: { legIndex: 0, totalLegs: 3 } }}>
          <GameHost
            gameId="attention-flanker-arrows"
            sessionId="sess-w-tut"
            view={view}
            paused={false}
            difficulty="adaptive"
            onSelectDifficulty={jest.fn()}
            onStart={() => setView('session')}
            onPause={jest.fn()}
            onResume={jest.fn()}
            onHelp={jest.fn()}
            onQuit={jest.fn()}
            tutorialOpen={tutorialOpen}
            tutorial={
              <Pressable testID="w-tut-done" onPress={() => setTutorialOpen(false)}>
                <Text>Start Playing</Text>
              </Pressable>
            }>
            {view === 'session' ? (
              <Pressable testID="w-finish-fail" onPress={() => setView('results')}>
                <Text>Playing</Text>
              </Pressable>
            ) : null}
            {view === 'results' ? (
              <GameResults
                gameId="attention-flanker-arrows"
                normalizedResult={0.75}
                persistState="failed"
                lastError="sqlite locked"
                onRetrySave={onRetrySave}
                onRestart={jest.fn()}
                onQuit={jest.fn()}>
                <Text>Done</Text>
              </GameResults>
            ) : null}
          </GameHost>
        </WorkoutRunnerHostProvider>
      );
    }

    await render(<WorkoutTutorialHarness />);
    await fireEvent.press(await screen.findByTestId('w-tut-done'));
    // Entered active session straight away without a redundant Begin Leg 1 tap.
    expect(await screen.findByTestId('w-finish-fail')).toBeTruthy();
    expect(screen.queryByTestId('workout-begin-leg')).toBeNull();

    // Persistence failure exposes explicit Retry Save instead of trapping with only Exit.
    await fireEvent.press(screen.getByTestId('w-finish-fail'));
    const retryBtn = await screen.findByTestId('workout-leg-retry-save');
    expect(retryBtn).toHaveTextContent('Retry Save');
    await fireEvent.press(retryBtn);
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it('defaults unspecified workout-mode initialDifficulty to adaptive, honors explicit overrides, and preserves bare standalone harness defaults', async () => {
    const onSelectWorkoutDefault = jest.fn();
    await render(
      <WorkoutRunnerHostProvider value={{ mode: 'workout' }}>
        <GameLaunchParamsProvider value={{ initialDifficulty: undefined, skipIntro: false }}>
          <GameHost
            gameId="math-fast-math"
            view="intro"
            paused={false}
            difficulty="normal"
            onSelectDifficulty={onSelectWorkoutDefault}
            onStart={jest.fn()}
            onPause={jest.fn()}
            onResume={jest.fn()}
            onHelp={jest.fn()}
            onQuit={jest.fn()}
          />
        </GameLaunchParamsProvider>
      </WorkoutRunnerHostProvider>,
    );
    await waitFor(() => expect(onSelectWorkoutDefault).toHaveBeenCalledWith('adaptive'));

    const onSelectWorkoutOverride = jest.fn();
    await render(
      <WorkoutRunnerHostProvider value={{ mode: 'workout' }}>
        <GameLaunchParamsProvider value={{ initialDifficulty: 'hard', skipIntro: false }}>
          <GameHost
            gameId="math-fast-math"
            view="intro"
            paused={false}
            difficulty="normal"
            onSelectDifficulty={onSelectWorkoutOverride}
            onStart={jest.fn()}
            onPause={jest.fn()}
            onResume={jest.fn()}
            onHelp={jest.fn()}
            onQuit={jest.fn()}
          />
        </GameLaunchParamsProvider>
      </WorkoutRunnerHostProvider>,
    );
    await waitFor(() => expect(onSelectWorkoutOverride).toHaveBeenCalledWith('hard'));
    expect(onSelectWorkoutOverride).not.toHaveBeenCalledWith('adaptive');

    // Bare standalone unit-test harness (no NavigationContext, no skipIntro, not workout mode)
    // keeps its reducer default without calling onSelectDifficulty.
    const onSelectBareStandalone = jest.fn();
    await render(
      <GameHost
        gameId="math-fast-math"
        view="intro"
        paused={false}
        difficulty="normal"
        onSelectDifficulty={onSelectBareStandalone}
        onStart={jest.fn()}
        onPause={jest.fn()}
        onResume={jest.fn()}
        onHelp={jest.fn()}
        onQuit={jest.fn()}
      />,
    );
    expect(onSelectBareStandalone).not.toHaveBeenCalled();
  });
});
