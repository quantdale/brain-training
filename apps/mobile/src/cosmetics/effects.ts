import type { ColorFamily, ColorTheme } from '@/theme/tokens';

export interface AccentCosmeticPalette extends ColorFamily {
  readonly strong: string;
}

export interface AccentCosmeticThemePair {
  readonly light: AccentCosmeticPalette;
  readonly dark: AccentCosmeticPalette;
}

export const ACCENT_COSMETIC_PALETTES: Readonly<Record<string, AccentCosmeticThemePair>> =
  Object.freeze({
    'cos-accent-amber': Object.freeze({
      light: Object.freeze({
        base: '#8C5A00',
        text: '#795000',
        soft: '#FFF0C8',
        softText: '#604000',
        on: '#FFFFFF',
        strong: '#6F4600',
      }),
      dark: Object.freeze({
        base: '#FFD166',
        text: '#FFDB82',
        soft: '#3C321A',
        softText: '#FFE6A3',
        on: '#332400',
        strong: '#FFE08F',
      }),
    }),
    'cos-accent-rose': Object.freeze({
      light: Object.freeze({
        base: '#A52A5E',
        text: '#982554',
        soft: '#F8DFEA',
        softText: '#762046',
        on: '#FFFFFF',
        strong: '#821E49',
      }),
      dark: Object.freeze({
        base: '#F28BBC',
        text: '#FFB4D2',
        soft: '#422337',
        softText: '#FFD0E1',
        on: '#3A0D25',
        strong: '#F8ACC9',
      }),
    }),
    'cos-accent-emerald': Object.freeze({
      light: Object.freeze({
        base: '#157A46',
        text: '#116939',
        soft: '#DFF2E7',
        softText: '#0F5230',
        on: '#FFFFFF',
        strong: '#0F5F35',
      }),
      dark: Object.freeze({
        base: '#4CC98A',
        text: '#6FD8A4',
        soft: '#12301F',
        softText: '#9AE8C0',
        on: '#06281A',
        strong: '#73DBA7',
      }),
    }),
  });

export function applyAccentCosmetic(
  baseTheme: ColorTheme,
  mode: 'light' | 'dark',
  accentCosmeticId?: string | null,
): ColorTheme {
  if (!accentCosmeticId || accentCosmeticId === 'cos-accent-indigo') {
    return baseTheme;
  }
  const pair = ACCENT_COSMETIC_PALETTES[accentCosmeticId];
  if (!pair) {
    return baseTheme;
  }
  const palette = pair[mode];
  return {
    ...baseTheme,
    accent: palette.base,
    accentText: palette.text,
    accentSoft: palette.soft,
    accentSoftText: palette.softText,
    accentOn: palette.on,
    accentStrong: palette.strong,
  };
}

export interface CelebrationCosmeticStyle {
  readonly id: string;
  readonly name: string;
  readonly defaultEmoji: string;
  readonly borderColor: string;
  readonly flourish: string | null;
  readonly badgeLabel: string | null;
}

export const DEFAULT_CELEBRATION_STYLE: CelebrationCosmeticStyle = Object.freeze({
  id: 'cos-celebrate-classic',
  name: 'Classic',
  defaultEmoji: '🎉',
  borderColor: '#4F6BFF',
  flourish: null,
  badgeLabel: null,
});

export const CELEBRATION_COSMETIC_STYLES: Readonly<Record<string, CelebrationCosmeticStyle>> =
  Object.freeze({
    'cos-celebrate-classic': DEFAULT_CELEBRATION_STYLE,
    'cos-celebrate-confetti': Object.freeze({
      id: 'cos-celebrate-confetti',
      name: 'Confetti',
      defaultEmoji: '🎊',
      borderColor: '#F0B13C',
      flourish: '🎊 · ✨ · 🎊',
      badgeLabel: 'Confetti',
    }),
    'cos-celebrate-fireworks': Object.freeze({
      id: 'cos-celebrate-fireworks',
      name: 'Fireworks',
      defaultEmoji: '🎆',
      borderColor: '#F16B7C',
      flourish: '🎆 · ★ · 🎆',
      badgeLabel: 'Fireworks',
    }),
  });

export function resolveCelebrationCosmeticStyle(
  celebrationCosmeticId?: string | null,
): CelebrationCosmeticStyle {
  if (!celebrationCosmeticId) {
    return DEFAULT_CELEBRATION_STYLE;
  }
  return CELEBRATION_COSMETIC_STYLES[celebrationCosmeticId] ?? DEFAULT_CELEBRATION_STYLE;
}
