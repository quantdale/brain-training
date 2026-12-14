/**
 * Design tokens — single source of truth for the app's visual language.
 *
 * Everything visual (colour, spacing, type, radii, elevation, motion, layout)
 * comes from this file. Screens and components must not hardcode magic colours
 * or sizes; add a token here instead of inventing a one-off value.
 *
 * Atelier Light & Dark (change 082, REFERO_AND_DESIGN_SYSTEM.md): warm alabaster
 * Light (`#FAFBF9`/`#FFFFFF`) and deep obsidian Dark (`#0E1117`/`#161B22`),
 * bundled humanist Manrope type, theme-native game stages (`stage` matches
 * `surface`), warm amber-gold `currency` in both modes, and 8 non-colliding
 * domain identities.
 *
 * Colour contract: every family exposes five slots so callers pick the right
 * one instead of guessing contrast:
 *   - `base`      filled surfaces (buttons, chart fills, badges)  ≥3:1 vs surface
 *   - `text`      that family as text on surface/background       ≥4.5:1
 *   - `soft`      tinted background for cards, chips, rows
 *   - `softText`  text drawn on `soft`                            ≥4.5:1
 *   - `on`        text/glyph drawn on `base`                      ≥4.5:1
 * `theme/__tests__/contrast.test.ts` asserts every one of those ratios in both
 * schemes, so a palette edit that breaks accessibility fails the build.
 */

import { Platform, type TextStyle } from 'react-native';

// Web-only: `global.css` defines the `--font-*` CSS variables referenced by
// `Fonts` below. Kept out of the native/test bundles (jest has no CSS
// transform, so a static import would break the test pipeline).
if (Platform.OS === 'web') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/global.css');
}

/** Slot structure shared by every coloured family (semantic + domain). */
export interface ColorFamily {
  /** Filled surface (buttons, chart fills, badges). */
  base: string;
  /** The family used as text on surface/background. */
  text: string;
  /** Tinted background for cards, chips and rows. */
  soft: string;
  /** Text drawn on `soft`. */
  softText: string;
  /** Text or glyph drawn on `base`. */
  on: string;
}

/** Semantic colour family names. */
export type SemanticName =
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'streak'
  | 'xp'
  | 'currency';

/** Domain identity colour names (constitution §8 browse categories). */
export type DomainName =
  | 'memory'
  | 'attention'
  | 'speed'
  | 'math'
  | 'language'
  | 'logic'
  | 'flexibility'
  | 'spatial';

/**
 * Semantic families — CORTEX Sunlit Archival Linen (Light) & Nocturnal Brass
 * Observatory (Dark). Saturated mid-century editorial pigments with crisp
 * contrast in both schemes.
 */
