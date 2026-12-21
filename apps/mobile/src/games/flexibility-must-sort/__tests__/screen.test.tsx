/**
 * PrismSortScreen (`flexibility-must-sort`) viewport & rule-banner regression tests.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';

import { GAME_ID, GAME_VERSION } from '../engine';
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
});
