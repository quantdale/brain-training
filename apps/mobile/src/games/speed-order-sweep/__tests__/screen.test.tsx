/**
 * OrderSweepScreen regression tests.
 *
 * The game previously had no screen-level suite; this file pins the screen's
 * finalization wiring (the shared rating pipeline reads the persisted
 * `difficulty.challengeRating`, so adaptive sessions must store the computed
 * final challenge, not the SDK baseline).
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, createRng, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';

import { ADAPTIVE_PARAMS, ORDER_SWEEP_DIFFICULTY_PARAMS } from '../difficulty';
import { generateRound } from '../generator';
import OrderSweepScreen, { ROUND_ADVANCE_DELAY_MS } from '../screen';
import type { SessionPersistence } from '../session';
import { GAME_ID } from '../types';
import type { OrderSweepRawResult } from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(async (input: CompleteSessionInput) => ({
    session: input.session,
    ledgerEntry: null,
    balance: 0,
  }));
  return { completeSession } as SessionPersistence & { completeSession: jest.Mock };
}

async function renderScreen(seed: string) {
  const clock = createFakeClock(0);
  const persister = makePersister();
  const result = await render(
    <OrderSweepScreen
      clock={clock}
      tutorialStore={completedStore()}
      sessionSeed={seed}
      persistSession={persister}
    />,
  );
  return { clock, persister, result };
}

describe('OrderSweepScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('persists the final adaptive challenge rating in the session record', async () => {
    // Regression: the record difficulty kept the SDK adaptive baseline (0.5)
    // instead of the computed final rating read by the shared rating pipeline.
    const seed = 'adaptive-rating';
    const { clock, persister } = await renderScreen(seed);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Perfect sweep of round 0: the adaptive window shrinks 8000 → 7250 ms.
    const round = generateRound({
      rng: createRng(seed),
      roundIndex: 0,
      count: ADAPTIVE_PARAMS.count,
      columns: ADAPTIVE_PARAMS.columns,
      maxValue: ADAPTIVE_PARAMS.maxValue,
    });
    for (const value of round.order) {
      await fireEvent(
        screen.getByTestId(testId(GAME_ID, 'token', String(value))),
        'pressIn',
      );
    }
    // Copy bug fix: reports the NEXT shrunk window (7250 ms), not the old 8000 ms.
    expect(screen.getByTestId(testId(GAME_ID, 'round-window-note'))).toHaveTextContent(
      /7250 ms/,
    );
    // No manual Next button; auto-advances after the short non-blocking pulse.
    expect(screen.queryByTestId(testId(GAME_ID, 'next-round'))).toBeNull();
    await act(async () => {
      clock.advance(ROUND_ADVANCE_DELAY_MS);
      jest.advanceTimersByTime(ROUND_ADVANCE_DELAY_MS);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'round', '2'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as OrderSweepRawResult;
    const difficulty = input.session.difficulty as { challengeRating: number };
    // 7250 ms over [4000, 10000], neutral 8000 ms → 0.5 + 0.5·750/4000.
    expect(raw.challengeRating).toBeCloseTo(0.59375);
    expect(difficulty.challengeRating).toBeCloseTo(raw.challengeRating);
  });

  it('deduplicates physical onPressIn followed by onPress on the same wrong token and draws the SVG sweep trail', async () => {
    const seed = 'dedupe-and-trail';
    await renderScreen(seed);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    const round = generateRound({
      rng: createRng(seed),
      roundIndex: 0,
      count: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.count,
      columns: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.columns,
      maxValue: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.maxValue,
    });

    // Wrong tap via pressIn + press must count once, not twice.
    const wrongBtn = screen.getByTestId(
      testId(GAME_ID, 'token', String(round.order[round.order.length - 1])),
    );
    await fireEvent(wrongBtn, 'pressIn');
    await fireEvent.press(wrongBtn);

    // Sweep the board to see round-result wrong tap count and SVG trail.
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'token', String(round.order[0]))), 'pressIn');
    expect(
      screen.queryByTestId(`${testId(GAME_ID, 'grid')}.sweep-trail`, {
        includeHiddenElements: true,
      }),
    ).toBeNull();
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'token', String(round.order[1]))), 'pressIn');
    expect(
      screen.getByTestId(`${testId(GAME_ID, 'grid')}.sweep-trail`, {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();

    for (let i = 2; i < round.order.length; i += 1) {
      await fireEvent(
        screen.getByTestId(testId(GAME_ID, 'token', String(round.order[i]))),
        'pressIn',
      );
    }
    expect(screen.getByTestId(testId(GAME_ID, 'round-result'))).toHaveTextContent(/1 wrong tap(?!s)/);
  });

  it('resolves as expired at the exact >= deadline tie boundary when tap arrives before timer', async () => {
    const seed = 'exact-tie-boundary';
    const { clock } = await renderScreen(seed);
    const round = generateRound({
      rng: createRng(seed),
      roundIndex: 0,
      count: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.count,
      columns: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.columns,
      maxValue: ORDER_SWEEP_DIFFICULTY_PARAMS.normal.maxValue,
    });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    // Advance clock ONLY to exact deadlineMs (expiry timer has not fired yet).
    await act(async () => {
      clock.advance(ORDER_SWEEP_DIFFICULTY_PARAMS.normal.initialWindowMs);
    });
    await fireEvent(
      screen.getByTestId(testId(GAME_ID, 'token', String(round.order[0]))),
      'pressIn',
    );
    expect(screen.getByTestId(testId(GAME_ID, 'round-failed'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'verdict')).props.accessibilityLabel).toBe(
      'Last round: missed',
    );
  });

  it('displays Wrong taps and does not report 100% Accuracy when wrongTaps > 0', async () => {
    const seed = 'wrong-taps-results';
    const { clock } = await renderScreen(seed);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'easy')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const easy = ORDER_SWEEP_DIFFICULTY_PARAMS.easy;
    for (let r = 0; r < easy.rounds; r += 1) {
      const round = generateRound({
        rng: createRng(seed),
        roundIndex: r,
        count: easy.count,
        columns: easy.columns,
        maxValue: easy.maxValue,
      });
      if (r === 0) {
        // Deliberately tap a wrong number before sweeping cleanly.
        await fireEvent(
          screen.getByTestId(testId(GAME_ID, 'token', String(round.order[round.order.length - 1]))),
          'pressIn',
        );
      }
      for (const value of round.order) {
        await fireEvent(
          screen.getByTestId(testId(GAME_ID, 'token', String(value))),
          'pressIn',
        );
      }
      await act(async () => {
        clock.advance(ROUND_ADVANCE_DELAY_MS);
        jest.advanceTimersByTime(ROUND_ADVANCE_DELAY_MS);
      });
    }

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'wrong-taps'))).toHaveTextContent('1');
    expect(screen.getByTestId(testId(GAME_ID, 'accuracy'))).not.toHaveTextContent('100%');
  });
});
