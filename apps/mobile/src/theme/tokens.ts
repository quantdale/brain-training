import { Platform, type TextStyle } from 'react-native';

if (Platform.OS === 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- load web CSS lazily so native and Node test bundles never parse CSS
  require('@/global.css');
}

export interface ColorFamily {
  base: string;
  text: string;
  soft: string;
  softText: string;
  on: string;
}

export type SemanticName =
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'streak'
  | 'xp'
  | 'currency';

export type DomainName =
  | 'memory'
  | 'attention'
  | 'speed'
  | 'math'
  | 'language'
  | 'logic'
  | 'flexibility'
  | 'spatial';

export const Families = {
  light: {
    accent: { base: '#DE543E', text: '#A83220', soft: '#FEECE8', softText: '#8C2718', on: '#050408' },
    success: { base: '#19946E', text: '#0F694D', soft: '#E6F8F0', softText: '#0B523C', on: '#050408' },
    warning: { base: '#D47E1E', text: '#94520B', soft: '#FEF3E0', softText: '#753F06', on: '#050408' },
    danger: { base: '#D64257', text: '#9E2436', soft: '#FEEBEF', softText: '#7E1A28', on: '#050408' },
    info: { base: '#0E97A8', text: '#086673', soft: '#E5F8FA', softText: '#054F59', on: '#050408' },
    streak: { base: '#DC772A', text: '#994A10', soft: '#FEF2E4', softText: '#7A3A0B', on: '#050408' },
    xp: { base: '#784FD4', text: '#4F2E9C', soft: '#F1ECFE', softText: '#3C217A', on: '#FFFFFF' },
    currency: { base: '#C68715', text: '#875908', soft: '#FEF6DF', softText: '#694404', on: '#050408' },
  },
  dark: {
    accent: { base: '#E65E47', text: '#FFB0A1', soft: '#4D2227', softText: '#FFD1C8', on: '#050408' },
    success: { base: '#1C9B74', text: '#7CF2CA', soft: '#103A32', softText: '#B2FAE2', on: '#050408' },
    warning: { base: '#CF8121', text: '#FFD682', soft: '#442E12', softText: '#FFE7B5', on: '#050408' },
    danger: { base: '#D6485D', text: '#FFA6B4', soft: '#4A1826', softText: '#FFCDD5', on: '#050408' },
    info: { base: '#149EB0', text: '#84EEF7', soft: '#0E3644', softText: '#B8F6FC', on: '#050408' },
    streak: { base: '#DF7F32', text: '#FFCA8A', soft: '#422714', softText: '#FFE1BD', on: '#050408' },
    xp: { base: '#865CE6', text: '#CDB8FF', soft: '#2E1E56', softText: '#E4D8FF', on: '#050408' },
    currency: { base: '#D4921D', text: '#FFE08A', soft: '#402F12', softText: '#FFF0C2', on: '#050408' },
  },
} as const satisfies { light: Record<SemanticName, ColorFamily>; dark: Record<SemanticName, ColorFamily> };

