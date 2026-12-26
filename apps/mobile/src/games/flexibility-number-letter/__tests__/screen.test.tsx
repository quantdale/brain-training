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
  GLYPH_SHIFT_ADAPTIVE_START_LEVEL,
  createGlyphShiftStaircase,
  difficultyConfigFor,
  generateAdaptiveGlyphShiftRound,
  oppositeSide,
  stepGlyphShiftStaircase,
  type GlyphShiftRound,
} from '../engine';
import GlyphShiftScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 20-round Adaptive Glyph Shift run via response paddles `onPressIn`. */
async function playFullAdaptiveGlyphShiftRun(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
}) {
  const { seed, clock, answerCorrectly } = options;
  const totalRounds = difficultyConfigFor('adaptive').rounds;

  let staircase = createGlyphShiftStaircase(GLYPH_SHIFT_ADAPTIVE_START_LEVEL);
  const rounds: GlyphShiftRound[] = [];
  let switchCount = 0;
  let stayCount = 0;

  for (let i = 0; i < totalRounds; i += 1) {
    const round = generateAdaptiveGlyphShiftRound(seed, i, staircase.level, rounds);
    rounds.push(round);

    if (round.isSwitch) switchCount += 1;
    else if (round.isStay) stayCount += 1;

    expect(screen.getByTestId(testId(GAME_ID, 'aurora-grid'))).toBeOnTheScreen();

    // Deterministic 200ms switch cost (420ms stay, 620ms switch).
    const rtMs = round.isSwitch ? 620 : 420;
    await advanceTime(clock, rtMs);

    const side = answerCorrectly ? round.expectedSide : oppositeSide(round.expectedSide);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'paddle', side)), 'pressIn');
    expect(screen.getByTestId(testId(GAME_ID, 'round-feedback'))).toBeOnTheScreen();

    staircase = stepGlyphShiftStaircase(staircase, answerCorrectly);

    // Advance past CORRECT_FEEDBACK_MS (260ms) or MISS_FEEDBACK_MS (460ms).
    await advanceTime(clock, answerCorrectly ? 300 : 500);
  }

  return { switchCount, stayCount, settledLevel: staircase.level };
}

describe('GlyphShiftScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('completes the 2-step interactive tutorial (top-left A 6 -> Left, bottom-right A 6 -> Right) and supports Skip', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <GlyphShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="glyph-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-aurora-grid'))).toBeOnTheScreen();

    // Step 0: A 6 in top-left -> judge LETTER -> A is Vowel -> tap Left.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'left')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 1: A 6 in bottom-right -> judge NUMBER -> 6 is Even -> tap Right.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'tutorial-paddle', 'right')), 'pressIn');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip closes the tutorial cleanly.
    await render(
      <GlyphShiftScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="glyph-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays an Adaptive high-accuracy session via onPressIn, displays Switch cost in Results, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'glyph-adaptive-high';

    await render(
      <GlyphShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveGlyphShiftRun({
      seed,
      clock,
      answerCorrectly: true,
    });
    expect(run.switchCount).toBeGreaterThan(0);
    expect(run.stayCount).toBeGreaterThan(0);
    expect(run.settledLevel).toBe(6);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      '100% (20/20)',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-mean-rt'))).toBeOnTheScreen();
    expect(screen.getByText('Switch cost')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toHaveTextContent(
      '+200 ms',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-stay-accuracy'))).toHaveTextContent(
      '100%',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-best-streak'))).toHaveTextContent('20');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.85);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    expect((persisted.session.rawResult as { switchCostMs: number }).switchCostMs).toBe(200);
  });

  it('steps down on a low-accuracy Adaptive session and persists a lower challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'glyph-adaptive-low';

    await render(
      <GlyphShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const run = await playFullAdaptiveGlyphShiftRun({
      seed,
      clock,
      answerCorrectly: false,
    });
    expect(run.settledLevel).toBe(0);

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent('0% (0/20)');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.25);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.16);
  });

  it('supports pause/resume and dev QA force-complete persistence without duplicate score testIDs', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();

    await render(
      <GlyphShiftScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="glyph-qa-pause"
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'aurora-grid'))).toBeOnTheScreen();

    // Pause and resume via shared GameHost controls.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    await advanceTime(clock, 5_000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    expect(screen.getByTestId(testId(GAME_ID, 'aurora-grid'))).toBeOnTheScreen();

    // Force-win via dev-only QaPanelShell.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getAllByTestId(testId(GAME_ID, 'result-score'))).toHaveLength(1);
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toBeOnTheScreen();
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
  });
});
