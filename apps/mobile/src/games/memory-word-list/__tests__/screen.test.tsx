import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import {
  clearSeenIds,
  createFakeClock,
  createInMemoryTutorialStore,
  getSeenIds,
  testId,
} from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  SCROLL_ADAPTIVE_START_LEVEL,
  createScrollStaircase,
  difficultyConfigFor,
  generateAdaptiveScrollRound,
  stepScrollAdaptiveStaircase,
} from '../engine';
import ScrollRecallScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 4-round Adaptive Scroll Recall session deterministically. */
async function playFullAdaptiveScrollRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createScrollStaircase(SCROLL_ADAPTIVE_START_LEVEL);
  const usedClusterIds: string[] = [];
  const usedWords: string[] = [];
  const initialSeen = getSeenIds(GAME_ID);

  for (let r = 0; r < totalRounds; r += 1) {
    const round = generateAdaptiveScrollRound(
      seed,
      r,
      staircase.level,
      initialSeen,
      usedClusterIds,
      usedWords,
    );
    usedClusterIds.push(...round.clusterIds);
    usedWords.push(...round.probes.map((p) => p.word));

    expect(screen.getByTestId(testId(GAME_ID, 'study-scroll'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'study-word', '0'))).toHaveTextContent(
      round.studyWords[0],
    );

    // Round 0 lets the study timer expire naturally; subsequent rounds use `Ready Now`.
    if (r === 0) {
      await advanceTime(clock, round.studyMs + 100);
    } else {
      await advanceTime(clock, 600);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
    }

    for (const probe of round.probes) {
      expect(screen.getByTestId(testId(GAME_ID, 'probe-word'))).toHaveTextContent(probe.word);
      await advanceTime(clock, 550);

      const expectedBtn = probe.wasStudied ? 'btn-seen' : 'btn-new';
      const wrongBtn = probe.wasStudied ? 'btn-new' : 'btn-seen';
      const targetBtn = answerCorrectly ? expectedBtn : wrongBtn;
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, targetBtn)));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    staircase = stepScrollAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past ROUND_FEEDBACK_MS (1350ms).
    await advanceTime(clock, 1_450);
  }

  return { settledLevel: staircase.level, usedClusterIds };
}

describe('ScrollRecallScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    jest.useRealTimers();
    clearSeenIds(GAME_ID);
  });

  it('completes the interactive study-2-words + classify-2-probes tutorial and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ScrollRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="scroll-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-word', '0'))).toHaveTextContent('Lantern');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-word', '1'))).toHaveTextContent('Pebble');

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));

    // Probe 0: Lantern -> SEEN.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-probe-word'))).toHaveTextContent('Lantern');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-seen')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Probe 1: Compass -> NEW.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-probe-word'))).toHaveTextContent('Compass');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-new')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ScrollRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="scroll-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('guards onPressIn + onPress double-fire on SEEN/NEW paddles', async () => {
    const clock = createFakeClock(0);
    const seed = 'scroll-double-fire';

    await render(
      <ScrollRecallScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));

    const firstWord = screen.getByTestId(testId(GAME_ID, 'probe-word')).props.children;
    const seenButton = screen.getByTestId(testId(GAME_ID, 'btn-seen'));

    // Simulate a physical touch that triggers onPressIn immediately followed by onPress.
    await fireEvent(seenButton, 'pressIn');
    await fireEvent.press(seenButton);

    // Should have advanced by exactly 1 probe (to probe 2), not 2 probes!
    const secondWord = screen.getByTestId(testId(GAME_ID, 'probe-word')).props.children;
    expect(secondWord).not.toBe(firstWord);
    expect(screen.getByText('WORD 2/10')).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session, updates seen-items LRU, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scroll-adaptive-high';

    await render(
      <ScrollRecallScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveScrollRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(4);
    expect(getSeenIds(GAME_ID)).toEqual(run.usedClusterIds);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100% (44/44)');
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.65);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'scroll-adaptive-low';

    await render(
      <ScrollRecallScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveScrollRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/36)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.3);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win completion and persistence', async () => {
    const persister = makeSessionPersister();
    await render(
      <ScrollRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="scroll-qa"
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
  });
});
