import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { ItemTile } from '../components/tile';
import { DEVIATION_VARIANTS, describeGlyphSpec } from '../generator';

const DEVIATION = DEVIATION_VARIANTS[0][0];
const ODD_DESC = describeGlyphSpec(DEVIATION.odd);

describe('Odd One Out vector stimuli and outcome markers', () => {
  it.each([
    ['error', 'M18 6 6 18', `Item 1, ${ODD_DESC}, incorrect`],
    ['found', 'M20 6 9 17l-5-5', `Item 1, ${ODD_DESC}, the odd one out`],
  ] as const)('retains the SVG stimulus and spoken %s outcome', async (...args) => {
    const [visual, path, label] = args;
    await render(<ItemTile index={0} deviation={DEVIATION} isOdd visual={visual} glyphSize={28} />);
    const tile = screen.getByLabelText(label);
    const vectors = tile.queryAll((node) => node.type.startsWith('RNSVGSvgView'));
    // One SVG for the procedural geometric stimulus + one for the outcome badge.
    expect(vectors).toHaveLength(2);
    expect(
      vectors.flatMap((v) => v.queryAll((node) => node.type === 'RNSVGPath' && node.props.d === path)),
    ).toHaveLength(1);
    for (const vector of vectors) {
      expect(vector.props.accessible).toBe(false);
    }
    expect(screen.queryAllByText(/[✓✕]/, { includeHiddenElements: true })).toHaveLength(0);
  });

  it('renders crisp SVG stimuli with structural labels and no answer disclosure while live', async () => {
    await render(<ItemTile index={0} deviation={DEVIATION} isOdd visual="idle" glyphSize={28} />);
    const tile = screen.getByLabelText(`Item 1, ${ODD_DESC}`);
    expect(tile.props.accessibilityLabel).not.toContain('odd one out');
    const vectors = tile.queryAll((node) => node.type.startsWith('RNSVGSvgView'));
    // Only the geometric stimulus SVG is rendered (no verdict badge while live).
    expect(vectors).toHaveLength(1);
    expect(vectors[0].props.accessible).toBe(false);
  });
});