export const DomainColors = {
  light: {
    memory: { base: '#D94B6A', text: '#9E2944', soft: '#FDECF1', softText: '#7D1E34', on: '#050408' },
    attention: { base: '#DC772A', text: '#994A10', soft: '#FEF2E4', softText: '#7A3A0B', on: '#050408' },
    speed: { base: '#0E97A8', text: '#086673', soft: '#E5F8FA', softText: '#054F59', on: '#050408' },
    math: { base: '#345ED4', text: '#1F3F99', soft: '#EBF2FE', softText: '#173078', on: '#FFFFFF' },
    language: { base: '#1B926A', text: '#106649', soft: '#E7F8F1', softText: '#0B4D37', on: '#050408' },
    logic: { base: '#1C7B8A', text: '#105560', soft: '#E7F5F8', softText: '#0B4049', on: '#FFFFFF' },
    flexibility: { base: '#784FD4', text: '#4F2E9C', soft: '#F1ECFE', softText: '#3C217A', on: '#FFFFFF' },
    spatial: { base: '#4A5ACF', text: '#2F3B99', soft: '#EDF0FE', softText: '#232C78', on: '#FFFFFF' },
  },
  dark: {
    memory: { base: '#E05A78', text: '#FFA8BC', soft: '#421A30', softText: '#FFD0DB', on: '#050408' },
    attention: { base: '#DF7F32', text: '#FFCA8A', soft: '#422714', softText: '#FFE1BD', on: '#050408' },
    speed: { base: '#12A0B2', text: '#84EEF7', soft: '#0E3442', softText: '#B8F6FC', on: '#050408' },
    math: { base: '#4571E6', text: '#ADC9FF', soft: '#182A58', softText: '#D2E2FF', on: '#050408' },
    language: { base: '#1F9E74', text: '#8EF0CB', soft: '#103830', softText: '#C2F8E3', on: '#050408' },
    logic: { base: '#238B9C', text: '#8CE2EE', soft: '#10303E', softText: '#BFEFF6', on: '#050408' },
    flexibility: { base: '#865CE6', text: '#CDB8FF', soft: '#2E1E56', softText: '#E4D8FF', on: '#050408' },
    spatial: { base: '#596AE0', text: '#B8C2FF', soft: '#1E2656', softText: '#D8DDFF', on: '#FFFFFF' },
  },
} as const satisfies { light: Record<DomainName, ColorFamily>; dark: Record<DomainName, ColorFamily> };

export const DOMAIN_ORDER: readonly DomainName[] = [
  'memory',
  'attention',
  'speed',
  'math',
  'language',
  'logic',
  'flexibility',
  'spatial',
];

interface NeutralTheme {
  text: string;
  textSecondary: string;
  textMuted: string;
  background: string;
  backgroundElement: string;
  backgroundSelected: string;
  surface: string;
  stage: string;
  stageInk: string;
  stageWarn: string;
  stageError: string;
  stageMuted: string;
  stageBorder: string;
  stageFill: string;
  surfaceRaised: string;
  surfaceSunken: string;
  meterTrack: string;
  border: string;
  borderStrong: string;
  ctaPrimary: string;
  ctaPrimaryOn: string;
  accentStrong: string;
  scrim: string;
  overlaySurface: string;
  overlayText: string;
  overlayTextMuted: string;
}

const NEUTRALS = {
  light: {
    text: '#1F1B2E',
    textSecondary: '#57506B',
    textMuted: '#6A627E',
    background: '#FDF4E7',
    backgroundElement: '#F4EADB',
    backgroundSelected: '#EAE0D0',
    surface: '#FFFDF9',
    surfaceRaised: '#FFFDF9',
    surfaceSunken: '#F4EADB',
    meterTrack: '#E6D8C6',
    stage: '#FFFDF9',
    stageInk: '#1F1B2E',
    stageWarn: '#94520B',
    stageError: '#9E2436',
    stageMuted: '#57506B',
    stageBorder: '#E2D0BC',
    stageFill: '#F7EFE2',
    border: '#E2D0BC',
    borderStrong: '#9A8069',
    ctaPrimary: '#DE543E',
    ctaPrimaryOn: '#050408',
    accentStrong: '#B83C28',
    scrim: 'rgba(20, 16, 36, 0.56)',
    overlaySurface: 'rgba(18, 25, 56, 0.96)',
    overlayText: '#F6F8FF',
    overlayTextMuted: '#B5C2E3',
  },
  dark: {
    text: '#F6F8FF',
    textSecondary: '#B5C2E3',
    textMuted: '#8393BA',
    background: '#0A1026',
    backgroundElement: '#141D3D',
    backgroundSelected: '#1D2954',
    surface: '#141D3D',
    surfaceRaised: '#1B2752',
    surfaceSunken: '#0E1530',
    meterTrack: '#253463',
    stage: '#101836',
    stageInk: '#F6F8FF',
    stageWarn: '#FFD682',
    stageError: '#FFA6B4',
    stageMuted: '#B5C2E3',
    stageBorder: '#2C3D70',
    stageFill: '#1B2752',
    border: '#2B3B6B',
    borderStrong: '#5B72AF',
    ctaPrimary: '#E65E47',
    ctaPrimaryOn: '#050408',
    accentStrong: '#C24632',
    scrim: 'rgba(6, 10, 26, 0.78)',
    overlaySurface: 'rgba(14, 21, 48, 0.97)',
    overlayText: '#F6F8FF',
    overlayTextMuted: '#B5C2E3',
  },
} as const satisfies { light: NeutralTheme; dark: NeutralTheme };

