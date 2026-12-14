/**
 * BRIO — Joyful Precision Design System (60% Playful, 40% Professional).
 *
 * Two consumer-crafted worlds:
 *  - Daylight Studio (Light, DEFAULT): luminous porcelain-mist canvas (#F6F7FB),
 *    crisp white tactile keycap cards with physical bottom lips (#D5DCEA),
 *    vibrant electric indigo primary (#4F46E5), warm sunburst streak amber,
 *    and 8 pastel-framed 3D domain worlds.
 *  - Midnight Arcade (Dark): velvety twilight-indigo (#0F1221) — never dead
 *    void black — elevated slate-indigo cards (#181E34), crisp specular rims,
 *    and glowing jewel accents.
 */
import { useColorScheme } from 'react-native';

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
  /** App background canvas. */
  readonly canvas: string;
  /** Primary card surface. */
  readonly surface: string;
  /** Subtle tinted raised surface / chips / wells. */
  readonly surfaceAlt: string;
  /** Sunken track / progress rail background. */
  readonly track: string;
  /** Crisp card border. */
  readonly border: string;
  /** Physical 3D tactile card bottom lip. */
  readonly cardLip: string;
  /** Primary bold ink. */
  readonly ink: string;
  /** Secondary body ink. */
  readonly inkSecondary: string;
  /** Quiet metadata ink. */
  readonly inkMuted: string;
  /** Brand primary (Electric Indigo). */
  readonly primary: string;
  readonly primaryLip: string;
  readonly primarySoft: string;
  readonly primarySoftText: string;
  readonly primaryOn: string;
  /** Semantic accents + 3D tactile bottom lips. */
  readonly mint: string;
  readonly mintLip: string;
  readonly mintSoft: string;
  readonly mintText: string;
  readonly amber: string;
  readonly amberLip: string;
  readonly amberSoft: string;
  readonly amberText: string;
  readonly coral: string;
  readonly coralLip: string;
  readonly coralSoft: string;
  readonly coralText: string;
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
  /** Domain palettes. */
  readonly domains: Record<DomainName, DomainSwatch>;
}

const LIGHT_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#FF4D6D',
    lip: '#D42A4C',
    soft: '#FFF0F3',
    softBorder: '#FFD0DA',
    softText: '#B81D3E',
    onAccent: '#FFFFFF',
  },
  attention: {
    accent: '#FF8A00',
    lip: '#D16C00',
    soft: '#FFF4E5',
    softBorder: '#FFDAB0',
    softText: '#A85200',
    onAccent: '#FFFFFF',
  },
  speed: {
    accent: '#EAB308',
    lip: '#B88600',
    soft: '#FEFCE8',
    softBorder: '#FDE68A',
    softText: '#854D0E',
    onAccent: '#1E1A06',
  },
  math: {
    accent: '#3B82F6',
    lip: '#1D5ED4',
    soft: '#EFF6FF',
    softBorder: '#BFDBFE',
    softText: '#1D4ED8',
    onAccent: '#FFFFFF',
  },
  language: {
    accent: '#10B981',
    lip: '#058C60',
    soft: '#ECFDF5',
    softBorder: '#A7F3D0',
    softText: '#047857',
    onAccent: '#FFFFFF',
  },
  logic: {
    accent: '#06B6D4',
    lip: '#0288A1',
    soft: '#ECFEFF',
    softBorder: '#A5F3FC',
    softText: '#0E7490',
    onAccent: '#FFFFFF',
  },
  flexibility: {
    accent: '#8B5CF6',
    lip: '#6836D6',
    soft: '#F5F3FF',
    softBorder: '#DDD6FE',
    softText: '#6D28D9',
    onAccent: '#FFFFFF',
  },
  spatial: {
    accent: '#6366F1',
    lip: '#4345C9',
    soft: '#EEF2FF',
    softBorder: '#C7D2FE',
    softText: '#4338CA',
    onAccent: '#FFFFFF',
  },
};

