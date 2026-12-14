/**
 * BRIO — Calm Editorial Design System (Elevate × NYT Games × Apple Editorial DNA).
 *
 * Principles:
 *  - 90% serene neutral canvas & crisp hairline-bordered cards, never garish or neon.
 *  - One poised brand accent (Slate Cobalt #2B5CE6 light / #3B6BE8 dark).
 *  - Muted, museum-grade editorial domain pigments (~40% lower saturation) paired
 *    with matte ceramic & architectural stone artwork.
 *  - Refined dark mode in deep neutral charcoal-slate (#101217 / #181B22).
 */
import { Platform, useColorScheme } from 'react-native';

import { DEFAULT_SETTINGS, useOptionalSettings } from '@/components/settings/settings-provider';
import { DEFAULT_THEME_ID, resolveThemeMode } from '@/theme/registry';
import { Fonts, type DomainName } from '@/theme/tokens';

export interface DomainSwatch {
  readonly accent: string;
  readonly lip: string;
  readonly soft: string;
  readonly softBorder: string;
  readonly softText: string;
  readonly onAccent: string;
}

export interface BrioTheme {
  readonly dark: boolean;
  /** Serene page background canvas. */
  readonly canvas: string;
  /** Primary card surface. */
  readonly surface: string;
  /** Quiet secondary/sunken surface for chips & inputs. */
  readonly surfaceAlt: string;
  /** Progress track background. */
  readonly track: string;
  /** Hairline border (1px). */
  readonly border: string;
  /** Subtle secondary border (retained as `cardLip` for compatibility; flat/subtle, never chunky). */
  readonly cardLip: string;
  /** Primary ink. */
  readonly ink: string;
  /** Secondary body ink. */
  readonly inkSecondary: string;
  /** Tertiary metadata ink. */
  readonly inkMuted: string;
  /** Brand primary (Poised Elevate Slate-Cobalt). */
  readonly primary: string;
  readonly primaryLip: string;
  readonly primarySoft: string;
  readonly primarySoftText: string;
  readonly primaryOn: string;
  /** Restrained functional semantics. */
  readonly mint: string;
  readonly mintLip: string;
  readonly mintSoft: string;
  readonly mintText: string;
  readonly mintOn: string;
  readonly amber: string;
  readonly amberLip: string;
  readonly amberSoft: string;
  readonly amberText: string;
  readonly amberOn: string;
  readonly coral: string;
  readonly coralLip: string;
  readonly coralSoft: string;
  readonly coralText: string;
  readonly coralOn: string;
  readonly violet: string;
  readonly violetLip: string;
  readonly violetSoft: string;
  readonly violetText: string;
  readonly sky: string;
  readonly skyLip: string;
  readonly skySoft: string;
  readonly skyText: string;
  /** Bottom navigation bar styling. */
  readonly navBg: string;
  readonly navBorder: string;
  readonly navActiveBg: string;
  readonly navActiveInk: string;
  readonly navIdleInk: string;
  /** 8 muted editorial domain palettes. */
  readonly domains: Record<DomainName, DomainSwatch>;
}

const LIGHT_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#B85A68',
    lip: '#9A4754',
    soft: '#F9F1F2',
    softBorder: '#EAD8DB',
    softText: '#8C3F4B',
    onAccent: '#FFFFFF',
  },
  attention: {
    accent: '#B57435',
    lip: '#945D27',
    soft: '#FAF4EC',
    softBorder: '#EBDDD0',
    softText: '#8A5420',
    onAccent: '#FFFFFF',
  },
  speed: {
    accent: '#9A8032',
    lip: '#7D6725',
    soft: '#F9F6EC',
    softBorder: '#E8E1CC',
    softText: '#756020',
    onAccent: '#FFFFFF',
  },
  math: {
    accent: '#3562AD',
    lip: '#274C8C',
    soft: '#EFF3FA',
    softBorder: '#D8E2F2',
    softText: '#264B8A',
    onAccent: '#FFFFFF',
  },
  language: {
    accent: '#2E7D63',
    lip: '#22634D',
    soft: '#EEF6F3',
    softBorder: '#D4E7DF',
    softText: '#21614C',
    onAccent: '#FFFFFF',
  },
  logic: {
    accent: '#2A7585',
    lip: '#1F5C69',
    soft: '#EEF5F7',
    softBorder: '#D3E4E8',
    softText: '#1F5A66',
    onAccent: '#FFFFFF',
  },
  flexibility: {
    accent: '#6A5A9E',
    lip: '#534580',
    soft: '#F4F2F9',
    softBorder: '#E0DBF0',
    softText: '#51437D',
    onAccent: '#FFFFFF',
  },
  spatial: {
    accent: '#4B5C9E',
    lip: '#3A4880',
    soft: '#F0F2F9',
    softBorder: '#D9DDF0',
    softText: '#39477D',
    onAccent: '#FFFFFF',
  },
};

