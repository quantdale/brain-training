/**
 * PR-18 regressions for Equation Builder:
 * 1. Group + Undo must atomically remove both '(' and ')' — never leaving an
 *    orphan '('.
 * 2. Submit must never silently no-op: incomplete equations, non-exact
 *    division, and division by zero must surface a clear, actionable hint.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import { areParensBalanced, evaluateEquationWithReason } from '../evaluator';
import * as generator from '../generator';
import {
  canGroupTokens,
  mathEquationBuilderGameReducer,
  undoLastEquationToken,
} from '../reducer';
import MathEquationBuilderScreen from '../screen';
import { GAME_ID, createInitialMathEquationBuilderState } from '../types';
import type { MathEquationBuilderGameState } from '../types';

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

function startSession(seed = 'pr18-seed'): MathEquationBuilderGameState {
  let state = createInitialMathEquationBuilderState();
  state = mathEquationBuilderGameReducer(state, {
    type: 'select-difficulty',
    level: 'hard',
  });
  state = mathEquationBuilderGameReducer(state, {
    type: 'start-session',
    seed,
    sessionId: 'pr18-s1',
    startedAtMs: 0,
  });
  return state;
}

describe('PR-18: Equation Builder paren safety and non-silent submit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('ungroups both "(" and ")" atomically on Undo — zero orphan parens', () => {
    let state = startSession('pr18-group-undo');
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-number',
      numberIndex: 0,
      atActiveMs: 0,
    });
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-operator',
      operator: '+',
      atActiveMs: 0,
    });
    state = mathEquationBuilderGameReducer(state, {
      type: 'add-number',
      numberIndex: 1,
      atActiveMs: 0,
    });

    expect(canGroupTokens(state.equationTokens)).toBe(true);
    state = mathEquationBuilderGameReducer(state, { type: 'group', atActiveMs: 0 });
    expect(state.equationTokens[0]).toBe('(');
    expect(state.equationTokens[state.equationTokens.length - 1]).toBe(')');
    expect(areParensBalanced(state.equationTokens)).toBe(true);
    // Already wrapped as a single group: cannot double-group redundantly.
    expect(canGroupTokens(state.equationTokens)).toBe(false);

    // Undo ungroups the pair atomically — neither '(' nor ')' remains.
    state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });
    expect(state.equationTokens).not.toContain('(');
    expect(state.equationTokens).not.toContain(')');
    expect(areParensBalanced(state.equationTokens)).toBe(true);
    expect(state.expectOperator).toBe(true);
  });

  it('preserves balanced parentheses across nested groups and repeated undos', () => {
    const nested = ['(', '(', 2, '+', 3, ')', '×', 4, ')'] as const;
    const afterFirstUndo = undoLastEquationToken(nested);
    expect(afterFirstUndo).toEqual(['(', 2, '+', 3, ')', '×', 4]);
    expect(areParensBalanced(afterFirstUndo)).toBe(true);

    let state = startSession('pr18-nested');
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', numberIndex: 0, atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'add-operator', operator: '+', atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', numberIndex: 1, atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'group', atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'add-operator', operator: '×', atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'add-number', numberIndex: 2, atActiveMs: 0 });
    state = mathEquationBuilderGameReducer(state, { type: 'group', atActiveMs: 0 });
    expect(areParensBalanced(state.equationTokens)).toBe(true);

    // Undo all the way to empty: parentheses must remain balanced at every step.
    while (state.equationTokens.length > 0) {
      state = mathEquationBuilderGameReducer(state, { type: 'undo', atActiveMs: 0 });
      expect(areParensBalanced(state.equationTokens)).toBe(true);
    }
    expect(state.usedNumberIndices).toEqual([]);
    expect(state.expectOperator).toBe(false);
  });

  it('reports exact failure reasons for non-exact division and divide-by-zero', () => {
    expect(evaluateEquationWithReason([3, '÷', 2])).toEqual({
      value: null,
      error: 'non-exact-division',
    });
    expect(evaluateEquationWithReason([6, '÷', 0])).toEqual({
      value: null,
      error: 'divide-by-zero',
    });
    expect(evaluateEquationWithReason([6, '÷', '(', 3, '-', 3, ')'])).toEqual({
      value: null,
      error: 'divide-by-zero',
    });
    expect(evaluateEquationWithReason(['(', 2, '+', 3])).toEqual({
      value: null,
      error: 'unbalanced-parens',
    });
  });

  it('surfaces actionable validation hints on incomplete submit and non-exact division in UI', async () => {
    jest.spyOn(generator, 'generatePuzzle').mockReturnValue({
      numbers: [3, 2, 4],
      target: 10,
      operators: ['+', '-', '×', '÷'],
    });
    await render(
      <MathEquationBuilderScreen
        clock={createFakeClock(0)}
        tutorialStore={completedStore()}
        sessionSeed="pr18-ui"
      />,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Incomplete submission: only 1 of 3 numbers used → shows actionable hint.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number', '0')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
    expect(screen.getByTestId(testId(GAME_ID, 'validation-hint'))).toHaveTextContent(
      'Use all 3 numbers before submitting.',
    );

    // Editing clears the hint; build non-exact division: 3 ÷ 2 + 4.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'operator', '÷')));
    expect(screen.queryByTestId(testId(GAME_ID, 'validation-hint'))).toBeNull();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number', '1')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'operator', '+')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number', '2')));

    // Submit non-exact division: must not silently no-op.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));
    expect(screen.getByTestId(testId(GAME_ID, 'validation-hint'))).toHaveTextContent(
      'Division must be exact (whole numbers only).',
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'round-result'))).toBeNull();

    // Undo clears the hint so the player can recover smoothly.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'undo')));
    expect(screen.queryByTestId(testId(GAME_ID, 'validation-hint'))).toBeNull();
  });
});