export const Families = {
  light: {
    // PRISM Alabaster Gallery — pure obsidian primary, crisp optical spectrum
    accent: { base: '#0B0C10', text: '#0B0C10', soft: '#ECEEF3', softText: '#14161D', on: '#FFFFFF' },
    success: { base: '#12805C', text: '#0E6B4C', soft: '#E3F6EE', softText: '#0A4E37', on: '#FFFFFF' },
    warning: { base: '#C77A08', text: '#9A5D04', soft: '#FDF2DC', softText: '#754602', on: '#FFFFFF' },
    danger: { base: '#D4364B', text: '#B02538', soft: '#FDE7EA', softText: '#871828', on: '#FFFFFF' },
    info: { base: '#2563EB', text: '#1D4ED8', soft: '#E8F0FE', softText: '#1E3A8A', on: '#FFFFFF' },
    streak: { base: '#E85D2C', text: '#C2461B', soft: '#FDECE6', softText: '#8F300F', on: '#FFFFFF' },
    xp: { base: '#7C3AED', text: '#6D28D9', soft: '#F1EAFF', softText: '#4C1D95', on: '#FFFFFF' },
    currency: { base: '#C48414', text: '#94620A', soft: '#FCF3DC', softText: '#6E4705', on: '#FFFFFF' },
  },
  dark: {
    // PRISM Obsidian Studio — luminous pearl/white primary, chromatic crystal refraction
    accent: { base: '#FFFFFF', text: '#F4F6FA', soft: '#171923', softText: '#E8ECF5', on: '#050608' },
    success: { base: '#34D399', text: '#6EE7B7', soft: '#0D261F', softText: '#A7F3D0', on: '#041C14' },
    warning: { base: '#FBBF24', text: '#FCD34D', soft: '#291F0B', softText: '#FDE68A', on: '#1C1404' },
    danger: { base: '#FB7185', text: '#FDA4AF', soft: '#2E1218', softText: '#FECDD3', on: '#24080E' },
    info: { base: '#60A5FA', text: '#93C5FD', soft: '#0F1F38', softText: '#BFDBFE', on: '#06152B' },
    streak: { base: '#FF8A5B', text: '#FFA882', soft: '#2E170F', softText: '#FFD1BC', on: '#240C05' },
    xp: { base: '#A78BFA', text: '#C4B5FD', soft: '#1D1433', softText: '#DDD6FE', on: '#130A26' },
    currency: { base: '#F5C953', text: '#F9DC82', soft: '#29200A', softText: '#FDE9A8', on: '#1F1603' },
  },
} as const satisfies { light: Record<SemanticName, ColorFamily>; dark: Record<SemanticName, ColorFamily> };

/**
 * Domain identity colours: 8 optical glass refraction spectra tuned for
 * pure Obsidian (#000000) and Alabaster Gallery (#F8F7F4).
 */
export const DomainColors = {
  light: {
    memory: { base: '#D94B7A', text: '#B33560', soft: '#FDE8EF', softText: '#852244', on: '#FFFFFF' },
    attention: { base: '#D97706', text: '#B45309', soft: '#FEF3DF', softText: '#853D06', on: '#FFFFFF' },
    speed: { base: '#CA8A04', text: '#A16207', soft: '#FEF7DC', softText: '#784804', on: '#FFFFFF' },
    math: { base: '#2563EB', text: '#1D4ED8', soft: '#E8F0FE', softText: '#1E3A8A', on: '#FFFFFF' },
    language: { base: '#059669', text: '#047857', soft: '#E2F7F0', softText: '#065F46', on: '#FFFFFF' },
    logic: { base: '#0891B2', text: '#0E7490', soft: '#E2F6FA', softText: '#155E75', on: '#FFFFFF' },
    flexibility: { base: '#7C3AED', text: '#6D28D9', soft: '#F1EAFF', softText: '#4C1D95', on: '#FFFFFF' },
    spatial: { base: '#4F46E5', text: '#4338CA', soft: '#EAECFF', softText: '#312E81', on: '#FFFFFF' },
  },
  dark: {
    memory: { base: '#FF7EA8', text: '#FFA3C1', soft: '#261019', softText: '#FFD0DF', on: '#240712' },
    attention: { base: '#FBBF24', text: '#FCD34D', soft: '#261C09', softText: '#FDE68A', on: '#1F1403' },
    speed: { base: '#FDE047', text: '#FEF08A', soft: '#25210A', softText: '#FEF9C3', on: '#1C1903' },
    math: { base: '#60A5FA', text: '#93C5FD', soft: '#0E1C33', softText: '#DBEAFE', on: '#061429' },
    language: { base: '#34D399', text: '#6EE7B7', soft: '#0B241C', softText: '#D1FAE5', on: '#041C14' },
    logic: { base: '#22D3EE', text: '#67E8F9', soft: '#092229', softText: '#CFFAFE', on: '#031A21' },
    flexibility: { base: '#C084FC', text: '#D8B4FE', soft: '#1F1133', softText: '#F3E8FF', on: '#140826' },
    spatial: { base: '#818CF8', text: '#A5B4FC', soft: '#131633', softText: '#E0E7FF', on: '#0A0D29' },
  },
} as const satisfies { light: Record<DomainName, ColorFamily>; dark: Record<DomainName, ColorFamily> };

