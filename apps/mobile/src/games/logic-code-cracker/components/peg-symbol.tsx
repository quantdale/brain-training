/**
 * PegSymbol — 8 distinct CVD-safe geometric SVG shapes for Code Cracker pegs.
 *
 * Dual-coding every peg (in ColorPicker, CurrentGuess, GuessHistory, and
 * SecretReveal) guarantees players with color-vision deficiency can solve codes
 * using shape identity alone without relying on hue.
 */
import { memo } from 'react';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';

export const PEG_SHAPE_NAMES = [
  'Circle',
  'Triangle',
  'Square',
  'Diamond',
  'Star',
  'Plus',
  'Hexagon',
  'Cross',
] as const;

export interface PegSymbolProps {
  /** 0-based color/shape index (0–7). */
  colorIndex: number;
  /** Rendered SVG width/height in dp. */
  size: number;
  /** Optional testID for accessibility / UI verification. */
  testID?: string;
}

const INK = '#FFFFFF';

export const PegSymbol = memo(function PegSymbol({
  colorIndex,
  size,
  testID,
}: PegSymbolProps) {
  const shapeIndex = ((colorIndex % 8) + 8) % 8;

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants">
      {shapeIndex === 0 ? (
        <Circle cx="12" cy="12" r="6.5" fill="none" stroke={INK} strokeWidth="2.8" />
      ) : null}
      {shapeIndex === 1 ? (
        <Polygon points="12,4.5 20,18.5 4,18.5" fill={INK} />
      ) : null}
      {shapeIndex === 2 ? (
        <Rect x="5.5" y="5.5" width="13" height="13" rx="1.5" fill={INK} />
      ) : null}
      {shapeIndex === 3 ? (
        <Polygon points="12,4 20,12 12,20 4,12" fill={INK} />
      ) : null}
      {shapeIndex === 4 ? (
        <Polygon
          points="12,3.5 14.6,9 20.5,9.6 16,13.6 17.3,19.5 12,16.4 6.7,19.5 8,13.6 3.5,9.6 9.4,9"
          fill={INK}
        />
      ) : null}
      {shapeIndex === 5 ? (
        <Path
          d="M12 4.5 V19.5 M4.5 12 H19.5"
          stroke={INK}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      ) : null}
      {shapeIndex === 6 ? (
        <Polygon
          points="12,4 19,8 19,16 12,20 5,16 5,8"
          fill="none"
          stroke={INK}
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      ) : null}
      {shapeIndex === 7 ? (
        <Path
          d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5"
          stroke={INK}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      ) : null}
    </Svg>
  );
});
