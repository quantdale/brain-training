/**
 * FourfoldLinksScreen (`logic-word-connections`) screen regression tests.
 *
 * Covers guided tutorial + skip, `Groups 0/4` HUD indicator, selecting 4 words
 * & submitting (including One away!, duplicate protection, and solving groups),
 * adaptive run to Results persisting dynamic `challengeRating`, and narrow
 * `360px` viewport rendering without crash.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';

import type { CompleteSessionInput } from '@/db';
import { createInMemoryTutorialStore, testId } from '@/sdk';
import { clearSeenIds } from '@/sdk/seen-items';
import { makeCompletedTutorialStore, makeSessionPersister } from '@/test-utils';

import {
  GAME_ID,
  GAME_VERSION,
  adaptiveLevelFromRating,
  buildConnectionsBoard,
  computeAdaptiveConnectionsChallengeRating,
} from '../engine';
import FourfoldLinksScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

describe('FourfoldLinksScreen', () => {
  beforeEach(() => {
    clearSeenIds(GAME_ID);
  });

  afterEach(() => {
    clearSeenIds(GAME_ID);
    jest.restoreAllMocks();
  });

  it('opens the tutorial on first play, validates One away! + solve, and supports skip', async () => {
    const { unmount } = await render(
      <FourfoldLinksScreen
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="conn-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Pick 3 fruits + 1 decoy -> One away! feedback.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'lemon')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'lime')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'mango')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'anchor')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-submit')));

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toHaveTextContent(
      /One away!/,
    );

    // Swap ANCHOR for PEACH and submit -> unlocks Start Playing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'anchor')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-tile', 'peach')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-submit')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Skip path closes tutorial directly to intro start.
    await render(
      <FourfoldLinksScreen
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="conn-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('shows Groups 0/4 HUD, evaluates 4-word submissions, guards duplicate guesses, and locks solved banners', async () => {
    const seed = 'conn-submit-flow';
    const expectedBoard = buildConnectionsBoard(seed, 'normal', undefined, []);

    await render(
      <FourfoldLinksScreen
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'groups-hud'))).toHaveTextContent('Groups 0/4');
    expect(screen.getByTestId(testId(GAME_ID, 'mistakes-remaining'))).toHaveTextContent(
      '4 mistakes left',
    );

    // Select 3 from group 0 + 1 from group 1 -> One away! & 3 mistakes left.
    const group0 = expectedBoard.groups[0];
    const group1 = expectedBoard.groups[1];
    for (const word of [group0.words[0], group0.words[1], group0.words[2], group1.words[0]]) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', word.toLowerCase())));
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));

    expect(screen.getByTestId(testId(GAME_ID, 'feedback-toast'))).toHaveTextContent('One away!');
    expect(screen.getByTestId(testId(GAME_ID, 'mistakes-remaining'))).toHaveTextContent(
      '3 mistakes left',
    );

    // Re-submitting the identical wrong combination shows "Already tried" without costing a life.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-toast'))).toHaveTextContent(
      'Already tried',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'mistakes-remaining'))).toHaveTextContent(
      '3 mistakes left',
    );

    // Clear selection, select all 4 words of group 0, and submit -> solved banner + Groups 1/4.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'clear')));
    for (const word of group0.words) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', word.toLowerCase())));
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));

    expect(screen.getByTestId(testId(GAME_ID, 'solved-group', group0.id))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'groups-hud'))).toHaveTextContent('Groups 1/4');
  });

  it('completes an Adaptive sweep to Results and persists dynamic challengeRating', async () => {
    const seed = 'conn-adaptive-sweep';
    const adaptiveRating = 0.85;
    const expectedLevel = adaptiveLevelFromRating(adaptiveRating);
    const expectedBoard = buildConnectionsBoard(seed, 'adaptive', expectedLevel, []);
    const persister = makeSessionPersister();

    await render(
      <FourfoldLinksScreen
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        adaptiveRating={adaptiveRating}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'groups-hud'))).toHaveTextContent('Groups 0/4');

    for (let gIdx = 0; gIdx < expectedBoard.groups.length; gIdx += 1) {
      const group = expectedBoard.groups[gIdx];
      for (const word of group.words) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', word.toLowerCase())));
      }
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
      expect(screen.getByTestId(testId(GAME_ID, 'groups-hud'))).toHaveTextContent(
        `Groups ${gIdx + 1}/4`,
      );
    }

    expect(screen.getByTestId(testId(GAME_ID, 'board-complete'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'see-results')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'groups-solved'))).toHaveTextContent('4/4');
    expect(screen.getByTestId(testId(GAME_ID, 'mistakes-left'))).toHaveTextContent(
      `${expectedBoard.maxMistakes}/${expectedBoard.maxMistakes}`,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'one-away-count'))).toHaveTextContent('0');
    expect(screen.getByTestId(testId(GAME_ID, 'score-final'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    const expectedRating = computeAdaptiveConnectionsChallengeRating({
      adaptiveLevel: expectedLevel,
      board: expectedBoard,
      solvedGroups: expectedBoard.groups,
      mistakesRemaining: expectedBoard.maxMistakes,
      maxMistakes: expectedBoard.maxMistakes,
      lifelineGranted: false,
    });

    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeCloseTo(expectedRating, 3);
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(persisted.session.normalizedResult).toBe(1);
  });

  it('renders cleanly at a narrow 360px viewport without crashing', async () => {
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 360,
      height: 640,
      scale: 2,
      fontScale: 1,
    });

    const seed = 'conn-viewport-360';
    const expectedBoard = buildConnectionsBoard(seed, 'normal', undefined, []);

    await render(
      <FourfoldLinksScreen
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={makeSessionPersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'board'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'groups-hud'))).toHaveTextContent('Groups 0/4');
    expect(screen.getByTestId(testId(GAME_ID, 'grid'))).toBeOnTheScreen();
    for (const tile of expectedBoard.tiles) {
      expect(
        screen.getByTestId(testId(GAME_ID, 'tile', tile.word.toLowerCase())),
      ).toBeOnTheScreen();
    }
    expect(screen.getByTestId(testId(GAME_ID, 'submit'))).toBeOnTheScreen();
  });
});