export type ColorTheme = NeutralTheme &
  Record<SemanticName, string> &
  Record<`${SemanticName}Text` | `${SemanticName}Soft` | `${SemanticName}SoftText` | `${SemanticName}On`, string> &
  Record<DomainName, string> &
  Record<`${DomainName}Text` | `${DomainName}Soft` | `${DomainName}SoftText` | `${DomainName}On`, string>;

function flattenFamilies(families: Record<SemanticName, ColorFamily>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, family] of Object.entries(families)) {
    flat[name] = family.base;
    flat[`${name}Text`] = family.text;
    flat[`${name}Soft`] = family.soft;
    flat[`${name}SoftText`] = family.softText;
    flat[`${name}On`] = family.on;
  }
  return flat;
}

function flattenDomains(domains: Record<DomainName, ColorFamily>): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, family] of Object.entries(domains)) {
    flat[name] = family.base;
    flat[`${name}Text`] = family.text;
    flat[`${name}Soft`] = family.soft;
    flat[`${name}SoftText`] = family.softText;
    flat[`${name}On`] = family.on;
  }
  return flat;
}

export const Colors: { readonly light: ColorTheme; readonly dark: ColorTheme } = {
  light: {
    ...NEUTRALS.light,
    ...flattenFamilies(Families.light),
    ...flattenDomains(DomainColors.light),
  } as ColorTheme,
  dark: {
    ...NEUTRALS.dark,
    ...flattenFamilies(Families.dark),
    ...flattenDomains(DomainColors.dark),
  } as ColorTheme,
};

export type ThemeColor = keyof ColorTheme;

export const METRIC_COLOR_KEYS = {
  xp: 'xp',
  streak: 'streak',
  time: 'info',
  accuracy: 'success',
  currency: 'currency',
  score: 'accent',
} as const satisfies Record<string, ThemeColor>;

export type MetricName = keyof typeof METRIC_COLOR_KEYS;

