/**
 * PrismSortScreen (`flexibility-must-sort`) screen regression tests.
 *
 * Covers compact viewport rule-banner layout, adaptive staircase + card timeout
 * guardrail, guided tutorial step completion, pause/resume timer & RT freeze,
 * CVD Warm/Cool temperature cue visibility, and Results `"Switch cost"` telemetry.
 */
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
  PRISM_ADAPTIVE_START_LEVEL,
  computePrismAdaptiveChallengeRating,
  createInitialPrismSortState,
  generatePrismDeck,
  getDifficultyConfig,
  prismSortReducer,
  stepPrismAdaptiveStaircase,
} from '../engine';
import PrismSortScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Matches FEEDBACK_ADVANCE_MS (240ms) in screen.tsx plus a small flush margin. */
const ADVANCE_FLUSH_MS = 260;

describe('PrismSortScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders rule banner without duplicate LEFT/RIGHT mapping pills while keeping both sanctuary bins interactive', async () => {
    const clock = createFakeClock(0);
    await render(
      <PrismSortScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed="compact-viewport"
        skipIntro
        persistSession={makeSessionPersister()}
      />,
    );
    await advanceTime(clock, 0);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-title'))).toBeOnTheScreen();
    // Redundant rule-banner mapping pills were removed; the bins carry the mapping.
    expect(screen.queryByText('← LEFT')).toBeNull();
    expect(screen.queryByText('RIGHT →')).toBeNull();

    const leftBin = screen.getByTestId(testId(GAME_ID, 'bin-left'));
    const rightBin = screen.getByTestId(testId(GAME_ID, 'bin-right'));
    expect(leftBin).toBeOnTheScreen();
    expect(rightBin).toBeOnTheScreen();

    await fireEvent.press(leftBin);
    expect(screen.getByTestId(testId(GAME_ID, 'sort-feedback'))).toBeOnTheScreen();
  });

  it('steps adaptive staircase 3-up/1-down, enforces card timeout guardrail, and computes dynamic challengeRating', () => {
    // 3-up on 3 consecutive correct answers
    let level = PRISM_ADAPTIVE_START_LEVEL;
    let run = 0;
    for (let i = 0; i < 3; i += 1) {
      const next = stepPrismAdaptiveStaircase(level, run, true);
      level = next.nextLevel;
      run = next.nextCorrectRun;
    }
    expect(level).toBe(PRISM_ADAPTIVE_START_LEVEL + 1);
    expect(run).toBe(0);

    // 1-down on a miss/timeout
    const dropped = stepPrismAdaptiveStaircase(level, 1, false);
    expect(dropped.nextLevel).toBe(PRISM_ADAPTIVE_START_LEVEL);
    expect(dropped.nextCorrectRun).toBe(0);

    // Card timeout guardrail records timeout + wrong and steps adaptive level down
    let state = prismSortReducer(createInitialPrismSortState('adaptive'), {
      type: 'start-session',
      sessionId: 's1',
      seed: 'timeout-seed',
      startedAtMs: 0,
      difficulty: 'adaptive',
    });
    state = prismSortReducer(state, { type: 'card-timeout' });
    expect(state.stats.timeouts).toBe(1);
    expect(state.stats.wrong).toBe(1);
    expect(state.adaptiveLevel).toBe(PRISM_ADAPTIVE_START_LEVEL - 1);
    expect(state.feedback?.timedOut).toBe(true);

    expect(computePrismAdaptiveChallengeRating(5, [2, 3, 4, 5])).toBeGreaterThan(0.75);
    expect(computePrismAdaptiveChallengeRating(0, [2, 1, 0, 0])).toBeLessThan(0.35);
  });

  it('completes the interactive tutorial step and transitions straight into live play', async () => {
    await render(
      <PrismSortScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="prism-tutorial-step"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Wrong sanctuary (Right/Cool for Coral Star) surfaces corrective feedback.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-bin-right')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toHaveTextContent(
      /Warm jewel/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-feedback-action'))).toBeNull();

    // Right sanctuary (Left/Warm) unlocks Start Playing and launches the board.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-bin-left')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
  });

  it('freezes the card timeout timer and reaction-time clock across pause and resume', async () => {
    const clock = createFakeClock(0);
    const seed = 'prism-pause-freeze';
    const deck = generatePrismDeck(seed, 'normal');
    const cardTimeoutMs = getDifficultyConfig('normal').cardTimeoutMs;

    await render(
      <PrismSortScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        initialDifficulty="normal"
        skipIntro
        persistSession={makeSessionPersister()}
      />,
    );
    await advanceTime(clock, 0);

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();

    // Spend 1000ms thinking, then pause.
    await advanceTime(clock, 1_000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();

    // Advance well past cardTimeoutMs while paused — must NOT trigger timeout.
    await advanceTime(clock, cardTimeoutMs * 4);
    expect(screen.queryByTestId(testId(GAME_ID, 'sort-feedback'))).toBeNull();

    // Resume and immediately sort the active card — RT must reflect only active 1000ms.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    expect(screen.queryByTestId(testId(GAME_ID, 'pause-overlay'))).toBeNull();

    const firstSide = deck[0].expectedSide;
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, firstSide === 'left' ? 'bin-left' : 'bin-right')),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'sort-feedback'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'last-rt'))).toHaveTextContent('1000ms');
  });

  it('shows the CVD Warm/Cool temperature cue strictly on Color-rule cards and hides it on Shape cards', async () => {
    const clock = createFakeClock(0);
    const seed = 'prism-cvd-cue';
    const deck = generatePrismDeck(seed, 'easy');

    await render(
      <PrismSortScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        initialDifficulty="easy"
        skipIntro
        persistSession={makeSessionPersister()}
      />,
    );
    await advanceTime(clock, 0);

    let sawColorCard = false;
    let sawShapeCard = false;

    for (const card of deck) {
      if (card.rule === 'color') {
        sawColorCard = true;
        expect(screen.getByTestId(testId(GAME_ID, 'cvd-temp-cue'))).toBeOnTheScreen();
      } else {
        sawShapeCard = true;
        expect(screen.queryByTestId(testId(GAME_ID, 'cvd-temp-cue'))).toBeNull();
      }

      if (sawColorCard && sawShapeCard) {
        break;
      }

      await advanceTime(clock, 300);
      await fireEvent.press(
        screen.getByTestId(
          testId(GAME_ID, card.expectedSide === 'left' ? 'bin-left' : 'bin-right'),
        ),
      );
      await advanceTime(clock, ADVANCE_FLUSH_MS);
    }

    expect(sawColorCard).toBe(true);
    expect(sawShapeCard).toBe(true);
  });

  it('renders and persists exact Switch cost on Results across stay and rule-flip trials', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'prism-switch-cost';
    const deck = generatePrismDeck(seed, 'easy');

    await render(
      <PrismSortScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        initialDifficulty="easy"
        skipIntro
        persistSession={persister}
      />,
    );
    await advanceTime(clock, 0);

    // Answer stay trials at 400ms and rule-flip trials at 900ms -> exact +500 ms switch cost.
    for (const card of deck) {
      const thinkMs = card.index > 0 && card.ruleJustFlipped ? 900 : 400;
      await advanceTime(clock, thinkMs);
      await fireEvent.press(
        screen.getByTestId(
          testId(GAME_ID, card.expectedSide === 'left' ? 'bin-left' : 'bin-right'),
        ),
      );
      await advanceTime(clock, ADVANCE_FLUSH_MS);
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-accuracy'))).toHaveTextContent(
      `100% (${deck.length}/${deck.length})`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByText('Switch cost')).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'result-switch-cost'))).toHaveTextContent('+500 ms');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = persisted.session.rawResult as {
      switchCostMs: number | null;
      switchAccuracy: number;
    };
    expect(raw.switchCostMs).toBe(500);
    expect(raw.switchAccuracy).toBe(1);
  });
});