const DARK_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#D47F8C',
    lip: '#A85A66',
    soft: '#261C1F',
    softBorder: '#3F2D32',
    softText: '#E6AAB3',
    onAccent: '#181214',
  },
  attention: {
    accent: '#D49A62',
    lip: '#A87544',
    soft: '#26201A',
    softBorder: '#3F342A',
    softText: '#E6BE95',
    onAccent: '#181410',
  },
  speed: {
    accent: '#C9B165',
    lip: '#9E8845',
    soft: '#242219',
    softBorder: '#3D3928',
    softText: '#E0CF94',
    onAccent: '#17150F',
  },
  math: {
    accent: '#6D9AE0',
    lip: '#4B75B8',
    soft: '#1A2230',
    softBorder: '#2C3A52',
    softText: '#A4C1EE',
    onAccent: '#0E1420',
  },
  language: {
    accent: '#5FB095',
    lip: '#3F876F',
    soft: '#182622',
    softBorder: '#29423B',
    softText: '#97D1BD',
    onAccent: '#0E1916',
  },
  logic: {
    accent: '#5FA8B8',
    lip: '#3F808F',
    soft: '#182428',
    softBorder: '#293E45',
    softText: '#96CBD6',
    onAccent: '#0E171A',
  },
  flexibility: {
    accent: '#9A8AD0',
    lip: '#7464AB',
    soft: '#201D2C',
    softBorder: '#37324C',
    softText: '#BFB3E6',
    onAccent: '#13101C',
  },
  spatial: {
    accent: '#7E8FD1',
    lip: '#5B6CAD',
    soft: '#1C1F2E',
    softBorder: '#303652',
    softText: '#B0BBE8',
    onAccent: '#10121E',
  },
};

export const BRIO_LIGHT: BrioTheme = {
  dark: false,
  canvas: '#F5F6F8',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF0F4',
  track: '#E5E7EC',
  border: '#E4E7EC',
  cardLip: '#D8DCE4',
  ink: '#14171F',
  inkSecondary: '#5A6270',
  inkMuted: '#8B93A1',
  primary: '#2B5CE6',
  primaryLip: '#2048B8',
  primarySoft: '#EEF2FC',
  primarySoftText: '#1E42A3',
  primaryOn: '#FFFFFF',
  mint: '#2E7D5B',
  mintLip: '#216145',
  mintSoft: '#ECF6F1',
  mintText: '#205E43',
  mintOn: '#FFFFFF',
  amber: '#B8732F',
  amberLip: '#945920',
  amberSoft: '#FBF4EC',
  amberText: '#8C531C',
  amberOn: '#FFFFFF',
  coral: '#C43E4B',
  coralLip: '#9E2E39',
  coralSoft: '#FCEFF1',
  coralText: '#9A2B36',
  coralOn: '#FFFFFF',
  violet: '#6A5A9E',
  violetLip: '#534580',
  violetSoft: '#F4F2F9',
  violetText: '#51437D',
  sky: '#2A7585',
  skyLip: '#1F5C69',
  skySoft: '#EEF5F7',
  skyText: '#1F5A66',
  navBg: 'rgba(255, 255, 255, 0.97)',
  navBorder: '#E4E7EC',
  navActiveBg: '#EEF2FC',
  navActiveInk: '#2B5CE6',
  navIdleInk: '#788090',
  domains: LIGHT_DOMAINS,
};

export const BRIO_DARK: BrioTheme = {
  dark: true,
  canvas: '#101217',
  surface: '#181B22',
  surfaceAlt: '#21252F',
  track: '#272C37',
  border: '#272C37',
  cardLip: '#1D212B',
  ink: '#F1F3F7',
  inkSecondary: '#9AA2B2',
  inkMuted: '#6B7384',
  primary: '#3B6BE8',
  primaryLip: '#2B52BA',
  primarySoft: '#1B253D',
  primarySoftText: '#A5C0FA',
  primaryOn: '#FFFFFF',
  mint: '#2B7A58',
  mintLip: '#1F5E43',
  mintSoft: '#172821',
  mintText: '#8ED0B2',
  mintOn: '#FFFFFF',
  amber: '#A36222',
  amberLip: '#824C18',
  amberSoft: '#292118',
  amberText: '#E6BE95',
  amberOn: '#FFFFFF',
  coral: '#BA3A48',
  coralLip: '#942B37',
  coralSoft: '#2C1B1E',
  coralText: '#F0A3AB',
  coralOn: '#FFFFFF',
  violet: '#9A8AD0',
  violetLip: '#7464AB',
  violetSoft: '#211E2D',
  violetText: '#BFB3E6',
  sky: '#5FA8B8',
  skyLip: '#3F808F',
  skySoft: '#182428',
  skyText: '#96CBD6',
  navBg: 'rgba(20, 23, 30, 0.97)',
  navBorder: '#272C37',
  navActiveBg: 'rgba(92, 138, 240, 0.16)',
  navActiveInk: '#8BB0F7',
  navIdleInk: '#767E90',
  domains: DARK_DOMAINS,
};

export const BrioFonts = {
  display: Platform.OS === 'web' ? 'Manrope-Bold' : (Fonts?.sans ?? 'Manrope'),
  semibold: Platform.OS === 'web' ? 'Manrope-SemiBold' : (Fonts?.sans ?? 'Manrope'),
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
