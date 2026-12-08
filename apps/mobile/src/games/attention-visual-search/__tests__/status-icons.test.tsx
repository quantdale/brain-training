import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { Tile } from '../components/tile';

describe('Visual Search vector outcome markers', () => {
  it.each([
    ['selected', 'M20 6 9 17l-5-5'], ['error', 'M18 6 6 18'],
  ] as const)('keeps the visible conjunction feature and %s semantics', async (...args) => {
    const [visual, path] = args;
    await render(<Tile index={0} item={{ shape: 'circle', tone: 'cobalt' }} visual={visual} />);
    const tile = screen.getByTestId('attention-visual-search.tile.0');
    const vectors = tile.queryAll((node) => node.type.startsWith('RNSVGSvgView'));
    // 1 SVG for the conjunction glyph + 1 SVG for the verdict icon.
    expect(vectors).toHaveLength(2);
    const verdictSvg = vectors.find((v) =>
      v.queryAll((node) => node.type === 'RNSVGPath' && node.props.d === path).length > 0,
    );
    expect(verdictSvg).toBeDefined();
    expect(verdictSvg?.props.accessible).toBe(false);
    expect(tile.props.accessibilityLabel).toBe(
      visual === 'error' ? 'Tile 1, solid blue circle, incorrect' : 'Tile 1, solid blue circle',
    );
    expect(tile.props.accessibilityState.selected).toBe(visual === 'selected');
    expect(screen.queryAllByText(/[✓✕]/, { includeHiddenElements: true })).toHaveLength(0);
  });

  it('does not add an answer marker or classification to a live target', async () => {
    await render(<Tile index={0} item={{ shape: 'diamond', tone: 'amber' }} visual="idle" />);
    const tile = screen.getByLabelText('Tile 1, ringed amber diamond');
    const vectors = tile.queryAll((node) => node.type.startsWith('RNSVGSvgView'));
    // Only the conjunction glyph SVG — zero verdict check/close icons.
    expect(vectors).toHaveLength(1);
    expect(tile.props.accessibilityState.selected).toBe(false);
  });
});
