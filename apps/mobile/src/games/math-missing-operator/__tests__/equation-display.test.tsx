import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { testId } from '@/sdk';

import { EquationDisplay } from '../components/equation-display';
import { GAME_ID } from '../types';
import type { Equation } from '../types';

describe('EquationDisplay', () => {
  it('updates accessibilityLabel truthfully when revealing simple, precedence, and balance equations', async () => {
    const simple: Equation = { kind: 'simple', a: 8, b: 2, c: 16, answerOperator: '*' };
    const view1 = await render(<EquationDisplay equation={simple} />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '8 question mark 2 equals 16',
    );
    await view1.rerender(<EquationDisplay equation={simple} reveal="*" />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '8 times 2 equals 16',
    );
    await view1.unmount();

    const precedence: Equation = {
      kind: 'precedence',
      a: 4,
      b: 6,
      c: 2,
      d: 16,
      fixedOperator: '+',
      missingSlot: 1,
      answerOperator: '*',
    };
    const view2 = await render(<EquationDisplay equation={precedence} />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '4 plus 6 question mark 2 equals 16',
    );
    await view2.rerender(<EquationDisplay equation={precedence} reveal="*" />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '4 plus 6 times 2 equals 16',
    );
    await view2.unmount();

    const balance: Equation = {
      kind: 'balance',
      a: 12,
      b: 3,
      c: 10,
      d: 6,
      fixedOperator: '-',
      missingSlot: 0,
      answerOperator: '/',
    };
    const view3 = await render(<EquationDisplay equation={balance} />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '12 question mark 3 equals 10 minus 6',
    );
    await view3.rerender(<EquationDisplay equation={balance} reveal="/" />);
    expect(screen.getByTestId(testId(GAME_ID, 'equation')).props.accessibilityLabel).toBe(
      '12 divided by 3 equals 10 minus 6',
    );
    await view3.unmount();
  });
});
