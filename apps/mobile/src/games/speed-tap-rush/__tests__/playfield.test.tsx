/**
 * Playfield structural & interaction tests:
 * - Target marker is touch-transparent (`pointerEvents="none"`).
 * - Embedded SVG radial halo renders around the target.
 * - Physical 44dp edge clearance clamps edge targets inside the arena.
 * - `onPressIn` triggers immediately without double-firing on subsequent `onPress`.
 * - X-decoy renders CVD-safe rounded-square + close icon + distinct label.
 * - Accessible grid mode (PR-19) renders focusable 3×3 / 4×4 cells with labels.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { testId } from '@/sdk';

import { Playfield, targetToGridCell } from '../components/playfield';
import { GAME_ID } from '../types';

describe('Playfield', () => {
  it('renders the target marker as touch-transparent with an embedded radial halo', async () => {
    await render(
      <Playfield
        target={{ x: 0.5, y: 0.5, kind: 'go' }}
        radius={0.075}
        onTap={() => {}}
        testID={testId(GAME_ID, 'field')}
      />,
    );
    const target = screen.getByTestId(testId(GAME_ID, 'target'));
    expect(target.props.pointerEvents).toBe('none');
    expect(
      screen.getByTestId(`${testId(GAME_ID, 'target')}.halo`, { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  it('enforces physical 44dp edge clearance when an expert target sits near an edge', async () => {
    await render(
      <Playfield
        target={{ x: 0.01, y: 0.99, kind: 'go' }}
        radius={0.05}
        onTap={() => {}}
        testID={testId(GAME_ID, 'field')}
      />,
    );
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'field')), 'layout', {
      nativeEvent: { layout: { width: 300, height: 300 } },
    });
    const style = StyleSheet.flatten(screen.getByTestId(testId(GAME_ID, 'target')).props.style);
    const leftPct = parseFloat(String(style.left));
    const topPct = parseFloat(String(style.top));
    const minInsetPct = (22 / 300) * 100;
    expect(leftPct).toBeGreaterThanOrEqual(minInsetPct - 0.01);
    expect(topPct).toBeLessThanOrEqual(100 - minInsetPct + 0.01);
  });

  it('triggers immediately on onPressIn and deduplicates the following onPress', async () => {
    const onTap = jest.fn();
    await render(
      <Playfield
        target={{ x: 0.5, y: 0.5, kind: 'go' }}
        radius={0.075}
        onTap={onTap}
        testID={testId(GAME_ID, 'field')}
      />,
    );
    const field = screen.getByTestId(testId(GAME_ID, 'field'));
    await fireEvent(field, 'layout', {
      nativeEvent: { layout: { width: 300, height: 300 } },
    });
    await fireEvent(field, 'pressIn', { nativeEvent: { locationX: 150, locationY: 150 } });
    await fireEvent.press(field, { nativeEvent: { locationX: 150, locationY: 150 } });
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(0.5, 0.5, { width: 300, height: 300 });
  });

  it('renders an X-decoy with CVD-safe symbol and distinct accessible label', async () => {
    await render(
      <Playfield
        target={{ x: 0.5, y: 0.5, kind: 'decoy' }}
        radius={0.075}
        onTap={() => {}}
        testID={testId(GAME_ID, 'field')}
      />,
    );
    const decoy = screen.getByTestId(testId(GAME_ID, 'target'));
    expect(decoy.props.accessibilityLabel).toBe('Decoy X — do not tap');
    expect(screen.getByTestId(testId(GAME_ID, 'decoy-icon-close'), { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('PR-19: renders a focusable 3x3 accessible grid mode and resolves cell taps', async () => {
    const onTap = jest.fn();
    const target = { x: 0.5, y: 0.5, kind: 'go' as const };
    await render(
      <Playfield
        target={target}
        radius={0.075}
        accessibleGridMode
        gridSize={3}
        onTap={onTap}
        testID={testId(GAME_ID, 'field')}
      />,
    );
    const { row, col } = targetToGridCell(target, 3);
    const activeCell = screen.getByTestId(testId(GAME_ID, 'grid-cell', `${row}-${col}`));
    expect(activeCell.props.accessibilityLabel).toMatch(/Target — tap now/);
    await fireEvent.press(activeCell);
    expect(onTap).toHaveBeenCalledWith(0.5, 0.5, { width: 320, height: 320 });
  });
});
