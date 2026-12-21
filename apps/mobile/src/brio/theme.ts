/**
 * Brain Training — The Mind Atlas Design System
 * (Monument Valley × Two Dots × Alto's Odyssey Craft)
 *
 * Principles:
 *  - Living painted environments behind every screen and game stage.
 *  - Daylight Atlas (Light): sunlit gouache ivory, warm terracotta coral CTA,
 *    sculpted tactile cards with real physical depth over a painted archipelago.
 *  - Starlight Observatory (Dark): deep luminous midnight-indigo sky, warm
 *    lantern coral & aurora teal accents, frosted obsidian-indigo glass cards
 *    with delicate starlight rim borders so the painted twilight shines through.
 *  - Zero corporate SaaS gray; zero cheap neon slop; crisp WCAG AA legibility.
 */
import { Platform, useColorScheme } from 'react-native';

import { DEFAULT_SETTINGS, useOptionalSettings } from '@/components/settings/settings-provider';
import { DEFAULT_THEME_ID, resolveThemeMode } from '@/theme/registry';
import { Fonts, type DomainName } from '@/theme/tokens';
import { BRIO_DARK, BRIO_LIGHT, type BrioTheme, type DomainSwatch } from './palette';

export { BRIO_DARK, BRIO_LIGHT, type BrioTheme, type DomainSwatch };

export const BrioFonts = {
  display: Platform.OS === 'web' ? 'Manrope-Bold' : (Fonts?.sans ?? 'Manrope'),
  semibold: Platform.OS === 'web' ? 'Manrope-SemiBold' : (Fonts?.sans ?? 'Manrope'),
  serif: Platform.OS === 'web' ? 'InstrumentSerif' : (Fonts?.serif ?? 'InstrumentSerif'),
  sans: Fonts?.sans ?? 'Manrope',
  mono: Fonts?.mono ?? 'JetBrainsMono',
  monoBold: Platform.OS === 'web' ? 'JetBrainsMono-Bold' : (Fonts?.mono ?? 'JetBrainsMono'),
} as const;

export function useBrioTheme(): BrioTheme {
  const scheme = useColorScheme();
  const ctx = useOptionalSettings();
  const themeId = ctx?.themeId ?? DEFAULT_THEME_ID;
  const mode = resolveThemeMode(themeId, scheme === 'dark' ? 'dark' : 'light');
  return mode === 'dark' ? BRIO_DARK : BRIO_LIGHT;
}

export function useBrioHapticsEnabled(): boolean {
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
