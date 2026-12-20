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
import { Colors, DomainColors, Fonts, type DomainName } from '@/theme/tokens';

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
  /** Base sky/canvas fallback beneath the painted backdrop. */
  readonly canvas: string;
  /** Solid card surface (used for modals & opaque stages). */
  readonly surface: string;
  /** Translucent frosted card letting the painted world breathe through. */
  readonly cardGlass: string;
  /** Slightly denser glass for active hero controls & overlays. */
  readonly cardGlassStrong: string;
  /** Quiet secondary/sunken surface for pills & chips. */
  readonly surfaceAlt: string;
  /** Progress track background. */
  readonly track: string;
  /** Crisp luminous border. */
  readonly border: string;
  /** Physical 3D bottom lip under sculpted cards. */
  readonly cardLip: string;
  /** Subtle top specular rim highlight. */
  readonly rimHighlight: string;
  /** Primary ink. */
  readonly ink: string;
  /** Secondary body ink. */
  readonly inkSecondary: string;
  /** Tertiary metadata ink. */
  readonly inkMuted: string;
  /** Hero game primary (Warm Sunset Coral-Terracotta — never corporate blue). */
  readonly primary: string;
  readonly primaryLip: string;
  readonly primarySoft: string;
  readonly primarySoftText: string;
  readonly primaryOn: string;
  /** Vibrant jewel-gouache semantics. */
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
  /** Floating game dock styling. */
  readonly navBg: string;
  readonly navBorder: string;
  readonly navActiveBg: string;
  readonly navActiveInk: string;
  readonly navIdleInk: string;
  /** 8 jewel-gouache realm palettes. */
  readonly domains: Record<DomainName, DomainSwatch>;
}

const LIGHT_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#D94B6A',
    lip: '#A62D49',
    soft: 'rgba(253, 236, 241, 0.92)',
    softBorder: '#F3C7D2',
    softText: '#9E2944',
    onAccent: DomainColors.light.memory.on,
  },
  attention: {
    accent: '#DC772A',
    lip: '#A65214',
    soft: 'rgba(254, 242, 228, 0.92)',
    softBorder: '#F4D4B4',
    softText: '#994A10',
    onAccent: DomainColors.light.attention.on,
  },
  speed: {
    accent: '#0E97A8',
    lip: '#086C78',
    soft: 'rgba(229, 248, 250, 0.92)',
    softBorder: '#B7E5EC',
    softText: '#086673',
    onAccent: DomainColors.light.speed.on,
  },
  math: {
    accent: '#345ED4',
    lip: '#2142A1',
    soft: 'rgba(235, 242, 254, 0.92)',
    softBorder: '#C5D6F8',
    softText: '#1F3F99',
    onAccent: DomainColors.light.math.on,
  },
  language: {
    accent: '#1B926A',
    lip: '#11694B',
    soft: 'rgba(231, 248, 241, 0.92)',
    softBorder: '#BCE4D3',
    softText: '#106649',
    onAccent: DomainColors.light.language.on,
  },
  logic: {
    accent: '#1C7B8A',
    lip: '#115863',
    soft: 'rgba(231, 245, 248, 0.92)',
    softBorder: '#BCE0E6',
    softText: '#105560',
    onAccent: DomainColors.light.logic.on,
  },
  flexibility: {
    accent: '#784FD4',
    lip: '#5432A3',
    soft: 'rgba(241, 236, 254, 0.92)',
    softBorder: '#D5C6FA',
    softText: '#4F2E9C',
    onAccent: DomainColors.light.flexibility.on,
  },
  spatial: {
    accent: '#4A5ACF',
    lip: '#313E9E',
    soft: 'rgba(237, 240, 254, 0.92)',
    softBorder: '#C7CEF8',
    softText: '#2F3B99',
    onAccent: DomainColors.light.spatial.on,
  },
};

const DARK_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#E05A78',
    lip: '#A8334E',
    soft: 'rgba(66, 26, 48, 0.78)',
    softBorder: 'rgba(245, 130, 158, 0.32)',
    softText: '#FFA8BC',
    onAccent: DomainColors.dark.memory.on,
  },
  attention: {
    accent: '#DF7F32',
    lip: '#A35415',
    soft: 'rgba(66, 39, 20, 0.78)',
    softBorder: 'rgba(255, 179, 92, 0.32)',
    softText: '#FFCA8A',
    onAccent: DomainColors.dark.attention.on,
  },
  speed: {
    accent: '#12A0B2',
    lip: '#096F7D',
    soft: 'rgba(14, 52, 66, 0.80)',
    softBorder: 'rgba(79, 224, 238, 0.32)',
    softText: '#84EEF7',
    onAccent: DomainColors.dark.speed.on,
  },
  math: {
    accent: '#4571E6',
    lip: '#294DB3',
    soft: 'rgba(24, 42, 88, 0.80)',
    softBorder: 'rgba(130, 172, 255, 0.32)',
    softText: '#ADC9FF',
    onAccent: DomainColors.dark.math.on,
  },
  language: {
    accent: '#1F9E74',
    lip: '#127051',
    soft: 'rgba(16, 56, 48, 0.80)',
    softBorder: 'rgba(84, 227, 174, 0.30)',
    softText: '#8EF0CB',
    onAccent: DomainColors.dark.language.on,
  },
  logic: {
    accent: '#238B9C',
    lip: '#14606E',
    soft: 'rgba(16, 48, 62, 0.80)',
    softBorder: 'rgba(92, 212, 228, 0.30)',
    softText: '#8CE2EE',
    onAccent: DomainColors.dark.logic.on,
  },
  flexibility: {
    accent: '#865CE6',
    lip: '#5C38B0',
    soft: 'rgba(46, 30, 86, 0.80)',
    softBorder: 'rgba(182, 148, 255, 0.32)',
    softText: '#CDB8FF',
    onAccent: DomainColors.dark.flexibility.on,
  },
  spatial: {
    accent: '#596AE0',
    lip: '#3A48AB',
    soft: 'rgba(30, 38, 86, 0.80)',
    softBorder: 'rgba(148, 162, 255, 0.32)',
    softText: '#B8C2FF',
    onAccent: DomainColors.dark.spatial.on,
  },
};