/** Canonical domain order used by charts, legends and filters. */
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

/** Neutral slots: canvas, surfaces, borders and copy. */
interface NeutralTheme {
  /** Primary copy colour. */
  text: string;
  /** Secondary copy: labels, supporting lines. */
  textSecondary: string;
  /** Tertiary copy: metadata and captions on muted surfaces. */
  textMuted: string;
  /** Page background behind cards. */
  background: string;
  /** Legacy surface key kept for template-derived components (ThemedView). */
  backgroundElement: string;
  /** Legacy selected-row surface key kept for template-derived components. */
  backgroundSelected: string;
  /** Card/sheet surface above the page background. */
  surface: string;
  /** Theme-native play/result stage panel (change 082): matches the active
   *  theme surface (`#FFFFFF` light / `#161B22` dark), paired with {@link stageInk}. */
  stage: string;
  /** Reading type drawn on the stage panel. */
  stageInk: string;
  /** Urgent/warning text ON the stage panel (contrast-verified against `stage`). */
  stageWarn: string;
  /** Error text ON the stage panel. */
  stageError: string;
  /** Secondary/muted text ON the stage panel. */
  stageMuted: string;
  /** Hairline border ON the stage panel. */
  stageBorder: string;
  /** Translucent chip/instrument fill ON the stage panel. */
  stageFill: string;
  /** Surface for the hero/elevated card of a screen. */
  surfaceRaised: string;
  /** Recessed surface for wells, tracks and inline code. */
  surfaceSunken: string;
  /** Unfilled part of a progress meter; must stay visible on `surface`. */
  meterTrack: string;
  /** Decorative hairline border. */
  border: string;
  /** Interactive boundary (inputs, toggles, outlines) — ≥3:1 vs surface. */
  borderStrong: string;
  /** Primary pill CTA fill (high-contrast graphite in light, ivory in dark). */
  ctaPrimary: string;
  /** Text/glyph drawn on {@link ctaPrimary} — ≥4.5:1. */
  ctaPrimaryOn: string;
  /** Pressed/active variant of the brand accent (tactile button states). */
  accentStrong: string;
  /** Scrim behind completion/celebration overlays. */
  scrim: string;
  /** Floating overlay banner surface (reward celebration), theme-invariant. */
  overlaySurface: string;
  /** Primary copy on overlay surfaces. */
  overlayText: string;
  /** Secondary copy on overlay surfaces. */
  overlayTextMuted: string;
}

const NEUTRALS = {
  light: {
    text: '#0C0D11',
    textSecondary: '#4E5260',
    textMuted: '#808594',
    background: '#F7F6F3',
    backgroundElement: '#EFECE7',
    backgroundSelected: '#E5E2DC',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
    surfaceSunken: '#F0EFEA',
    meterTrack: '#E3E1DA',
    stage: '#050608',
    stageInk: '#F7F8FA',
    stageWarn: '#FBBF24',
    stageError: '#FB7185',
    stageMuted: '#98A0B2',
    stageBorder: 'rgba(255, 255, 255, 0.12)',
    stageFill: 'rgba(255, 255, 255, 0.06)',
    border: 'rgba(12, 13, 17, 0.08)',
    borderStrong: 'rgba(12, 13, 17, 0.2)',
    ctaPrimary: '#0B0C10',
    ctaPrimaryOn: '#FFFFFF',
    accentStrong: '#000000',
    scrim: 'rgba(5, 6, 8, 0.65)',
    overlaySurface: 'rgba(11, 12, 16, 0.96)',
    overlayText: '#F7F8FA',
    overlayTextMuted: '#9BA3B5',
  },
  dark: {
    text: '#F7F8FA',
    textSecondary: '#A1A7B8',
    textMuted: '#636A7B',
    background: '#000000',
    backgroundElement: '#0D0E13',
    backgroundSelected: '#171922',
    surface: '#0C0D12',
    surfaceRaised: '#14161F',
    surfaceSunken: '#050608',
    meterTrack: '#1E212D',
    stage: '#000000',
    stageInk: '#F7F8FA',
    stageWarn: '#FBBF24',
    stageError: '#FB7185',
    stageMuted: '#8B93A7',
    stageBorder: 'rgba(255, 255, 255, 0.11)',
    stageFill: 'rgba(255, 255, 255, 0.06)',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.2)',
    ctaPrimary: '#FFFFFF',
    ctaPrimaryOn: '#050608',
    accentStrong: '#E8ECF5',
    scrim: 'rgba(0, 0, 0, 0.82)',
    overlaySurface: 'rgba(10, 11, 16, 0.97)',
    overlayText: '#F7F8FA',
    overlayTextMuted: '#98A0B3',
  },
} as const satisfies { light: NeutralTheme; dark: NeutralTheme };

