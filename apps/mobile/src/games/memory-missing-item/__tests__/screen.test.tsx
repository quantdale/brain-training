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
  CURTAIN_MS,
  FEEDBACK_BEAT_MS,
  GAME_ID,
  GAME_VERSION,
  RELIC_ADAPTIVE_START_LEVEL,
  createRelicStaircase,
  difficultyConfigFor,
  generateAdaptiveRelicRound,
  stepRelicAdaptiveStaircase,
} from '../engine';
import VanishedRelicScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

describe('VanishedRelicScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the interactive 4-relic tutorial (including wrong-pick recovery) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <VanishedRelicScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="relic-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-item', 'lantern'))).toBeOnTheScreen();

    // Drop curtain so Lantern vanishes.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-drop-curtain')));
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-item', 'lantern'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-choices'))).toBeOnTheScreen();

    // Wrong choice first gives retryable feedback.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'key')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-message'))).toHaveTextContent(
      /did not vanish/i,
    );

    // Correct choice (Lantern) completes the tutorial.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'lantern')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));
    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip closes the tutorial cleanly.
    await render(
      <VanishedRelicScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="relic-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('runs study -> 450ms curtain -> recall -> feedback across a flawless Adaptive session and persists a high challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'relic-adaptive-high';

    await render(
      <VanishedRelicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createRelicStaircase(RELIC_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveRelicRound(seed, r, staircase.level);
      expect(screen.getByTestId(testId(GAME_ID, 'study-badge'))).toBeOnTheScreen();

      if (r === 0) {
        // Test "Ready Now" instant study skip on round 0.
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      } else {
        // Let natural study countdown expire on subsequent rounds.
        await advanceTime(clock, round.studyMs + 100);
      }

      // Velvet curtain veil appears for 450ms before recall opens.
      expect(screen.getByTestId(testId(GAME_ID, 'curtain-veil'))).toBeOnTheScreen();
      await advanceTime(clock, CURTAIN_MS + 60);

      expect(screen.getByTestId(testId(GAME_ID, 'recall-badge'))).toBeOnTheScreen();
      expect(screen.queryByTestId(testId(GAME_ID, 'recall-item', round.vanishedRelic))).toBeNull();
      expect(screen.getByTestId(testId(GAME_ID, 'choices-grid'))).toBeOnTheScreen();

      await advanceTime(clock, 350);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', round.vanishedRelic)));

      expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toHaveTextContent(/Found/i);
      staircase = stepRelicAdaptiveStaircase(staircase, true);
      await advanceTime(clock, FEEDBACK_BEAT_MS + 80);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-spotted'))).toHaveTextContent('10/10');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
  });

  it('steps down on Adaptive misses to 5-relic unshuffled trays and persists a lower dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'relic-adaptive-low';

    await render(
      <VanishedRelicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const totalRounds = difficultyConfigFor('adaptive').rounds;
    let staircase = createRelicStaircase(RELIC_ADAPTIVE_START_LEVEL);

    for (let r = 0; r < totalRounds; r += 1) {
      const round = generateAdaptiveRelicRound(seed, r, staircase.level);
      if (r === 2) {
        // After 2 misses from level 2, staircase dropped to level 0 (5 relics, keep positions).
        expect(round.itemCount).toBe(5);
        expect(round.shuffleOnRecall).toBe(false);
        expect(screen.getByTestId(testId(GAME_ID, 'study-badge'))).toHaveTextContent('STUDY · 5');
      }

      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'ready-now')));
      await advanceTime(clock, CURTAIN_MS + 60);

      if (r === 0) {
        // Exercise recall timeout on round 0.
        await advanceTime(clock, round.recallTimeLimitMs + 100);
        expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toHaveTextContent(
          /Time's Up/i,
        );
      } else {
        const wrongChoice = round.choices.find((id) => id !== round.vanishedRelic)!;
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'choice', wrongChoice)));
        expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toHaveTextContent(
          /Vanished/i,
        );
      }

      staircase = stepRelicAdaptiveStaircase(staircase, false);
      await advanceTime(clock, FEEDBACK_BEAT_MS + 80);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-spotted'))).toHaveTextContent('0/10');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(difficulty.challengeRating).toBeLessThan(0.26);
  });

  it('supports dev QA force-win and surfaces rejected persistence without showing a reward', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    persister.completeSession.mockRejectedValue(new Error('storage offline'));

    await render(
      <VanishedRelicScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="relic-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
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
