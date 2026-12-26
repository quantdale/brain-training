import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  expectConsoleNoise,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  CHOICE_LETTERS,
  GAME_ID,
  GAME_VERSION,
  buildPathMirrorRound,
  createPathMirrorStaircase,
  difficultyConfigFor,
  generateAdaptivePathMirrorRound,
  stepPathMirrorAdaptiveStaircase,
  type ChoiceLetter,
  type PathMirrorRound,
} from '../engine';
import SymmetryTraceScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceFor(expected: ChoiceLetter): ChoiceLetter {
  return CHOICE_LETTERS.find((c) => c !== expected) ?? 'A';
}

async function playFullAdaptiveSymmetryRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createPathMirrorStaircase();
  const rounds: PathMirrorRound[] = [];

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptivePathMirrorRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    expect(screen.getByTestId(testId(GAME_ID, 'blueprint-frame'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'play', 'axis-badge'))).toBeOnTheScreen();

    await advanceTime(clock, 1800);

    const choice = answerCorrectly
      ? round.expectedChoice
      : wrongChoiceFor(round.expectedChoice);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'play', 'choice', choice)));
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepPathMirrorAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (460ms) or MISS_FEEDBACK_MS (860ms).
    await advanceTime(clock, answerCorrectly ? 520 : 920);
  }

  return { settledLevel: staircase.level, rounds };
}

describe('SymmetryTraceScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (vertical L-trail & horizontal hook-trail) and supports skipping', async () => {
    const step0Expected = buildPathMirrorRound({
      index: 0,
      sourcePath: [
        { row: 0, col: 0 },
        { row: 1, col: 0 },
        { row: 2, col: 0 },
        { row: 2, col: 1 },
      ],
      axis: 'vertical',
      timeLimitMs: 13000,
      lureProfile: 'standard',
      seed: `${GAME_ID}::tutorial-step-0`,
    }).expectedChoice;

    const step1Expected = buildPathMirrorRound({
      index: 1,
      sourcePath: [
        { row: 0, col: 0 },
        { row: 0, col: 1 },
        { row: 0, col: 2 },
        { row: 1, col: 2 },
        { row: 1, col: 1 },
      ],
      axis: 'horizontal',
      timeLimitMs: 12000,
      lureProfile: 'standard',
      seed: `${GAME_ID}::tutorial-step-1`,
    }).expectedChoice;

    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SymmetryTraceScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="mirror-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'axis-badge'))).toHaveTextContent(
      'VERTICAL MIRROR ↔',
    );

    // Step 0: vertical mirror of L-trail.
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', step0Expected)),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: horizontal mirror of hook-trail.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial', 'axis-badge'))).toHaveTextContent(
      'HORIZONTAL MIRROR ↕',
    );
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', step1Expected)),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SymmetryTraceScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="mirror-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session, validates 82dp candidate tiles, and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mirror-adaptive-high';

    await render(
      <SymmetryTraceScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Verify all 4 candidate tiles meet >= 82 dp minHeight.
    for (const choice of CHOICE_LETTERS) {
      const tileStyle = StyleSheet.flatten(
        screen.getByTestId(testId(GAME_ID, 'play', 'choice', choice)).props.style,
      );
      expect(Math.max(tileStyle.minHeight ?? 0, tileStyle.height ?? 0)).toBeGreaterThanOrEqual(82);
    }

    const run = await playFullAdaptiveSymmetryRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (10/10)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'mirror-adaptive-low';

    await render(
      <SymmetryTraceScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSymmetryRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/10)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('surfaces rejected persistence errors cleanly without showing rewards', async () => {
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <SymmetryTraceScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="mirror-reject"
        persistSession={persister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(/sqlite busy/);
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
