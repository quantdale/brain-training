import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect, useReducer, useState } from 'react';
import { Pressable, Text } from 'react-native';

import { GameHost, WorkoutRunnerHostProvider } from '../game-host';
import { GameLaunchParamsProvider } from '../launch-params';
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
});
