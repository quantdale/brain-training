/**
 * PR-17 regressions for Fast Math:
 * 1. Adaptive speed normalization uses mean per-problem `1 - elapsedMs / problemBudgetMs`
 *    (each problem's actual adaptive budget), NOT the initial difficulty budget.
 * 2. Crisp auto-advance sprint cadence (450ms hit, 1100ms miss; cancelled on pause).
 * 3. Keypad triggers `onPressIn` haptics (with `onPress` fallback).
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  createFakeClock,
  createInMemoryTutorialStore,
  createRng,
  liveAudioHaptics,
  testId,
} from '@/sdk';
import type { CompleteSessionInput } from '@/db';

import { MATH_DIFFICULTY_PARAMS, mathParamsFromProfile } from '../difficulty';
import { generateSessionProblems } from '../generator';
import { mathGameReducer } from '../reducer';
import { normalizeMathResult, problemSpeedFactor } from '../scoring';
import MathScreen, { AUTO_ADVANCE_HIT_MS, AUTO_ADVANCE_MISS_MS } from '../screen';
import { buildMathRawResult } from '../session';
import type { SessionPersistence } from '../session';
import {
  GAME_ID,
  continuationStamp,
  createInitialMathState,
} from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, {
    completed: true,
    replayRequested: false,
    version: '1.0.0',
  });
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

describe('PR-17: Fast Math adaptive speed normalization, auto-advance, and keypad haptics', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('normalizes Adaptive speed from each problem actual problemBudgetMs', () => {
    let state = createInitialMathState();
    state = mathGameReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = mathGameReducer(state, {
      type: 'start-session',
      seed: 'pr17-adaptive',
      sessionId: 's-pr17',
      startedAtMs: 0,
    });

    const expectedSpeeds: number[] = [];
    let clockMs = 0;
    const initialBudget = state.problemBudgetMs;
    let sawDifferentBudget = false;

    while (state.phase === 'problem') {
      const budget = state.problemBudgetMs;
      if (budget !== initialBudget) {
        sawDifferentBudget = true;
      }
      // Answer every problem at half its own budget → exact per-problem speed = 0.5.
      const elapsed = Math.floor(budget / 2);
      clockMs += elapsed;
      expectedSpeeds.push(problemSpeedFactor(elapsed, budget));
      for (const d of String(state.problem!.answer)) {
        state = mathGameReducer(state, { type: 'digit', digit: Number(d) });
      }
      state = mathGameReducer(state, { type: 'submit-answer', atActiveMs: clockMs });
      expect(state.outcome).toBe('correct');
      state = mathGameReducer(state, {
        type: 'next-problem',
        startedAtActiveMs: clockMs,
        stamp: continuationStamp(state),
      });
    }

    expect(state.phase).toBe('results');
    expect(sawDifferentBudget).toBe(true);

    const raw = buildMathRawResult({
      gameVersion: '1.4.0',
      generatorVersion: '1.3.0',
      scoringVersion: '1.2.0',
      difficulty: 'adaptive',
      params: mathParamsFromProfile(state.profile!),
      challengeRating: 0.9,
      seed: 'pr17-adaptive',
      stats: state.stats,
      forced: false,
      startedAtMs: 0,
      activeDurationMs: clockMs,
      pausedDurationMs: 0,
    });
    const expectedMeanSpeed =
      expectedSpeeds.reduce((sum, v) => sum + v, 0) / expectedSpeeds.length;
    expect(raw.meanSpeedFactor).toBeCloseTo(expectedMeanSpeed, 6);

    const normalized = normalizeMathResult(raw, {
      gameId: GAME_ID,
      difficulty: 'adaptive',
      durationMs: clockMs,
    });
    // Accuracy = 1.0, speed = expectedMeanSpeed (~0.5) → normalized = 0.5 + 0.5 * speed (~0.75).
    expect(normalized.value).toBeCloseTo(0.5 + 0.5 * expectedMeanSpeed, 6);
    // Contrast with the old buggy formula that divided avgCorrectMs by the larger initialBudget:
    const buggySpeed = 1 - (raw.avgCorrectMs ?? 0) / initialBudget;
    expect(Math.abs(expectedMeanSpeed - buggySpeed)).toBeGreaterThan(0.05);
  });

  it('auto-advances after 450ms on hit and 1100ms on miss', async () => {
    const seed = 'pr17-cadence';
    const clock = createFakeClock(0);
    await render(
      <MathScreen
        clock={clock}
        tutorialStore={completedStore()}
        sessionSeed={seed}
        persistSession={makePersister()}
      />,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    const problems = generateSessionProblems(createRng(seed), MATH_DIFFICULTY_PARAMS.normal);

    // Hit on problem 1 → stays on feedback before 450ms, auto-advances at 450ms.
    for (const d of String(problems[0].answer)) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'digit', d)));
    }
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-correct'))).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(AUTO_ADVANCE_HIT_MS - 1);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-correct'))).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'problem', '2'))).toBeOnTheScreen();

    // Miss on problem 2 ('0' is never a valid answer) → auto-advances at 1100ms.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'digit', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-incorrect'))).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(AUTO_ADVANCE_MISS_MS - 1);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'feedback-incorrect'))).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'problem', '3'))).toBeOnTheScreen();
  });

  it('fires keypad haptic on pressIn without double-firing on press, and falls back on press-only', async () => {
    const hapticSpy = jest.spyOn(liveAudioHaptics, 'haptic');
    await render(
      <MathScreen
        clock={createFakeClock(0)}
        tutorialStore={completedStore()}
        sessionSeed="pr17-haptics"
        persistSession={makePersister()}
      />,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    hapticSpy.mockClear();

    const key1 = screen.getByTestId(testId(GAME_ID, 'digit', '1'));
    // Finger-down triggers haptic immediately; subsequent press does not double-fire.
    await fireEvent(key1, 'pressIn');
    expect(hapticSpy).toHaveBeenCalledTimes(1);
    expect(hapticSpy).toHaveBeenCalledWith('light');
    await fireEvent.press(key1);
    expect(hapticSpy).toHaveBeenCalledTimes(1);

    // Fallback: press-only (e.g. accessibility activation) still fires once.
    hapticSpy.mockClear();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'digit', '2')));
    expect(hapticSpy).toHaveBeenCalledTimes(1);
    expect(hapticSpy).toHaveBeenCalledWith('light');
  });
});
