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
  GAME_ID,
  GAME_VERSION,
  HUGE_FONT_SIZE,
  SIZE_CLASH_ADAPTIVE_START_LEVEL,
  TINY_FONT_SIZE,
  createSizeClashStaircase,
  difficultyConfigFor,
  generateAdaptiveSizeClashRound,
  oppositeSide,
  stepSizeClashAdaptiveStaircase,
  type SizeClashRound,
} from '../engine';
import SizeClashScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 22-trial Adaptive Size Clash run via numeral card `onPressIn`. */
async function playFullAdaptiveSizeClashRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createSizeClashStaircase(SIZE_CLASH_ADAPTIVE_START_LEVEL);
  const rounds: SizeClashRound[] = [];
  let congruentCount = 0;
  let incongruentCount = 0;
  let ruleSwitchCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveSizeClashRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isCongruent) congruentCount += 1;
    else incongruentCount += 1;
    if (round.isRuleSwitch) ruleSwitchCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stage-frame'))).toBeOnTheScreen();

    const leftText = screen.getByTestId(testId(GAME_ID, 'cards', 'left-value'));
    const rightText = screen.getByTestId(testId(GAME_ID, 'cards', 'right-value'));
    expect(leftText).toHaveTextContent(String(round.leftValue));
    expect(rightText).toHaveTextContent(String(round.rightValue));

    const leftStyle = StyleSheet.flatten(leftText.props.style);
    const rightStyle = StyleSheet.flatten(rightText.props.style);
    expect(leftStyle.fontSize).toBe(
      round.largerSizeSide === 'left' ? HUGE_FONT_SIZE : TINY_FONT_SIZE,
    );
    expect(rightStyle.fontSize).toBe(
      round.largerSizeSide === 'right' ? HUGE_FONT_SIZE : TINY_FONT_SIZE,
    );

    // Deterministic 210ms Size Clash effect gap: 390ms congruent vs 600ms incongruent.
    const rtMs = round.isCongruent ? 390 : 600;
    await advanceTime(clock, rtMs);

    const side = answerCorrectly
      ? round.expectedSide
      : oppositeSide(round.expectedSide);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'cards', side)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepSizeClashAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (260ms) or MISS_FEEDBACK_MS (460ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return {
    congruentCount,
    incongruentCount,
    ruleSwitchCount,
    adaptiveLevel: staircase.level,
  };
}

describe('SizeClashScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders cleanly in default mode and transitions through 2-step tutorial completion and skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <SizeClashScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="clash-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-stage'))).toBeOnTheScreen();

    // Verify Step 0 renders giant `2` left (58px) vs tiny `9` right (22px) under BIGGER VALUE
    const step0Left = screen.getByTestId(testId(GAME_ID, 'tutorial-cards', 'left-value'));
    const step0Right = screen.getByTestId(testId(GAME_ID, 'tutorial-cards', 'right-value'));
    expect(step0Left).toHaveTextContent('2');
    expect(step0Right).toHaveTextContent('9');
    expect(StyleSheet.flatten(step0Left.props.style).fontSize).toBe(HUGE_FONT_SIZE);
    expect(StyleSheet.flatten(step0Right.props.style).fontSize).toBe(TINY_FONT_SIZE);

    // Step 0: BIGGER VALUE -> wrong tap (left) gives coaching feedback, right succeeds.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-cards', 'left')), 'pressIn');
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-cards', 'right')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: BIGGER SIZE with giant `2` left vs tiny `9` right -> tap Left!
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-switch'))).toBeOnTheScreen();
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-cards', 'left')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <SizeClashScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="clash-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays Clash effect in Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'clash-adaptive-high';

    await render(
      <SizeClashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSizeClashRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.congruentCount).toBeGreaterThan(0);
    expect(run.incongruentCount).toBeGreaterThan(0);
    expect(run.ruleSwitchCount).toBeGreaterThan(0);
    expect(run.adaptiveLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (22/22)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-incongruent-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByText('Clash effect')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-clash-effect'))).toHaveTextContent(
      '+210 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-rule-switches'))).toHaveTextContent(
      `${run.ruleSwitchCount}/${run.ruleSwitchCount}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('22');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      sizeClashEffectMs: number;
      ruleSwitchCount: number;
      incongruentAccuracy: number;
    };
    expect(raw.sizeClashEffectMs).toBe(210);
    expect(raw.ruleSwitchCount).toBe(run.ruleSwitchCount);
    expect(raw.incongruentAccuracy).toBe(1);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'clash-adaptive-low';

    await render(
      <SizeClashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSizeClashRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.adaptiveLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/22)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports dev QA force-win and persists completed results cleanly', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <SizeClashScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="clash-qa-win"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