const DARK_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#FF5C7C',
    lip: '#B82342',
    soft: '#2B1726',
    softBorder: '#59253F',
    softText: '#FF9EB2',
    onAccent: '#FFFFFF',
  },
  attention: {
    accent: '#FF9F1C',
    lip: '#B86600',
    soft: '#2C2014',
    softBorder: '#5C3F19',
    softText: '#FFC875',
    onAccent: '#1D1204',
  },
  speed: {
    accent: '#FACC15',
    lip: '#A88200',
    soft: '#292514',
    softBorder: '#574B1A',
    softText: '#FDE68A',
    onAccent: '#1A1604',
  },
  math: {
    accent: '#60A5FA',
    lip: '#2563EB',
    soft: '#14223B',
    softBorder: '#264375',
    softText: '#93C5FD',
    onAccent: '#09162E',
  },
  language: {
    accent: '#34D399',
    lip: '#059669',
    soft: '#122926',
    softBorder: '#1E5448',
    softText: '#6EE7B7',
    onAccent: '#052118',
  },
  logic: {
    accent: '#22D3EE',
    lip: '#0891B2',
    soft: '#112733',
    softBorder: '#1C4E63',
    softText: '#67E8F9',
    onAccent: '#041C24',
  },
  flexibility: {
    accent: '#A78BFA',
    lip: '#6D28D9',
    soft: '#221A3B',
    softBorder: '#433075',
    softText: '#C4B5FD',
    onAccent: '#14092B',
  },
  spatial: {
    accent: '#818CF8',
    lip: '#4F46E5',
    soft: '#1A1F3E',
    softBorder: '#333C7A',
    softText: '#A5B4FC',
    onAccent: '#0B0E2E',
  },
};

export const BRIO_LIGHT: BrioTheme = {
  dark: false,
  canvas: '#F6F7FB',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF1F8',
  track: '#E4E8F2',
  border: '#E2E7F2',
  cardLip: '#D2D9E8',
  ink: '#151828',
  inkSecondary: '#58617B',
  inkMuted: '#8B94AD',
  primary: '#4F46E5',
  primaryLip: '#3730A3',
  primarySoft: '#EEF2FF',
  primarySoftText: '#3730A3',
  primaryOn: '#FFFFFF',
  mint: '#10B981',
  mintLip: '#047857',
  mintSoft: '#E6F9F2',
  mintText: '#047857',
  amber: '#FF9500',
  amberLip: '#CC7000',
  amberSoft: '#FFF3DF',
  amberText: '#B45309',
  coral: '#FF4D6D',
  coralLip: '#C9184A',
  coralSoft: '#FFEBF0',
  coralText: '#BE123C',
  violet: '#7C3AED',
  violetLip: '#5B21B6',
  violetSoft: '#F3EEFF',
  violetText: '#6D28D9',
  sky: '#0EA5E9',
  skyLip: '#0369A1',
  skySoft: '#E8F7FF',
  skyText: '#0369A1',
  navBg: 'rgba(255, 255, 255, 0.96)',
  navBorder: '#E2E7F2',
  navActiveBg: '#EEF2FF',
  navActiveInk: '#4F46E5',
  navIdleInk: '#7E87A1',
  domains: LIGHT_DOMAINS,
};

export const BRIO_DARK: BrioTheme = {
  dark: true,
  canvas: '#0F1221',
  surface: '#181E34',
  surfaceAlt: '#212946',
  track: '#273052',
  border: '#2B355B',
  cardLip: '#090C18',
  ink: '#F5F7FF',
  inkSecondary: '#A4AECB',
  inkMuted: '#6D7799',
  primary: '#6366F1',
  primaryLip: '#4338CA',
  primarySoft: '#222652',
  primarySoftText: '#C7D2FE',
  primaryOn: '#FFFFFF',
  mint: '#2DD4A0',
  mintLip: '#058C60',
  mintSoft: '#122E2A',
  mintText: '#6EE7B7',
  amber: '#FFB020',
  amberLip: '#C47700',
  amberSoft: '#2E2212',
  amberText: '#FCD34D',
  coral: '#FF5C7C',
  coralLip: '#BD1E43',
  coralSoft: '#301625',
  coralText: '#FDA4AF',
  violet: '#A78BFA',
  violetLip: '#6D28D9',
  violetSoft: '#241B42',
  violetText: '#DDD6FE',
  sky: '#38BDF8',
  skyLip: '#0284C7',
  skySoft: '#11283D',
  skyText: '#7DD3FC',
  navBg: 'rgba(21, 26, 46, 0.96)',
  navBorder: '#2B355B',
  navActiveBg: 'rgba(99, 102, 241, 0.22)',
  navActiveInk: '#A5B4FC',
  navIdleInk: '#7C86A8',
  domains: DARK_DOMAINS,
};

export const BrioFonts = {
  display: Fonts?.sans ?? 'Manrope',
  sans: Fonts?.sans ?? 'Manrope',
  mono: Fonts?.mono ?? 'JetBrainsMono',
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
