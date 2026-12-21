/**
 * PrismSortScreen (`flexibility-must-sort`) viewport & rule-banner regression tests.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  PRISM_ADAPTIVE_START_LEVEL,
  computePrismAdaptiveChallengeRating,
  createInitialPrismSortState,
  prismSortReducer,
  stepPrismAdaptiveStaircase,
} from '../engine';
import PrismSortScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, {
    completed: true,
    replayRequested: false,
    version: GAME_VERSION,
  });
  return store;
}

describe('PrismSortScreen compact viewport layout', () => {
  it('renders rule banner without duplicate LEFT/RIGHT mapping pills while keeping both sanctuary bins interactive', async () => {
    await render(
      <PrismSortScreen
        clock={createFakeClock(0)}
        tutorialStore={completedStore()}
        sessionSeed="compact-viewport"
        skipIntro
      />,
    );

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
});