/**
 * Flat colour theme: neutral slots plus every family slot under its own key
 * (`accent`, `accentText`, `accentSoft`, `accentSoftText`, `accentOn`, …).
 * The flat shape is what `themeColor="accentSoft"` and `ThemedView type=` use.
 */
export type ColorTheme = NeutralTheme &
  Record<SemanticName, string> &
  Record<`${SemanticName}Text` | `${SemanticName}Soft` | `${SemanticName}SoftText` | `${SemanticName}On`, string> &
  Record<DomainName, string> &
  Record<`${DomainName}Text` | `${DomainName}Soft` | `${DomainName}SoftText` | `${DomainName}On`, string>;

/** Expand structured families into the flat key space. */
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

/**
 * Expand domain identities into the flat key space too (`memory`, `memorySoft`, …),
 * so callers can colour category chrome with `themeColor="memorySoft"` or
 * `Card tone="memorySoft"` instead of importing `DomainColors` and reading the
 * scheme themselves. Campaign 026 surface packets needed exactly this.
 */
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

/**
 * Light + dark colour palettes. Built from {@link NEUTRALS} and
 * {@link Families} so a value exists in exactly one place; the spread result
 * matches {@link ColorTheme} by construction (verified by the token test).
 */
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

/** Semantic colour slot usable by themed components (`ThemedView`, `ThemedText`). */
export type ThemeColor = keyof ColorTheme;

/**
 * Metric identity — a metric keeps the same colour everywhere it appears
 * (results, progress, home), so users learn the colour language once.
 */
export const METRIC_COLOR_KEYS = {
  xp: 'xp',
  streak: 'streak',
  time: 'info',
  accuracy: 'success',
  currency: 'currency',
  score: 'accent',
} as const satisfies Record<string, ThemeColor>;

/** Metric identifier accepted by metric-aware components. */
export type MetricName = keyof typeof METRIC_COLOR_KEYS;

/** Bundled editorial InstrumentSerif + humanist Manrope + JetBrainsMono. */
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

/**
 * Depth shading for physical edges. A translucent black always reads as
 * "recessed/under" on saturated, luminous and white surfaces in both themes,
 * which is exactly the button-lip / spark-core shading language; keeping it
 * here stops screens from inventing their own translucency (Campaign 026 R6).
 */
export const Depth = {
  /** 4 dp bottom edge under a filled button face. */
  lip: 'rgba(0, 0, 0, 0.24)',
  /** Centre node of the Spark identity mark. */
  core: 'rgba(0, 0, 0, 0.32)',
} as const;

/** 4pt-based spacing scale. Names are relative (half → six), like the scaffold. */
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

/** Corner radii scale. */
export const Radii = {
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 22,
  pill: 999,
} as const;

/** One step of the type scale. */
export interface TypographyToken {
  size: number;
  lineHeight: number;
  weight: TextStyle['fontWeight'];
  /** Letter spacing in dp (negative tightens display styles). */
  tracking?: number;
  /** Marks numeral styles: fixed digit advance so counters never reflow. */
  tabular?: boolean;
}

