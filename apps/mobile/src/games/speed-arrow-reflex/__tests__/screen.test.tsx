import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  COMPASS_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  generateAdaptiveCompassRound,
  oppositeDirection,
  stepCompassAdaptiveStaircase,
  type CompassRound,
} from '../engine';
import CurrentCompassScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 22-round Adaptive Current Compass run via D-Pad `onPressIn`. */
async function playFullAdaptiveCompassRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let adaptiveLevel = COMPASS_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const rounds: CompassRound[] = [];
  let directCount = 0;
  let eddyCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveCompassRound(seed, i, adaptiveLevel, rounds);
    rounds.push(round);

    if (round.isEddy) eddyCount += 1;
    else directCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'compass-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-badge'))).toHaveTextContent(
      round.isEddy ? '↻ TURN 90° CW' : 'DIRECT',
    );

    const rtMs = round.isEddy ? 490 : 340;
    await advanceTime(clock, rtMs);

    const dir = answerCorrectly
      ? round.expectedDirection
      : oppositeDirection(round.expectedDirection);
    const keycap = screen.getByTestId(testId(GAME_ID, 'dpad', dir));
    await fireEvent(keycap, 'pressIn');
    // Verify the double-fire guard ignores the trailing press event.
    await fireEvent.press(keycap);
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    const stepped = stepCompassAdaptiveStaircase(adaptiveLevel, correctRun, answerCorrectly);
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (240ms) or MISS_FEEDBACK_MS (440ms).
    await advanceTime(clock, answerCorrectly ? 280 : 480);
  }

  return { directCount, eddyCount, adaptiveLevel };
}

describe('CurrentCompassScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('transitions through the 2-step interactive tutorial (calm Left, eddy Up→Right) and skip path', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <CurrentCompassScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="compass-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-badge'))).toHaveTextContent(
      'DIRECT',
    );

    // Step 0: wrong tap yields feedback, then calm Left succeeds.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'right')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'left')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: golden eddy ring with arrow pointing Up -> tap Right (90° CW).
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-badge'))).toHaveTextContent(
      '↻ TURN 90° CW',
    );
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'up')), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-dpad', 'right')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <CurrentCompassScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="compass-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays direct/eddy accuracy, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'compass-adaptive-high';

    await render(
      <CurrentCompassScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveCompassRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.directCount).toBeGreaterThan(0);
    expect(run.eddyCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (22/22)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-direct-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-eddy-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('22');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      directAccuracy: number;
      eddyAccuracy: number;
      bestStreak: number;
      meanReactionMs: number;
    };
    expect(raw.directAccuracy).toBe(1);
    expect(raw.eddyAccuracy).toBe(1);
    expect(raw.bestStreak).toBe(22);
    expect(raw.meanReactionMs).toBeGreaterThan(0);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'compass-adaptive-low';

    await render(
      <CurrentCompassScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveCompassRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/22)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports pause/resume, QA force-complete, and surfaces rejected persistence without showing reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValueOnce(new Error('storage offline'));

    await render(
      <CurrentCompassScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="compass-qa-err"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /storage offline/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
