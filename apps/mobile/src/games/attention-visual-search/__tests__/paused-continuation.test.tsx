import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';
import GameScreen from '../screen';
import { visualSearchGameReducer as reduce } from '../reducer';
import { createInitialVisualSearchState, continuationStamp, GAME_ID } from '../types';
import type { VisualSearchGameState } from '../types';
import type { SessionPersistence } from '../session';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), replace: jest.fn() }),
}));

const SEED = '077-paused-next';
function start(sessionId = 'session'): VisualSearchGameState {
  return reduce(createInitialVisualSearchState(), {
    type: 'start-session', seed: SEED, sessionId, startedAtMs: 0, nowMs: 0,
  });
}

function nextAction(state: VisualSearchGameState) {
  return {
    type: 'next-round' as const,
    stamp: continuationStamp(state),
  };
}

function finishRound(state: VisualSearchGameState): VisualSearchGameState {
  return reduce(state, { type: 'tap-tile', index: state.targetIndex, nowMs: 100 });
}

function failRound(state: VisualSearchGameState): VisualSearchGameState {
  const wrong = (state.targetIndex + 1) % state.gridSize;
  return reduce(state, { type: 'tap-tile', index: wrong, nowMs: 100 });
}

async function press(part: string, index = '') {
  await fireEvent.press(screen.getByTestId(testId(GAME_ID, part, index)));
}

async function playFailedRound(state: VisualSearchGameState, _clock: ReturnType<typeof createFakeClock>) {
  const wrong = (state.targetIndex + 1) % state.gridSize;
  await press('tile', String(wrong));
  expect(screen.getByTestId(testId(GAME_ID, 'next-round'))).toBeOnTheScreen();
}

function capturePress(part: string) {
  let fiber = screen.getByTestId(testId(GAME_ID, part)).unstable_fiber;
  while (fiber !== null) {
    const onPress = fiber.memoizedProps?.onPress;
    if (typeof onPress === 'function') return onPress as () => void;
    fiber = fiber.return;
  }
  throw new Error('Missing actual Next press callback');
}

async function renderGame() {
  const clock = createFakeClock(0);
  const tutorialStore = createInMemoryTutorialStore();
  tutorialStore.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  const persistSession: SessionPersistence = {
    completeSession: jest.fn(async (input: CompleteSessionInput) => ({
      session: input.session, ledgerEntry: null, balance: 0, rating: null, completionOutcome: null,
    })),
  };
  await render(<GameScreen clock={clock} tutorialStore={tutorialStore} sessionSeed={SEED} persistSession={persistSession} />);
  await press('start');
  return clock;
}

describe('result continuation ownership', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('keeps a completed round frozen while paused and requires a fresh continuation after resume', () => {
    const result = finishRound(start());
    expect(result.phase).toBe('roundResult');
    const oldNext = nextAction(result);
    const paused = reduce(result, { type: 'pause', nowMs: 100 });
    expect(paused.paused).toBe(true);
    expect(reduce(paused, oldNext)).toBe(paused);
    const resumed = reduce(paused, { type: 'resume', nowMs: 100 });
    expect(resumed.paused).toBe(false);
    expect(reduce(resumed, oldNext)).toBe(resumed);
    const next = reduce(resumed, nextAction(resumed));
    expect(next.roundIndex).toBe(1);
    expect(next.paused).toBe(false);
  });

  it('rejects an earlier round or session continuation when another result is displayed', () => {
    const first = finishRound(start());
    const oldNext = nextAction(first);
    const second = finishRound(reduce(first, oldNext));
    expect(second.phase).toBe('roundResult');
    expect(second.roundIndex).toBe(1);
    expect(reduce(second, oldNext)).toBe(second);
    const restarted = finishRound(start('other-session'));
    expect(reduce(restarted, oldNext)).toBe(restarted);
    expect(reduce(second, nextAction(second)).roundIndex).toBe(2);
  });

  it('retires the rendered Next across pause and later results, while fresh presses still advance', async () => {
    const clock = await renderGame();
    const first = failRound(start());
    await playFailedRound(start(), clock);
    const oldNext = capturePress('next-round');
    const pause = capturePress('pause');
    await act(async () => { pause(); oldNext(); });
    expect(screen.getByTestId(testId(GAME_ID, 'pause-overlay'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '1'), { includeHiddenElements: true })).toBeOnTheScreen();
    const resume = capturePress('resume');
    await act(async () => { resume(); oldNext(); });
    expect(screen.getByTestId(testId(GAME_ID, 'next-round'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '1'))).toBeOnTheScreen();
    await press('next-round');
    expect(screen.getByTestId(testId(GAME_ID, 'round', '2'))).toBeOnTheScreen();
    const secondStart = reduce(first, nextAction(first));
    await playFailedRound(secondStart, clock);
    await act(async () => oldNext());
    expect(screen.getByTestId(testId(GAME_ID, 'next-round'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '2'))).toBeOnTheScreen();
    await press('next-round');
    expect(screen.getByTestId(testId(GAME_ID, 'round', '3'))).toBeOnTheScreen();
  });
});
