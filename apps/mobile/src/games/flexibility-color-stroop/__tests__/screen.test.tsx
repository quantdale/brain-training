/**
 * ColorStroopScreen integration tests.
 *
 * Renders the real screen with injected seams and drives the full game loop.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';

import ColorStroopScreen, { FEEDBACK_AUTO_ADVANCE_MS } from '../screen';
import type { SessionPersistence } from '../session';
import { GAME_ID, STROOP_COLOR_SYMBOL, STROOP_COLORS } from '../types';
import type { ColorStroopRawResult } from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Tutorial store that already completed the tutorial (skips first-play). */
function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(
    async (input: CompleteSessionInput) => ({
      session: input.session,
      ledgerEntry: null,
      balance: 0,
    }),
  );
  return { completeSession } as SessionPersistence & { completeSession: jest.Mock };
}

async function renderScreen(options: {
  seed?: string;
  store?: ReturnType<typeof createInMemoryTutorialStore>;
  clock?: ReturnType<typeof createFakeClock>;
  persister?: ReturnType<typeof makePersister>;
} = {}) {
  const clock = options.clock ?? createFakeClock(0);
  const store = options.store ?? completedStore();
  const persister = options.persister ?? makePersister();
  const result = await render(
    <ColorStroopScreen
      clock={clock}
      tutorialStore={store}
      sessionSeed={options.seed ?? 'screen-test-seed'}
      persistSession={persister}
    />,
  );
  return { clock, store, persister, result };
}

describe('ColorStroopScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders the intro with difficulty options and starts a session', async () => {
    await renderScreen({ seed: 'intro' });

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'help'))).toBeOnTheScreen();
    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive']) {
      expect(screen.getByTestId(testId(GAME_ID, 'difficulty', level))).toBeOnTheScreen();
    }

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'expert')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'stimulus'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'trial', '1'))).toBeOnTheScreen();
  });

  it('opens the interactive 3-trial tutorial on first play, completes it, and does not reopen it', async () => {
    const store = createInMemoryTutorialStore();
    const { result } = await renderScreen({ seed: 'tut', store });

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    // Trial 1 (INK): BLUE in red ink → wrong tap stays on step 1, red advances.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-answers-blue')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-step'))).toHaveTextContent('Practice 1/3');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-answers-red')));
    // Trial 2 (INK): GREEN in yellow ink → yellow advances.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-step'))).toHaveTextContent('Practice 2/3');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-answers-yellow')));
    // Trial 3 (WORD): GREEN in blue ink → green completes practice.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-step'))).toHaveTextContent('Practice 3/3');
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-answers-green')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));

    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    // A fresh mount with the same store must not reopen the tutorial.
    await result.unmount();
    await render(<ColorStroopScreen clock={createFakeClock()} tutorialStore={store} sessionSeed="tut" />);
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a normal session and shows correct feedback', async () => {
    const seed = 'screen-play';
    await renderScreen({ seed });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus'))).toBeOnTheScreen();

    // Play through one trial.
    const firstTrial = screen.getByTestId(testId(GAME_ID, 'stimulus'));
    expect(firstTrial).toBeOnTheScreen();

    // Tap the first answer button (always available).
    const answerButton = screen.getByTestId(testId(GAME_ID, 'answer-buttons-red'));
    await fireEvent.press(answerButton);

    expect(screen.getByTestId(testId(GAME_ID, 'feedback'))).toBeOnTheScreen();
  });

  it('force-win ends the session as a perfect run and marks it forced', async () => {
    const { persister } = await renderScreen({ seed: 'qa-win' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'forced-badge'))).toBeOnTheScreen();
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect((input.session.rawResult as ColorStroopRawResult).forced).toBe(true);
  });

  it('force-lose ends the session as a failed run', async () => {
    const { persister } = await renderScreen({ seed: 'qa-lose' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-lose')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'correct-trials'))).toHaveTextContent('0/1');
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect((input.session.rawResult as ColorStroopRawResult).forced).toBe(true);
  });

  it('a stimulus timeout scores the trial wrong and the session continues', async () => {
    // Regression: the stimulus timer used to dispatch a session-wide timeout
    // that jumped straight to results on the first slow trial.
    const { clock } = await renderScreen({ seed: 'timeout-flow' });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus'))).toBeOnTheScreen();

    // Let the stimulus window lapse without answering (1500 ms on normal).
    await act(async () => {
      clock.advance(1500);
      jest.advanceTimersByTime(1500);
    });

    expect(screen.getByTestId(testId(GAME_ID, 'feedback'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'results'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'feedback'))).toHaveTextContent(/Time's up!/);

    // Feedback auto-advances cleanly without requiring a manual Next tap.
    await act(async () => {
      clock.advance(350);
      jest.advanceTimersByTime(350);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'trial', '2'))).toBeOnTheScreen();
  });

  it('the rule-flip banner auto-advances to the next stimulus', async () => {
    // Regression: the flipCue phase had no continue affordance in the UI and
    // dead-ended the session at the first rule flip.
    const { clock } = await renderScreen({ seed: 'flip-flow' });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'expert'))); // flips every 2 trials
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    for (let i = 0; i < 2; i += 1) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'answer-buttons-red')));
      expect(screen.queryByTestId(testId(GAME_ID, 'next-trial'))).toBeNull();
      await act(async () => {
        clock.advance(FEEDBACK_AUTO_ADVANCE_MS);
        jest.advanceTimersByTime(FEEDBACK_AUTO_ADVANCE_MS);
      });
    }
    expect(screen.getByTestId(testId(GAME_ID, 'flip-cue'))).toBeOnTheScreen();

    await act(async () => {
      clock.advance(1500);
      jest.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId(testId(GAME_ID, 'flip-cue'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus'))).toBeOnTheScreen();
  });
  it('persists the final adaptive challenge rating in the session record', async () => {
    // Regression: the record difficulty kept the SDK adaptive baseline (0.5)
    // instead of the computed final challenge rating.
    const { persister } = await renderScreen({ seed: 'adaptive-rating' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as ColorStroopRawResult;
    const difficulty = input.session.difficulty as { challengeRating: number };
    expect(difficulty.challengeRating).toBeCloseTo(raw.challengeRating);
    expect(difficulty.challengeRating).not.toBe(0.5);
  });

  it('renders distinct CVD geometric micro-symbols on stimulus ink cue and answer tiles and responds on pressIn', async () => {
    await renderScreen({ seed: 'cvd-and-pressin' });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(
      screen.getByTestId(testId(GAME_ID, 'stimulus-ink-symbol'), {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();
    const seenSymbols = new Set<string>();
    for (const color of STROOP_COLORS) {
      const symbolNode = screen.getByTestId(
        `${testId(GAME_ID, 'answer-buttons')}-${color}-symbol`,
        { includeHiddenElements: true },
      );
      expect(symbolNode).toHaveTextContent(STROOP_COLOR_SYMBOL[color]);
      seenSymbols.add(STROOP_COLOR_SYMBOL[color]);
    }
    expect(seenSymbols.size).toBe(4);

    // Physical pressIn + press deduplicates to one submission and advances immediately without lift delay.
    const redBtn = screen.getByTestId(testId(GAME_ID, 'answer-buttons-red'));
    await fireEvent(redBtn, 'pressIn');
    await fireEvent.press(redBtn);
    expect(screen.getByTestId(testId(GAME_ID, 'feedback'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'next-trial'))).toBeNull();
  });
});
