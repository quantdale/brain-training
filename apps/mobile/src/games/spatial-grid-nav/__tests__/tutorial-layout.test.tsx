import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { testId } from '@/sdk';
import { Tutorial } from '../components/tutorial';
import { GAME_ID } from '../types';

describe('Grid Navigator tutorial reachability', () => {
  it('bounds the long demo in an explicit scroll viewport', async () => {
    await render(<Tutorial onComplete={() => {}} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));
    const scroll = screen.getByTestId(testId(GAME_ID, 'tutorial-scroll'));
    const style = StyleSheet.flatten(scroll.props.style);
    expect(style.height).toBeGreaterThan(0);
    expect(style.height).toBeLessThanOrEqual(600);
  });

  it('completes the actual command demo by tapping the destination cell directly on the live grid', async () => {
    const onComplete = jest.fn();
    await render(<Tutorial onComplete={onComplete} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));
    // (2,2), facing north: forward, right, forward, forward => (1,4).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'cell', '1-4')));
    expect(screen.getByText("You've got it")).toBeOnTheScreen();
    expect(onComplete).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
