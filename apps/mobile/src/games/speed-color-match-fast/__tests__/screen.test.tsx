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
  CHROMA_FLASH_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  difficultyConfigFor,
  generateAdaptiveChromaFlashTrial,
  getReefColor,
  oppositeChoice,
  stepChromaFlashAdaptiveStaircase,
  type ChromaFlashTrial,
} from '../engine';
import ChromaFlashScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 24-trial Adaptive Chroma Flash run via tactile paddle `onPressIn`. */
async function playFullAdaptiveChromaFlashRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalTrials = difficultyConfigFor('adaptive').trials;

  let adaptiveLevel = CHROMA_FLASH_ADAPTIVE_START_LEVEL;
  let correctRun = 0;
  const trials: ChromaFlashTrial[] = [];

  for (let i = 0; i < totalTrials; i += 1) {
    const trial = generateAdaptiveChromaFlashTrial(seed, i, adaptiveLevel, trials);
    trials.push(trial);

    const swatchColor = getReefColor(trial.swatchColorId);
    const labelColor = getReefColor(trial.labelColorId);

    expect(screen.getByTestId(testId(GAME_ID, 'prompt-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'swatch-plaque'))).toHaveProp(
      'accessibilityLabel',
      `${swatchColor.label} ${swatchColor.symbol}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'label-text'))).toHaveTextContent(
      labelColor.label,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'swatch-emblem'))).toHaveProp(
      'accessibilityLabel',
      swatchColor.symbol,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'label-emblem'))).toHaveProp(
      'accessibilityLabel',
      labelColor.symbol,
    );

    await advanceTime(clock, 360);

    const choice = answerCorrectly
      ? trial.expectedChoice
      : oppositeChoice(trial.expectedChoice);
    const paddle = screen.getByTestId(testId(GAME_ID, 'paddle', choice));
    await fireEvent(paddle, 'pressIn');
    // Verify double-fire guard ignores trailing onPress after onPressIn.
    await fireEvent.press(paddle);
    expect(screen.getByTestId(testId(GAME_ID, 'trial-feedback'))).toBeOnTheScreen();

    const stepped = stepChromaFlashAdaptiveStaircase(
      adaptiveLevel,
      correctRun,
      answerCorrectly,
    );
    adaptiveLevel = stepped.nextLevel;
    correctRun = stepped.nextCorrectRun;

    // Advance past CORRECT_FEEDBACK_MS (200ms) or MISS_FEEDBACK_MS (420ms).
    await advanceTime(clock, answerCorrectly ? 240 : 460);
  }

  return { adaptiveLevel };
}

describe('ChromaFlashScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (Ocean+OCEAN -> MATCH, Coral+AMBER -> MISMATCH) and supports skipping', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ChromaFlashScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="chroma-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-swatch'))).toHaveProp(
      'accessibilityLabel',
      'OCEAN ▲',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-label-text'))).toHaveTextContent(
      'OCEAN',
    );

    // Wrong tap first shows corrective feedback without advancing.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'mismatch')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap on step 0: Ocean + OCEAN -> MATCH.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'match')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: Coral + AMBER -> MISMATCH.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-swatch'))).toHaveProp(
      'accessibilityLabel',
      'CORAL ●',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-label-text'))).toHaveTextContent(
      'AMBER',
    );

    // Wrong tap stays on step 1.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'match')),
      'pressIn',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Correct tap completes tutorial into intro.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'mismatch')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ChromaFlashScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="chroma-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs on a high-accuracy Adaptive sprint and persists live escalated challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chroma-adaptive-high';

    await render(
      <ChromaFlashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'adaptive-tier'))).toHaveTextContent('L3/7');

    const run = await playFullAdaptiveChromaFlashRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (24/24)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toHaveTextContent(
      '360 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-fastest-rt'))).toHaveTextContent(
      '360 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-streak'))).toHaveTextContent(
      '24',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive run and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chroma-adaptive-low';

    await render(
      <ChromaFlashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChromaFlashRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/24)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.2);
    expect(persisted.session.normalizedResult).toBe(0);
  });

  it('supports dev QA force-win and surfaces persist failure cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    const { unmount } = await render(
      <ChromaFlashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chroma-qa-win"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Persist failure path shows the error banner without crashing.
    const failingPersister = {
      completeSession: jest.fn<() => Promise<never>>().mockRejectedValue(
        new Error('SQLite write locked'),
      ),
    };

    await render(
      <ChromaFlashScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chroma-qa-fail"
        persistSession={failingPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await expectConsoleNoise(
      /\[speed-color-match-fast\] failed to persist completed session/,
      async () => {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
        await act(async () => {});
      },
    );

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /SQLite write locked/,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'persist-retry'))).toBeOnTheScreen();
  });
});
