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
  CHOICE_INDICES,
  CHRONICLE_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  createChronicleStaircase,
  difficultyConfigFor,
  generateAdaptiveChronicleRound,
  stepChronicleAdaptiveStaircase,
  type ChoiceIndex,
} from '../engine';
import ChronicleRecallScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongChoiceFor(correctIndex: ChoiceIndex): ChoiceIndex {
  return CHOICE_INDICES.find((idx) => idx !== correctIndex) ?? 0;
}

/** Drive a full 8-round Adaptive Chronicle Recall session deterministically. */
async function playFullAdaptiveChronicleRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createChronicleStaircase(CHRONICLE_ADAPTIVE_START_LEVEL);
  const recentTravelers: string[] = [];
  let sawSingleTraveler = false;
  let sawTwoTravelers = false;

  for (let r = 0; r < totalRounds; r += 1) {
    const round = generateAdaptiveChronicleRound(
      seed,
      r,
      staircase.level,
      recentTravelers,
    );
    recentTravelers.push(...round.entries.map((e) => e.traveler));

    if (round.travelerCount === 1) sawSingleTraveler = true;
    if (round.travelerCount === 2) sawTwoTravelers = true;

    expect(screen.getByTestId(testId(GAME_ID, 'study-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'study-entry', 'name', '0'))).toHaveTextContent(
      round.entries[0].traveler,
    );

    // Round 0 lets the study timer expire naturally; subsequent rounds tap Ready.
    if (r === 0) {
      await advanceTime(clock, round.studyMs + 100);
    } else {
      await advanceTime(clock, 500);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
    }

    expect(screen.getByTestId(testId(GAME_ID, 'question-text'))).toHaveTextContent(
      round.question,
    );

    // Verify 2x2 sculpted choice touch target height >= 58.
    const choiceStyle = StyleSheet.flatten(
      screen.getByTestId(testId(GAME_ID, 'play', 'choice', '0')).props.style,
    );
    expect(
      Math.max(choiceStyle.minHeight ?? 0, choiceStyle.height ?? 0),
    ).toBeGreaterThanOrEqual(58);

    await advanceTime(clock, 750);

    const pickIdx = answerCorrectly
      ? round.correctIndex
      : wrongChoiceFor(round.correctIndex);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, 'play', 'choice', String(pickIdx))),
    );

    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepChronicleAdaptiveStaircase(staircase, answerCorrectly);
    await advanceTime(clock, answerCorrectly ? 620 : 1_050);
  }

  return {
    settledLevel: staircase.level,
    sawSingleTraveler,
    sawTwoTravelers,
  };
}

describe('ChronicleRecallScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (Elena single card & 2-traveler binding) and supports skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <ChronicleRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="chronicle-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 0: 1-traveler card Elena / Kyoto / Brass Compass -> recall item.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-entry', 'name', '0'))).toHaveTextContent(
      'Elena',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-entry', '0', 'city'))).toHaveTextContent(
      'Kyoto',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-entry', '0', 'item'))).toHaveTextContent(
      'Brass Compass',
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-question'))).toHaveTextContent(
      'Which item did Elena carry?',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: 2-traveler binding card (Kenji / Oslo vs Nora / Lisbon) -> pick Kenji's city.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-entry', 'name', '0'))).toHaveTextContent(
      'Kenji',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-entry', 'name', '1'))).toHaveTextContent(
      'Nora',
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-ready')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-question'))).toHaveTextContent(
      'Which city did Kenji visit?',
    );

    // Tap source-lure distractor (Lisbon, index 0) first to confirm corrective feedback, then Oslo (index 1).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'choice', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <ChronicleRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="chronicle-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('climbs the adaptive staircase into 2-traveler binding rounds and persists live challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chronicle-adaptive-high';

    await render(
      <ChronicleRecallScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChronicleRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.settledLevel).toBe(6);
    expect(run.sawSingleTraveler).toBe(true);
    expect(run.sawTwoTravelers).toBe(true);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (8/8)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-bindings'))).toHaveTextContent('4/4');
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(0.94);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'chronicle-adaptive-low';

    await render(
      <ChronicleRecallScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveChronicleRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/8)',
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.32);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.22);
  });

  it('supports dev QA force-win completion and surfaces rejected persistence errors cleanly', async () => {
    const okPersister = makeSessionPersister();
    const { unmount } = await render(
      <ChronicleRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chronicle-qa-ok"
        persistSession={okPersister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(okPersister.completeSession).toHaveBeenCalledTimes(1);

    await unmount();

    // Verify persist failure surfaces persist-error cleanly without showing rewards.
    const failingPersister = makeSessionPersister();
    failingPersister.completeSession.mockRejectedValue(new Error('sqlite busy'));

    await render(
      <ChronicleRecallScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="chronicle-qa-fail"
        persistSession={failingPersister}
      />,
    );

    await expectConsoleNoise(/failed to persist completed session/, async () => {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
      await act(async () => {});
    });

    expect(screen.getByTestId(testId(GAME_ID, 'persist-error'))).toHaveTextContent(
      /sqlite busy/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'reward'))).toBeNull();
    expect(failingPersister.completeSession).toHaveBeenCalledTimes(1);
  });
});
