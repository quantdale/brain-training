import { statusIconNames } from '@/test-utils/status-icons';
import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';


import { CommandList, GridBoard, commandLabel, computeResponsiveBoardSize } from '../components/grid';

describe('Grid Navigator status and puzzle symbols', () => {
  it('renders a vector verdict while retaining the directional start and commands', async () => {
    await render(<>
      <GridBoard side={3} start={{ row: 0, col: 0 }} startDir="E" testID="board"
        markers={[{ cell: { row: 1, col: 1 }, color: '#eef', icon: 'check', iconColor: '#080' }]} />
      <CommandList testID="commands" commands={[{ type: 'left' }, { type: 'right' }]} />
    </>);
    expect(screen.getByTestId('spatial-grid-nav.start-marker')).toHaveTextContent('→');
    expect(screen.getByText('1. Turn left')).toBeOnTheScreen();
    expect(screen.getByText('2. Turn right')).toBeOnTheScreen();
    expect(statusIconNames(screen.root!)[0]).toBe('check');
    expect(screen.root!.queryAll((node) => node.type === 'RNSVGGroup').some((group) => Number(group.props.strokeWidth) === 2)).toBe(true);
    expect(screen.queryByText('✓', { includeHiddenElements: true })).toBeNull();
  });

  it('formats 45° diagonal turns, multi-step moves, and maintains >=44dp touch targets on 6x6/7x7', async () => {
    expect(commandLabel({ type: 'forward', steps: 2 }, 8)).toBe('Move forward 2');
    expect(commandLabel({ type: 'back', steps: 2 }, 8)).toBe('Move back 2');
    expect(commandLabel({ type: 'left' }, 8)).toBe('Turn left 45°');
    expect(commandLabel({ type: 'right' }, 8)).toBe('Turn right 45°');

    // On standard 390dp phones, 6x6 and 7x7 responsive boards yield >= 44dp cells,
    // and narrow boards supply hitSlop so effective touch targets stay >= 44dp.
    const size6 = computeResponsiveBoardSize(6, 390);
    expect((size6 - 4 * 5) / 6).toBeGreaterThanOrEqual(44);
    const size7 = computeResponsiveBoardSize(7, 390);
    expect((size7 - 4 * 6) / 7).toBeGreaterThanOrEqual(44);

    await render(
      <GridBoard
        side={7}
        size={264}
        start={{ row: 0, col: 0 }}
        startDir="NE"
        onPressCell={() => {}}
        testID="board-7x7"
      />,
    );
    const cell = screen.getByTestId('spatial-grid-nav.cell.0-0');
    const slop = cell.props.hitSlop as { top: number; bottom: number; left: number; right: number };
    const stride = (264 - 4 * 6) / 7;
    expect(stride + slop.left + slop.right).toBeGreaterThanOrEqual(44);
    expect(stride + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);
  });
});
