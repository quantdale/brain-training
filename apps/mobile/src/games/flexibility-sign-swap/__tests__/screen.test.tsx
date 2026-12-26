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
  SIGN_SWAP_ADAPTIVE_START_LEVEL,
  createSignSwapStaircase,
  difficultyConfigFor,
  generateAdaptiveSignSwapRound,
  stepSignSwapStaircase,
  type SignSwapRound,
} from '../engine';
import OperatorFlipScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 14-round Adaptive Operator Flip run via keycap `onPressIn`. */
async function playFullAdaptiveSignSwapRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  mode: 'all-correct' | 'literal-trap-all-wrong';
}) {
  const { seed, clock, mode } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createSignSwapStaircase(SIGN_SWAP_ADAPTIVE_START_LEVEL);
  const rounds: SignSwapRound[] = [];
  let switchCount = 0;
  let stayCount = 0;
  let literalTrapsTriggered = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveSignSwapRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isRuleSwitch) switchCount += 1;
    else if (round.isRuleStay) stayCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'aurora-stage'))).toBeOnTheScreen();

    // Deterministic 220ms switch cost (900ms stay, 1120ms switch).
    const rtMs = round.isRuleSwitch ? 1120 : 900;
    await advanceTime(clock, rtMs);

    let choice: number;
    const isCorrect = mode === 'all-correct';
    if (isCorrect) {
      choice = round.trueAnswer;
    } else if (round.hasLiteralTrap) {
      choice = round.literalAnswer;
      literalTrapsTriggered += 1;
    } else {
      choice = round.choices.find((c) => c !== round.trueAnswer) ?? round.choices[0];
    }

    await fireEvent(screen.getByTestId(testId(GAME_ID, 'choice', String(choice))), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepSignSwapStaircase(staircase, isCorrect);

    // Advance past CORRECT_FEEDBACK_MS (280ms) or MISS_FEEDBACK_MS (560ms).
    await advanceTime(clock, isCorrect ? 320 : 600);
  }

  return { switchCount, stayCount, literalTrapsTriggered, settledLevel: staircase.level };
}

describe('OperatorFlipScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (9+4 -> 5 under +->−, 6+3 -> 18 under +->×) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <OperatorFlipScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="flip-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-aurora-stage'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-badge'))).toHaveTextContent(
      'SWAP: + MEANS −',
    );

    // Step 0: tap literal trap (13) first to verify guidance, then tap true answer (5).
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '13')), 'pressIn');
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '5')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: SWAP: + MEANS × on 6 + 3 = ? -> tap 18.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-rule-badge'))).toHaveTextContent(
      'SWAP: + MEANS ×',
    );
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-choice', '18')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip closes the tutorial cleanly.
    await render(
      <OperatorFlipScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="flip-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session, surfaces swapAccuracy/literalTraps/switchCostMs, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flip-adaptive-high';

    await render(
      <OperatorFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSignSwapRun({
      seed,
      clock,
      mode: 'all-correct',
    });
    expect(run.switchCount).toBeGreaterThan(0);
    expect(run.stayCount).toBeGreaterThan(0);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (14/14)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-swap-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'result-literal-traps'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toHaveTextContent(
      '+220 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('14');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    const raw = persisted.session.rawResult as {
      swapAccuracy: number;
      literalTrapCount: number;
      switchCostMs: number;
    };
    expect(raw.swapAccuracy).toBe(1);
    expect(raw.literalTrapCount).toBe(0);
    expect(raw.switchCostMs).toBe(220);
  });

  it('tracks literalTrapCount on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'flip-adaptive-low';

    await render(
      <OperatorFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveSignSwapRun({
      seed,
      clock,
      mode: 'literal-trap-all-wrong',
    });
    expect(run.settledLevel).toBe(0);
    expect(run.literalTrapsTriggered).toBeGreaterThan(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/14)');
    expect(screen.getByTestId(testId(GAME_ID, 'result-literal-traps'))).toHaveTextContent(
      String(run.literalTrapsTriggered),
    );

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
    expect(
      (persisted.session.rawResult as { literalTrapCount: number }).literalTrapCount,
    ).toBe(run.literalTrapsTriggered);
  });

  it('supports pause/resume and dev QA force-complete persistence without duplicate score testIDs', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <OperatorFlipScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="flip-qa-pause"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'aurora-stage'))).toBeOnTheScreen();

    // Pause and resume via shared GameHost controls.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    await advanceTime(clock, 5_000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    expect(screen.getByTestId(testId(GAME_ID, 'aurora-stage'))).toBeOnTheScreen();

    // Force-win via dev-only QaPanelShell.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getAllByTestId(testId(GAME_ID, 'result-score'))).toHaveLength(1);
    expect(screen.getByTestId(testId(GAME_ID, 'result-swap-accuracy'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-literal-traps'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