/**
 * Typography scale. Weights stay as string literals so they can be spread into
 * styles without narrowing. Hero numerals (`numeral*`) are tabular so animated
 * counters cannot shift the layout around them.
 */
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
  /** Uppercase section eyebrow above a title. */
  eyebrow: { size: 12, lineHeight: 16, weight: '600', tracking: 0.6 },
  /** Small labels, captions, metadata. */
  caption: { size: 12, lineHeight: 17, weight: '400' },
  /** Form/detail labels that pair with a value. */
  label: { size: 13, lineHeight: 18, weight: '600' },
  /** Secondary body text. */
  bodySmall: { size: 14, lineHeight: 21, weight: '400' },
  /** Primary body text. */
  body: { size: 16, lineHeight: 24, weight: '400' },
  /**
   * Long-form reading copy: rules, tutorial concepts, progress narrative.
   * Lighter and roomier than `body` so explanation never shouts like a
   * headline (campaign 055 role split).
   */
  bodyRead: { size: 16, lineHeight: 26, weight: '400' },
  /** Emphasis within body copy. */
  bodyLarge: { size: 17, lineHeight: 24, weight: '600' },
  /** Section headers. */
  headline: { size: 22, lineHeight: 29, weight: '700', tracking: -0.3 },
  /** Screen titles. */
  title: { size: 28, lineHeight: 36, weight: '700', tracking: -0.5 },
  /** Hero/dashboard display. */
  display: { size: 36, lineHeight: 44, weight: '700', tracking: -0.8 },
  /** Game names on stages, panels, tiles and detail (campaign 055 voice). */
  gameTitle: { size: 21, lineHeight: 28, weight: '700', tracking: -0.3 },
  /**
   * The single result band headline on Results. Deliberately heavier and
   * larger than `headline` so the emotional peak outranks surrounding
   * report copy (campaign 055).
   */
  resultHeadline: { size: 28, lineHeight: 36, weight: '700', tracking: -0.5 },
  /** Inline metric (rows, chips). */
  numeral: { size: 20, lineHeight: 26, weight: '700', tabular: true },
  /** Card-level metric. */
  numeralLg: { size: 28, lineHeight: 36, weight: '700', tabular: true, tracking: -0.5 },
  /** Hero metric (rings, results headline). */
  numeralXl: { size: 48, lineHeight: 56, weight: '700', tabular: true, tracking: -1 },
};

/** Typography token name accepted by themed text. */
export type TypographyName = keyof typeof Typography;

/**
 * Bottom inset reserved for the floating web tab bar.
 *
 * Platform keys are explicit so no platform silently falls into `undefined`
 * (campaign009 audit A2: without a `web`/`default` key the value resolved to
 * 0 on web, letting the floating pill bar overlap the last content row).
 * Native tab hosts absorb the device bottom inset themselves; pushed native
 * routes must use their real safe-area inset instead (see
 * `components/screen-shell.tsx`, audit B5).
 */
export const BottomTabInset = Platform.select({ ios: 50, android: 80, web: 64, default: 0 }) ?? 0;

/** One level of the elevation ramp. */
export interface ElevationLevel {
  boxShadow: string;
  elevation: number;
}

/**
 * Elevation ramp. Monotonic visual weight so callers can order surfaces by
 * importance; every level defines both `boxShadow` (iOS/web) and `elevation`
 * (Android), because RN 0.82 deprecates the `shadow*` style props (their
 * deprecation warning docks LogBox over bottom controls).
 */
export const Elevation: Record<'none' | 'flat' | 'card' | 'raised' | 'hero' | 'overlay', ElevationLevel> = {
  none: { boxShadow: 'none', elevation: 0 },
  /** Recessed/grouped content that must not compete. */
  flat: { boxShadow: 'none', elevation: 0 },
  /** Default card: hairline border instead of shadow (lock section 3). */
  card: { boxShadow: 'none', elevation: 0 },
  /** Raised surfaces: the immersive stage card and primary CTAs. */
  raised: { boxShadow: '0 10px 28px rgba(12, 13, 15, 0.14)', elevation: 4 },
  /** The hero surface of a screen. */
  hero: { boxShadow: '0 14px 36px rgba(12, 13, 15, 0.18)', elevation: 6 },
  /** Overlays/modals above everything. */
  overlay: { boxShadow: '0 24px 56px rgba(5, 6, 8, 0.34)', elevation: 16 },
};

