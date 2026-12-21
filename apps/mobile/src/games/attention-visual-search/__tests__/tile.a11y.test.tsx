/**
 * Visual Search Tile accessibility (task 07).
 *
 * Describe the visible color feature so assistive-tech users can compare the
 * same tiles. Labels never classify a live tile as target/odd/correct; verdict
 * wording and selection state belong only to the resolved result.
 */
import { describe, expect, it } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { processColor } from 'react-native';
import { testId } from '@/sdk';

import { AnomalyGlyph } from '../components/anomaly-glyph-view';
import {
  ConjunctionGlyph,
  TONE_PALETTE_LIGHT,
  isDarkSurface,
} from '../components/conjunction-glyph-view';
import { ANOMALY_PALETTE_DARK, ANOMALY_PALETTE_LIGHT } from '../anomaly';
import { computeConjunctionGlyphSize } from '../components/grid';
import { Tile } from '../components/tile';
import { GAME_ID } from '../types';

describe('VisualSearch Tile accessibility (no answer leak)', () => {
  it('describes the visible two-feature conjunction without classifying the target', async () => {
    const { getByTestId } = await render(
      <Tile index={2} item={{ shape: 'triangle', tone: 'amber' }} visual="idle" onPressTile={() => {}} />,
    );
    const el = getByTestId(testId(GAME_ID, 'tile', '2'));
    expect(el.props.accessibilityLabel).toBe('Tile 3, ringed amber triangle');
    expect(el.props.accessibilityLabel).not.toMatch(/odd one|target|answer/i);
  });

  it('describes a distractor conjunction without classifying it', async () => {
    const { getByTestId } = await render(
      <Tile index={5} item={{ shape: 'circle', tone: 'cobalt' }} visual="idle" onPressTile={() => {}} />,
    );
    expect(getByTestId(testId(GAME_ID, 'tile', '5')).props.accessibilityLabel).toBe('Tile 6, solid blue circle');
  });

  it('reflects selected state only after a correct tap, never during play', async () => {
    const idle = await render(<Tile index={0} visual="target" onPressTile={() => {}} />);
    expect(idle.getByTestId(testId(GAME_ID, 'tile', '0')).props.accessibilityState).toMatchObject({
      disabled: false,
      selected: false,
    });

    const selected = await render(<Tile index={0} visual="selected" onPressTile={() => {}} />);
    expect(selected.getByTestId(testId(GAME_ID, 'tile', '0')).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it('058: declares a touch-target floor by construction', async () => {
    const { getByTestId } = await render(
      <Tile index={1} visual="idle" onPressTile={() => {}} />,
    );
    const rawStyle = getByTestId(testId(GAME_ID, 'tile', '1')).props.style;
    const resolved =
      typeof rawStyle === 'function' ? rawStyle({ pressed: false }) : rawStyle;
    const flat = Array.isArray(resolved) ? Object.assign({}, ...resolved) : resolved;
    expect(flat.minHeight).toBeGreaterThanOrEqual(44);
    expect(flat.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('exposes the button role and disabled state', async () => {
    const { getByTestId } = await render(
      <Tile index={0} visual="idle" disabled onPressTile={() => {}} />,
    );
    const el = getByTestId(testId(GAME_ID, 'tile', '0'));
    expect(el.props.accessibilityRole).toBe('button');
    expect(el.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('activates Light Mode palette on Atelier Light (#FFFDF9), clips magenta stripes, scales glyphs, and keeps Svg DOM-clean', async () => {
    // Luminance-based light/dark detection fixes the dead Light Mode palette.
    expect(isDarkSurface('#FFFDF9')).toBe(false);
    expect(isDarkSurface('#141D3D')).toBe(true);

    // Responsive glyph sizing stays ~55-62% of tile size (never stuck at 32dp inside 155dp tiles).
    const glyph2x2 = computeConjunctionGlyphSize(324, 2);
    expect(glyph2x2).toBeGreaterThanOrEqual(80);
    expect(glyph2x2).toBeLessThanOrEqual(96);

    // Light Mode amber renders high-contrast #D97706 (not dark-mode #FBBF24) and Svg omits importantForAccessibility.
    const amber = await render(<ConjunctionGlyph item={{ shape: 'circle', tone: 'amber' }} size={64} />);
    const amberRoot = amber.root;
    if (!amberRoot) throw new Error('Expected amber ConjunctionGlyph root to mount');
    const amberSvg = amberRoot.queryAll((node) => node.type.startsWith('RNSVGSvgView'))[0];
    expect(amberSvg).toBeDefined();
    expect(amberSvg.props.importantForAccessibility).toBeUndefined();
    const amberCircle = amberRoot.queryAll((node) => node.type === 'RNSVGCircle')[0];
    expect(amberCircle.props.fill).toEqual({
      type: 0,
      payload: processColor(TONE_PALETTE_LIGHT.amber.fill),
    });

    // Magenta triangle clips diagonal stripes via ClipPath so stripes never protrude outside.
    const magenta = await render(<ConjunctionGlyph item={{ shape: 'triangle', tone: 'magenta' }} size={64} />);
    const magentaRoot = magenta.root;
    if (!magentaRoot) throw new Error('Expected magenta ConjunctionGlyph root to mount');
    const clipPaths = magentaRoot.queryAll((node) => node.type === 'RNSVGClipPath');
    expect(clipPaths.length).toBeGreaterThanOrEqual(1);
    const clippedGroups = magentaRoot.queryAll(
      (node) => node.type === 'RNSVGGroup' && typeof node.props.clipPath === 'string',
    );
    expect(clippedGroups.length).toBeGreaterThanOrEqual(1);
  });

  it('renders ported AnomalyGlyph with ClipPath and switches palette on dark surfaces', async () => {
    const stripedSpec = {
      shape: 'hexagon' as const,
      fillStyle: 'striped-h' as const,
      innerGeometry: 'none' as const,
      dotCount: 0 as const,
      notchSide: 'none' as const,
      rotation: 0,
      palette: 'cobalt' as const,
    };

    const light = await render(<AnomalyGlyph spec={stripedSpec} size={64} surfaceColor="#FFFDF9" />);
    const lightRoot = light.root;
    if (!lightRoot) throw new Error('Expected light AnomalyGlyph root');
    expect(lightRoot.queryAll((node) => node.type === 'RNSVGClipPath').length).toBeGreaterThanOrEqual(1);
    const lightLine = lightRoot.queryAll((node) => node.type === 'RNSVGLine')[0];
    expect(lightLine.props.stroke).toEqual({
      type: 0,
      payload: processColor(ANOMALY_PALETTE_LIGHT.cobalt ?? undefined),
    });

    const dark = await render(<AnomalyGlyph spec={stripedSpec} size={64} surfaceColor="#111827" />);
    const darkRoot = dark.root;
    if (!darkRoot) throw new Error('Expected dark AnomalyGlyph root');
    const darkLine = darkRoot.queryAll((node) => node.type === 'RNSVGLine')[0];
    expect(darkLine.props.stroke).toEqual({
      type: 0,
      payload: processColor(ANOMALY_PALETTE_DARK.cobalt ?? undefined),
    });
  });
});
