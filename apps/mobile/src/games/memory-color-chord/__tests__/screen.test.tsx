import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  CHIME_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createChimeStaircase,
  difficultyConfigFor,
  generateAdaptiveChimeRound,
  stepChimeStaircase,
  type ChimeRound,
} from '../engine';
import ChimeSequenceScreen, { TUTORIAL_SEQUENCE } from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Advance fake timers through every illuminated pulse and inter-pulse gap of one round. */
async function waitThroughShowingPhase(
  clock: ReturnType<typeof createFakeClock>,
  round: ChimeRound,
) {
  expect(screen.getByTestId(testId(GAME_ID, 'phase-showing'))).toBeOnTheScreen();
  for (let i = 0; i < round.sequence.length; i += 1) {
    const activePad = screen.getByTestId(testId(GAME_ID, 'pad', String(round.sequence[i])));
    expect(activePad.props.accessibilityState?.selected).toBe(true);
    await advanceTime(clock, round.pulseMs + 10);
    if (i < round.sequence.length - 1) {
      // During the inter-pulse gap, the pad dims so consecutive repeats pop clearly.
      expect(activePad.props.accessibilityState?.selected).toBe(false);
      await advanceTime(clock, round.gapMs + 10);
    }
  }
  expect(screen.getByTestId(testId(GAME_ID, 'phase-input'))).toBeOnTheScreen();
}

/** Drive a full 7-round Adaptive Chime Sequence session through showing, pad input, and feedback. */
async function playFullAdaptiveChimeRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;
  let staircase = createChimeStaircase(CHIME_ADAPTIVE_START_LEVEL);
  let sawSixPads = false;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveChimeRound(seed, i, staircase.level);
    if (round.padCount === 6) {
      sawSixPads = true;
      expect(screen.getByTestId(testId(GAME_ID, 'pad', '5'))).toBeOnTheScreen();
    } else {
      expect(screen.queryByTestId(testId(GAME_ID, 'pad', '4'))).toBeNull();
    }

    expect(screen.getByTestId(testId(GAME_ID, 'harmonic-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'chord-badge'))).toHaveTextContent(
      `${round.padCount} PADS · ${round.sequenceLength} NOTES`,
    );

    await waitThroughShowingPhase(clock, round);

    if (answerCorrectly) {
      for (const padId of round.sequence) {
        await advanceTime(clock, 120);
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pad', String(padId))));
      }
    } else {
      const wrongPad = (round.sequence[0] + 1) % round.padCount;
      await advanceTime(clock, 120);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pad', String(wrongPad))));
      expect(
        screen.getByTestId(testId(GAME_ID, 'expected-pad-hint', String(round.sequence[0]))),
      ).toBeOnTheScreen();
    }

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();
    staircase = stepChimeStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (680ms) or WRONG_FEEDBACK_MS (1100ms).
    await advanceTime(clock, answerCorrectly ? 740 : 1160);
  }

  return { settledLevel: staircase.level, sawSixPads };
}

describe('ChimeSequenceScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 3-note repeat tutorial [0, 2, 0] with demo replay, retry, and skip', async () => {
    const clock = createFakeClock(0);
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ChimeSequenceScreen
        clock={clock}
        tutorialStore={freshStore}
        sessionSeed="chime-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(TUTORIAL_SEQUENCE).toEqual([0, 2, 0]);

    // Optional Watch Demo pulses the 3-note sequence.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-replay')));
    expect(
      screen.getByTestId(testId(GAME_ID, 'tutorial-pad', '0')).props.accessibilityState?.selected,
    ).toBe(true);
    await advanceTime(clock, 450);

    // Wrong tap triggers retry feedback.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-pad', '3')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toBeOnTheScreen();

    // Replay [0, 2, 0] including the repeat cleanly.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-pad', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-pad', '2')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-pad', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ChimeSequenceScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="chime-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session scaling from 4 pads to 6 pads with >= 84dp targets and live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chime-adaptive-high';

    await render(
      <ChimeSequenceScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Verify tactile chime pads declare >= 84dp minHeight directly on Pressable style.
    const pad0 = screen.getByTestId(testId(GAME_ID, 'pad', '0'));
    const flatStyle = StyleSheet.flatten(pad0.props.style) as { minHeight?: number } | undefined;
    expect(flatStyle?.minHeight).toBeGreaterThanOrEqual(84);

    const run = await playFullAdaptiveChimeRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(5);
    expect(run.sawSixPads).toBe(true);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-perfect-rounds'))).toHaveTextContent(
      '100% (7/7)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-chain'))).toHaveTextContent('7 notes');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('7');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      maxChainCleared: number;
      perfectRounds: number;
    };
    expect(raw.maxChainCleared).toBe(7);
    expect(raw.perfectRounds).toBe(7);
  });

  it('immediately marks wrong-pad miss, spotlights expected pad, steps down staircase, and persists lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chime-adaptive-low';

    await render(
      <ChimeSequenceScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChimeRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);
    expect(run.sawSixPads).toBe(false);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-perfect-rounds'))).toHaveTextContent(
      '0% (0/7)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-max-chain'))).toHaveTextContent('—');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(difficulty.challengeRating).toBeLessThan(0.25);
  });

  it('supports dev QA force-win completion and persists exactly one session', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <ChimeSequenceScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chime-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(testId(GAME_ID, 'persist-error'))).toBeNull();
  });
});