export const Fonts = Platform.select({
  ios: {
    sans: 'Manrope',
    serif: 'InstrumentSerif',
    serifItalic: 'InstrumentSerifItalic',
    rounded: 'Manrope',
    mono: 'JetBrainsMono',
  },
  default: {
    sans: 'Manrope',
    serif: 'InstrumentSerif',
    serifItalic: 'InstrumentSerifItalic',
    rounded: 'Manrope',
    mono: 'JetBrainsMono',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    serifItalic: 'var(--font-serif-italic)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Depth = {
  lip: 'rgba(0, 0, 0, 0.24)',
  core: 'rgba(0, 0, 0, 0.32)',
} as const;

export const Spacing = {
  half: 2,
  one: 4,
  oneHalf: 6,
  two: 8,
  twoHalf: 12,
  three: 16,
  threeHalf: 20,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radii = {
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 22,
  pill: 999,
} as const;

export interface TypographyToken {
  size: number;
  lineHeight: number;
  weight: TextStyle['fontWeight'];
  tracking?: number;
  tabular?: boolean;
}

export const Typography: Record<
  | 'eyebrow'
  | 'caption'
  | 'label'
  | 'bodySmall'
  | 'body'
  | 'bodyRead'
  | 'bodyLarge'
  | 'headline'
  | 'title'
  | 'display'
  | 'gameTitle'
  | 'resultHeadline'
  | 'numeral'
  | 'numeralLg'
  | 'numeralXl',
  TypographyToken
> = {
  eyebrow: { size: 12, lineHeight: 16, weight: '600', tracking: 0.6 },
  caption: { size: 12, lineHeight: 17, weight: '400' },
  label: { size: 13, lineHeight: 18, weight: '600' },
  bodySmall: { size: 14, lineHeight: 21, weight: '400' },
  body: { size: 16, lineHeight: 24, weight: '400' },
  bodyRead: { size: 16, lineHeight: 26, weight: '400' },
  bodyLarge: { size: 17, lineHeight: 24, weight: '600' },
  headline: { size: 22, lineHeight: 29, weight: '700', tracking: -0.3 },
  title: { size: 28, lineHeight: 36, weight: '700', tracking: -0.5 },
  display: { size: 36, lineHeight: 44, weight: '700', tracking: -0.8 },
  gameTitle: { size: 21, lineHeight: 28, weight: '700', tracking: -0.3 },
  resultHeadline: { size: 28, lineHeight: 36, weight: '700', tracking: -0.5 },
  numeral: { size: 20, lineHeight: 26, weight: '700', tabular: true },
  numeralLg: { size: 28, lineHeight: 36, weight: '700', tabular: true, tracking: -0.5 },
  numeralXl: { size: 48, lineHeight: 56, weight: '700', tabular: true, tracking: -1 },
};

export type TypographyName = keyof typeof Typography;

export const BottomTabInset = Platform.select({ ios: 50, android: 80, web: 64, default: 0 }) ?? 0;

export interface ElevationLevel {
  boxShadow: string;
  elevation: number;
}

export const Elevation: Record<'none' | 'flat' | 'card' | 'raised' | 'hero' | 'overlay', ElevationLevel> = {
  none: { boxShadow: 'none', elevation: 0 },
  flat: { boxShadow: 'none', elevation: 0 },
  card: { boxShadow: 'none', elevation: 0 },
  raised: { boxShadow: '0 10px 28px rgba(12, 13, 15, 0.14)', elevation: 4 },
  hero: { boxShadow: '0 14px 36px rgba(12, 13, 15, 0.18)', elevation: 6 },
  overlay: { boxShadow: '0 24px 56px rgba(5, 6, 8, 0.34)', elevation: 16 },
};

export type ElevationName = keyof typeof Elevation;

export const Motion = {
  press: 90,
  quick: 140,
  base: 220,
  entrance: 280,
  hero: 340,
  celebration: 700,
  stagger: 60,
  travel: 14,
} as const;

export interface SpringPreset {
  damping: number;
  stiffness: number;
  mass: number;
}

export const Springs: Record<'press' | 'progress' | 'hero', SpringPreset> = {
  press: { damping: 20, stiffness: 380, mass: 0.6 },
  progress: { damping: 16, stiffness: 200, mass: 0.8 },
  hero: { damping: 12, stiffness: 150, mass: 1 },
};

export const Breakpoints = {
  compact: 480,
  medium: 768,
} as const;

export type LayoutTier = 'compact' | 'medium' | 'expanded';

export const ScreenGutter: Record<LayoutTier, number> = {
  compact: 16,
  medium: 20,
  expanded: 28,
};

export const GridColumns: Record<LayoutTier, number> = {
  compact: 1,
  medium: 2,
  expanded: 3,
};

export const MaxContentWidth = 800;

export const WideContentWidth = 960;

export const CompactLayoutMaxWidth = Breakpoints.compact;
export const MediumLayoutMaxWidth = Breakpoints.medium;

export const HomeIndicatorInset = 34;