/** Elevation level name. */
export type ElevationName = keyof typeof Elevation;

/**
 * Motion durations (ms) for the shared interaction language. Short and
 * non-blocking; celebration is bounded so it can never trap input.
 */
export const Motion = {
  /** Press-in scale feedback. */
  press: 90,
  /** Small state changes (chips, meters). */
  quick: 140,
  /** Standard entrance/fade. */
  base: 220,
  /** Card/modal entrance. */
  entrance: 280,
  /** Hero/celebration entrance. */
  hero: 340,
  /** Bounded celebration period (auto-dismiss). */
  celebration: 700,
  /** Delay between staggered children of a mounting group. */
  stagger: 60,
  /** Maximum travel distance (dp) for an entrance transition. */
  travel: 14,
} as const;

/** Spring physics preset (RN `Animated.spring` / Reanimated `withSpring`). */
export interface SpringPreset {
  damping: number;
  stiffness: number;
  mass: number;
}

/**
 * Spring presets for motion that should feel physical rather than timed:
 * press feedback (snappy, no visible overshoot) and progress fills (settle
 * with a slight overshoot that reads as "counted up").
 */
export const Springs: Record<'press' | 'progress' | 'hero', SpringPreset> = {
  press: { damping: 20, stiffness: 380, mass: 0.6 },
  progress: { damping: 16, stiffness: 200, mass: 0.8 },
  hero: { damping: 12, stiffness: 150, mass: 1 },
};


/**
 * Layout breakpoints. `compact` is phone portrait, `medium` small tablets and
 * landscape phones, `expanded` tablets and wide web views. Consumed through
 * `@/platform/layout` hooks so screens never read raw widths.
 */
export const Breakpoints = {
  compact: 480,
  medium: 768,
} as const;

/** Named layout tier derived from the viewport width. */
export type LayoutTier = 'compact' | 'medium' | 'expanded';

/** Horizontal page gutter per layout tier. */
export const ScreenGutter: Record<LayoutTier, number> = {
  compact: 16,
  medium: 20,
  expanded: 28,
};

/** Number of columns a content grid should use per layout tier. */
export const GridColumns: Record<LayoutTier, number> = {
  compact: 1,
  medium: 2,
  expanded: 3,
};

/** Max content width for phone-first screens; content centers within it. */
export const MaxContentWidth = 800;

/** Max content width once the viewport is wide enough for a two-column body. */
export const WideContentWidth = 960;

/** Layout breakpoints consumed by the responsive helpers in `@/platform/layout`. */
export const CompactLayoutMaxWidth = Breakpoints.compact;
export const MediumLayoutMaxWidth = Breakpoints.medium;

/**
 * Minimum interactive target (dp) — WCAG 2.5.5 / platform guidance.
 *
 * 071: this numeric duplicate is GONE. The canonical definition is
 * `MIN_TOUCH_TARGET` in `@/components/a11y/touch-target`, which also owns the
 * matching style fragment. Two exported names for one number is how a migration
 * ends up half-applied, and a half-applied accessibility constant is worse than
 * either version alone: a reader cannot tell which one a given file is
 * asserting. `kit-contract.test.ts` fails if a second definition returns.
 */

/**
 * Reference height of the iOS home-indicator / Android gesture-navigation
 * bottom zone (~34pt on notched iPhones). Documentation/QA reference value:
 * runtime code should prefer the real safe-area inset reported by
 * `react-native-safe-area-context` over this static estimate.
 */
export const HomeIndicatorInset = 34;
