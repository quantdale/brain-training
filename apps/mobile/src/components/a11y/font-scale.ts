import type { TypographyName } from '@/theme/tokens';

export const MAX_FONT_SCALE = 2;

export const BOARD_GLYPH_FONT_SCALE = 1;

export const HEADING_FONT_SCALE = 1.6;

export const DISPLAY_FONT_SCALE = 1.4;

// INVARIANT: Every typography token must have an explicit dynamic-type cap so body copy scales to 2x while display/board tokens cannot overflow.
export const FONT_SCALE_CAP: Record<TypographyName, number> = {
  eyebrow: MAX_FONT_SCALE,
  caption: MAX_FONT_SCALE,
  label: MAX_FONT_SCALE,
  bodySmall: MAX_FONT_SCALE,
  body: MAX_FONT_SCALE,
  bodyRead: MAX_FONT_SCALE,
  bodyLarge: MAX_FONT_SCALE,
  headline: HEADING_FONT_SCALE,
  title: HEADING_FONT_SCALE,
  display: DISPLAY_FONT_SCALE,
  gameTitle: HEADING_FONT_SCALE,
  resultHeadline: DISPLAY_FONT_SCALE,
  numeral: HEADING_FONT_SCALE,
  numeralLg: DISPLAY_FONT_SCALE,
  numeralXl: DISPLAY_FONT_SCALE,
};

// INVARIANT: Lower-clamp at 1 so smaller-than-normal OS font settings never shrink copy below designed size.
export function effectiveFontScale(systemScale: number, max: number = MAX_FONT_SCALE): number {
  return Math.min(Math.max(systemScale, 1), max);
}
