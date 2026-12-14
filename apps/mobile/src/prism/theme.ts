/**
 * PRISM — Tactile Optical Studio Theme System.
 *
 * Two art-directed worlds:
 *  - Obsidian Studio (Dark, default): pure OLED #000000 void so 3D optical
 *    glass sculptures float without borders, paired with crisp pearl ink,
 *    Instrument Serif display headlines, hairline glass surfaces, and
 *    luminous chromatic refraction pigments.
 *  - Alabaster Gallery (Light): museum-grade #F7F6F3 warm gallery stone,
 *    razor-sharp #0B0C10 ink, pure white vitrines, and deep obsidian frames
 *    around floating 3D optical objects.
 */
import { useColorScheme } from 'react-native';

import { DEFAULT_SETTINGS, useOptionalSettings } from '@/components/settings/settings-provider';
import { DEFAULT_THEME_ID, resolveThemeMode } from '@/theme/registry';
import { DomainColors, Fonts, type DomainName } from '@/theme/tokens';

export interface PrismPalette {
  readonly dark: boolean;
  /** Pure canvas (#000000 dark OLED void / #F7F6F3 gallery alabaster). */
  readonly canvas: string;
  /** Elevated sculptural card surface. */
  readonly surface: string;
  /** Subtle lifted surface / glass chip fill. */
  readonly surfaceRaised: string;
  /** Recessed surface for wells and progress tracks. */
  readonly well: string;
  /** Always-dark OLED showcase stage for 3D optical glass artifacts. */
  readonly vitrine: string;
  /** Primary editorial ink. */
  readonly ink: string;
  /** Secondary copy ink. */
  readonly inkSecondary: string;
  /** Quiet tertiary metadata ink. */
  readonly inkMuted: string;
  /** Whisper-quiet architectural hairline. */
  readonly hairline: string;
  /** Emphasized glass rim border. */
  readonly rim: string;
  /** Primary luminous pill CTA surface (pearl white in dark, obsidian in light). */
  readonly ctaFill: string;
  /** Text/glyph drawn on ctaFill. */
  readonly ctaInk: string;
  /** Subtle glowing highlight for active states. */
  readonly prismGlow: string;
  /** Semantic signal colors. */
  readonly emerald: string;
  readonly emeraldSoft: string;
  readonly amber: string;
  readonly amberSoft: string;
  readonly coral: string;
  readonly coralSoft: string;
  readonly violet: string;
  readonly violetSoft: string;
  readonly cyan: string;
  readonly cyanSoft: string;
  /** Floating dock translucency. */
  readonly dockBg: string;
  readonly dockBorder: string;
  readonly dockActivePill: string;
  readonly dockActiveInk: string;
  readonly dockIdleInk: string;
  /** Domain optical spectra. */
  readonly domains: typeof DomainColors.light | typeof DomainColors.dark;
}

export const PRISM_DARK: PrismPalette = {
  dark: true,
  canvas: '#000000',
  surface: '#0B0C10',
  surfaceRaised: '#14161E',
  well: '#1A1D27',
  vitrine: '#000000',
  ink: '#F7F8FA',
  inkSecondary: '#9CA3B5',
  inkMuted: '#5D6475',
  hairline: 'rgba(255, 255, 255, 0.08)',
  rim: 'rgba(255, 255, 255, 0.16)',
  ctaFill: '#FFFFFF',
  ctaInk: '#050608',
  prismGlow: '#A5B4FC',
  emerald: '#34D399',
  emeraldSoft: 'rgba(52, 211, 153, 0.14)',
  amber: '#FBBF24',
  amberSoft: 'rgba(251, 191, 36, 0.14)',
  coral: '#FB7185',
  coralSoft: 'rgba(251, 113, 133, 0.15)',
  violet: '#C084FC',
  violetSoft: 'rgba(192, 132, 252, 0.15)',
  cyan: '#22D3EE',
  cyanSoft: 'rgba(34, 211, 238, 0.14)',
  dockBg: 'rgba(14, 15, 21, 0.92)',
  dockBorder: 'rgba(255, 255, 255, 0.12)',
  dockActivePill: '#FFFFFF',
  dockActiveInk: '#050608',
  dockIdleInk: '#7E8699',
  domains: DomainColors.dark,
};

export const PRISM_LIGHT: PrismPalette = {
  dark: false,
  canvas: '#F7F6F3',
  surface: '#FFFFFF',
  surfaceRaised: '#F1EFEA',
  well: '#E8E5DE',
  vitrine: '#050608',
  ink: '#0C0D11',
  inkSecondary: '#4E5361',
  inkMuted: '#858B9B',
  hairline: 'rgba(12, 13, 17, 0.08)',
  rim: 'rgba(12, 13, 17, 0.15)',
  ctaFill: '#0B0C10',
  ctaInk: '#FFFFFF',
  prismGlow: '#6366F1',
  emerald: '#059669',
  emeraldSoft: 'rgba(5, 150, 105, 0.12)',
  amber: '#D97706',
  amberSoft: 'rgba(217, 119, 6, 0.12)',
  coral: '#E11D48',
  coralSoft: 'rgba(225, 29, 72, 0.12)',
  violet: '#7C3AED',
  violetSoft: 'rgba(124, 58, 237, 0.12)',
  cyan: '#0891B2',
  cyanSoft: 'rgba(8, 145, 178, 0.12)',
  dockBg: 'rgba(255, 255, 255, 0.94)',
  dockBorder: 'rgba(12, 13, 17, 0.1)',
  dockActivePill: '#0B0C10',
  dockActiveInk: '#FFFFFF',
  dockIdleInk: '#727888',
  domains: DomainColors.light,
};

export const PrismFonts = {
  serif: Fonts?.serif ?? 'InstrumentSerif',
  serifItalic: (Fonts as { serifItalic?: string } | undefined)?.serifItalic ?? 'InstrumentSerifItalic',
  sans: Fonts?.sans ?? 'Manrope',
  mono: Fonts?.mono ?? 'JetBrainsMono',
} as const;

export function usePrismTheme(): PrismPalette {
  const scheme = useColorScheme();
  const ctx = useOptionalSettings();
  const themeId = ctx?.themeId ?? DEFAULT_THEME_ID;
  const mode = resolveThemeMode(themeId, scheme === 'dark' ? 'dark' : 'light');
  return mode === 'dark' ? PRISM_DARK : PRISM_LIGHT;
}

export function useOptionalHapticsEnabled(): boolean {
  const ctx = useOptionalSettings();
  return (ctx?.settings ?? DEFAULT_SETTINGS).haptics;
}

export function domainKeyForCategory(category: string | undefined): DomainName {
  switch (category) {
    case 'Memory':
      return 'memory';
    case 'Attention':
      return 'attention';
    case 'Speed':
      return 'speed';
    case 'Math':
      return 'math';
    case 'Language':
      return 'language';
    case 'Logic & Problem Solving':
      return 'logic';
    case 'Flexibility':
      return 'flexibility';
    case 'Spatial':
      return 'spatial';
    default:
      return 'memory';
  }
}

export function hexAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