export const BRIO_LIGHT: BrioTheme = {
  dark: false,
  canvas: '#FDF4E7',
  surface: '#FFFDF9',
  cardGlass: 'rgba(255, 252, 245, 0.88)',
  cardGlassStrong: 'rgba(255, 252, 246, 0.95)',
  surfaceAlt: 'rgba(244, 234, 219, 0.86)',
  track: 'rgba(218, 200, 178, 0.56)',
  border: 'rgba(214, 192, 168, 0.72)',
  cardLip: '#D9C3AA',
  rimHighlight: 'rgba(255, 255, 255, 0.75)',
  ink: '#1F1B2E',
  inkSecondary: '#57506B',
  inkMuted: Colors.light.textMuted,
  // Warm Sunset Terracotta-Coral hero CTA
  primary: '#DE543E',
  primaryLip: '#AC3624',
  primarySoft: 'rgba(254, 236, 232, 0.94)',
  primarySoftText: '#A83220',
  primaryOn: Colors.light.accentOn,
  // Jewel-Gouache Semantics
  mint: '#19946E',
  mintLip: '#106B4F',
  mintSoft: 'rgba(230, 248, 240, 0.94)',
  mintText: '#0F694D',
  mintOn: Colors.light.successOn,
  amber: '#D47E1E',
  amberLip: '#A15B0F',
  amberSoft: 'rgba(254, 243, 224, 0.94)',
  amberText: '#94520B',
  amberOn: Colors.light.warningOn,
  coral: '#D64257',
  coralLip: '#A3293B',
  coralSoft: 'rgba(254, 235, 239, 0.94)',
  coralText: '#9E2436',
  coralOn: Colors.light.dangerOn,
  violet: '#784FD4',
  violetLip: '#5432A3',
  violetSoft: 'rgba(241, 236, 254, 0.94)',
  violetText: '#4F2E9C',
  sky: '#0E97A8',
  skyLip: '#086C78',
  skySoft: 'rgba(229, 248, 250, 0.94)',
  skyText: '#086673',
  // Floating Frosted Parchment Dock
  navBg: 'rgba(255, 250, 241, 0.93)',
  navBorder: 'rgba(214, 192, 168, 0.78)',
  navActiveBg: 'rgba(222, 84, 62, 0.14)',
  navActiveInk: '#C43E29',
  navIdleInk: '#6B6380',
  domains: LIGHT_DOMAINS,
};

export const BRIO_DARK: BrioTheme = {
  dark: true,
  canvas: '#0A1026',
  surface: '#141D3D',
  cardGlass: 'rgba(16, 24, 54, 0.78)',
  cardGlassStrong: 'rgba(18, 27, 60, 0.91)',
  surfaceAlt: 'rgba(28, 40, 82, 0.78)',
  track: 'rgba(130, 162, 235, 0.22)',
  border: 'rgba(168, 200, 255, 0.20)',
  cardLip: 'rgba(6, 10, 26, 0.90)',
  rimHighlight: 'rgba(205, 226, 255, 0.22)',
  ink: '#F6F8FF',
  inkSecondary: '#B5C2E3',
  inkMuted: Colors.dark.textMuted,
  // Warm Glowing Lantern Coral CTA — shines like temple lanterns against midnight indigo
  primary: '#E65E47',
  primaryLip: '#AD3A27',
  primarySoft: 'rgba(84, 34, 38, 0.80)',
  primarySoftText: '#FFB0A1',
  primaryOn: Colors.dark.accentOn,
  // Bioluminescent Starlight Semantics
  mint: '#1C9B74',
  mintLip: '#106E51',
  mintSoft: 'rgba(16, 58, 50, 0.80)',
  mintText: '#7CF2CA',
  mintOn: Colors.dark.successOn,
  amber: '#CF8121',
  amberLip: '#995A0E',
  amberSoft: 'rgba(68, 46, 18, 0.80)',
  amberText: '#FFD682',
  amberOn: Colors.dark.warningOn,
  coral: '#D6485D',
  coralLip: '#9E2B3D',
  coralSoft: 'rgba(74, 24, 38, 0.80)',
  coralText: '#FFA6B4',
  coralOn: Colors.dark.dangerOn,
  violet: '#865CE6',
  violetLip: '#5C38B0',
  violetSoft: 'rgba(46, 30, 86, 0.80)',
  violetText: '#CDB8FF',
  sky: '#149EB0',
  skyLip: '#0B6F7D',
  skySoft: 'rgba(14, 54, 68, 0.80)',
  skyText: '#84EEF7',
  // Floating Midnight Glass Dock
  navBg: 'rgba(12, 19, 44, 0.88)',
  navBorder: 'rgba(168, 200, 255, 0.22)',
  navActiveBg: 'rgba(230, 94, 71, 0.22)',
  navActiveInk: '#FFB0A1',
  navIdleInk: '#8C9CC4',
  domains: DARK_DOMAINS,
};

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
