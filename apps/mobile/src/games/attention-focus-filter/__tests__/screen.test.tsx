import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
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
  NAVON_SHAPES,
  NOISE_GATE_ADAPTIVE_START_LEVEL,
  createNoiseGateStaircase,
  difficultyConfigFor,
  generateAdaptiveNoiseGateTrial,
  ruleTitle,
  stepNoiseGateAdaptiveStaircase,
  type NavonShape,
  type NoiseGateTrial,
} from '../engine';
import NoiseGateScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function wrongShapeFor(trial: NoiseGateTrial): NavonShape {
  if (!trial.isCongruent) {
    return trial.distractorShape;
  }
  return NAVON_SHAPES.find((s) => s !== trial.expectedShape) ?? 'square';
}

/** Drive a full 20-trial Adaptive Noise Gate run via `onPressIn`. */
async function playFullAdaptiveNoiseGateRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createNoiseGateStaircase(NOISE_GATE_ADAPTIVE_START_LEVEL);
  const rounds: NoiseGateTrial[] = [];
  let incongruentCount = 0;
  let congruentCount = 0;
  let ruleSwitchCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const trial = generateAdaptiveNoiseGateTrial(seed, i, staircase.level, rounds);
    rounds.push(trial);

    if (trial.isCongruent) congruentCount += 1;
    else incongruentCount += 1;
    if (trial.isRuleSwitch) ruleSwitchCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'navon-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-label'))).toHaveTextContent(
      ruleTitle(trial.rule),
    );

    if (trial.isRuleSwitch) {
      expect(screen.getByTestId(testId(GAME_ID, 'rule-switch-badge'))).toBeOnTheScreen();
    }

    await advanceTime(clock, trial.isCongruent ? 460 : 610);

    const shape = answerCorrectly ? trial.expectedShape : wrongShapeFor(trial);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'choice', shape)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepNoiseGateAdaptiveStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (280ms) or MISS_FEEDBACK_MS (520ms).
    await advanceTime(clock, answerCorrectly ? 320 : 560);
  }

  return {
    congruentCount,
    incongruentCount,
    ruleSwitchCount,
    finalLevel: staircase.level,
  };
}

describe('NoiseGateScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('transitions through the 2-step global/local interactive tutorial and skip cleanly', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <NoiseGateScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="navon-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-label'))).toHaveTextContent(
      'BIG SHAPE',
    );

    // Step 0: BIG SHAPE of Circle made of tiny Triangles -> tap Circle.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'circle')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-label'))).toHaveTextContent(
      'TINY SHAPES',
    );

    // Step 1: TINY SHAPES of same figure -> tap Triangle.
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'tutorial-choice', 'triangle')),
      'pressIn',
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial cleanly.
    await render(
      <NoiseGateScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="navon-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, shows Navon interference, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'navon-adaptive-high';

    await render(
      <NoiseGateScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveNoiseGateRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.congruentCount).toBeGreaterThan(0);
    expect(run.incongruentCount).toBeGreaterThan(0);
    expect(run.ruleSwitchCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (20/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-interference'))).toHaveTextContent(
      '+150 ms',
    );
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-interference-errors')),
    ).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('20');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.8);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      globalVsLocalEffectMs: number;
      interferenceErrorCount: number;
    };
    expect(raw.globalVsLocalEffectMs).toBe(150);
    expect(raw.interferenceErrorCount).toBe(0);
  });

  it('steps down on a low-accuracy Adaptive session, tracks wrong-scale interference errors, and persists lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'navon-adaptive-low';

    await render(
      <NoiseGateScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveNoiseGateRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.incongruentCount).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '0% (0/20)',
    );
    expect(
      screen.getByTestId(testId(GAME_ID, 'result-interference-errors')),
    ).toHaveTextContent(String(run.incongruentCount));

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as {
      level: string;
      challengeRating: number;
    };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.28);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(
      (persisted.session.rawResult as { interferenceErrorCount: number })
        .interferenceErrorCount,
    ).toBe(run.incongruentCount);
  });

  it('supports dev QA force-win persistence cleanly', async () => {
    const persister = makeSessionPersister();
    await render(
      <NoiseGateScreen
        clock={createFakeClock(0)}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="navon-qa"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
