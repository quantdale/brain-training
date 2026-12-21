/**
 * Brain Training — The Mind Atlas Pure Palette Tokens.
 *
 * Kept free of React/storage imports so contrast audits (`@/theme/contrast`)
 * and design-system tests can verify every foreground/background pairing
 * deterministically without mounting providers or native modules.
 *
 * Contrast contract (WCAG 2.1 AA):
 *  - Every filled CTA (`primary`, `mint`, `amber`, `coral`, `violet`, `sky`,
 *    and all 8 `domains[*].accent`) pairs with crisp `#FFFFFF` ink at ≥ 4.5:1
 *    in both Daylight and Starlight.
 *  - Disabled tactile controls use explicit surface/ink tokens (`disabledFill` /
 *    `disabledInk`) instead of `opacity: 0.5`, achieving ≥ 4.5:1 in both modes.
 *  - Floating dock inks (`navActiveInk`, `navIdleInk`) pass ≥ 4.5:1 over the
 *    composited dock surface (`navBg`) and active pill (`navActiveBg`).
 */
import { Colors, type DomainName } from '@/theme/tokens';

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
  /** Explicit high-legibility disabled tactile control surface/border/ink. */
  readonly disabledFill: string;
  readonly disabledBorder: string;
  readonly disabledInk: string;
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
    accent: '#BF3052',
    lip: '#8E1F3A',
    soft: 'rgba(253, 236, 241, 0.92)',
    softBorder: '#F3C7D2',
    softText: '#9E2944',
    onAccent: '#FFFFFF',
  },
  attention: {
    accent: '#B35714',
    lip: '#853D0B',
    soft: 'rgba(254, 242, 228, 0.92)',
    softBorder: '#F4D4B4',
    softText: '#994A10',
    onAccent: '#FFFFFF',
  },
  speed: {
    accent: '#0A7B8A',
    lip: '#065863',
    soft: 'rgba(229, 248, 250, 0.92)',
    softBorder: '#B7E5EC',
    softText: '#086673',
    onAccent: '#FFFFFF',
  },
  math: {
    accent: '#2F57C9',
    lip: '#1E3C96',
    soft: 'rgba(235, 242, 254, 0.92)',
    softBorder: '#C5D6F8',
    softText: '#1F3F99',
    onAccent: '#FFFFFF',
  },
  language: {
    accent: '#117A57',
    lip: '#0A573D',
    soft: 'rgba(231, 248, 241, 0.92)',
    softBorder: '#BCE4D3',
    softText: '#106649',
    onAccent: '#FFFFFF',
  },
  logic: {
    accent: '#15707E',
    lip: '#0D4E59',
    soft: 'rgba(231, 245, 248, 0.92)',
    softBorder: '#BCE0E6',
    softText: '#105560',
    onAccent: '#FFFFFF',
  },
  flexibility: {
    accent: '#6D42CC',
    lip: '#4C299B',
    soft: 'rgba(241, 236, 254, 0.92)',
    softBorder: '#D5C6FA',
    softText: '#4F2E9C',
    onAccent: '#FFFFFF',
  },
  spatial: {
    accent: '#4454C7',
    lip: '#2D3B96',
    soft: 'rgba(237, 240, 254, 0.92)',
    softBorder: '#C7CEF8',
    softText: '#2F3B99',
    onAccent: '#FFFFFF',
  },
};

const DARK_DOMAINS: Record<DomainName, DomainSwatch> = {
  memory: {
    accent: '#BF3052',
    lip: '#8E1F3A',
    soft: 'rgba(66, 26, 48, 0.78)',
    softBorder: 'rgba(245, 130, 158, 0.32)',
    softText: '#FFA8BC',
    onAccent: '#FFFFFF',
  },
  attention: {
    accent: '#B35714',
    lip: '#853D0B',
    soft: 'rgba(66, 39, 20, 0.78)',
    softBorder: 'rgba(255, 179, 92, 0.32)',
    softText: '#FFCA8A',
    onAccent: '#FFFFFF',
  },
  speed: {
    accent: '#0A7B8A',
    lip: '#065863',
    soft: 'rgba(14, 52, 66, 0.80)',
    softBorder: 'rgba(79, 224, 238, 0.32)',
    softText: '#84EEF7',
    onAccent: '#FFFFFF',
  },
  math: {
    accent: '#2F57C9',
    lip: '#1E3C96',
    soft: 'rgba(24, 42, 88, 0.80)',
    softBorder: 'rgba(130, 172, 255, 0.32)',
    softText: '#ADC9FF',
    onAccent: '#FFFFFF',
  },
  language: {
    accent: '#117A57',
    lip: '#0A573D',
    soft: 'rgba(16, 56, 48, 0.80)',
    softBorder: 'rgba(84, 227, 174, 0.30)',
    softText: '#8EF0CB',
    onAccent: '#FFFFFF',
  },
  logic: {
    accent: '#15707E',
    lip: '#0D4E59',
    soft: 'rgba(16, 48, 62, 0.80)',
    softBorder: 'rgba(92, 212, 228, 0.30)',
    softText: '#8CE2EE',
    onAccent: '#FFFFFF',
  },
  flexibility: {
    accent: '#6D42CC',
    lip: '#4C299B',
    soft: 'rgba(46, 30, 86, 0.80)',
    softBorder: 'rgba(182, 148, 255, 0.32)',
    softText: '#CDB8FF',
    onAccent: '#FFFFFF',
  },
  spatial: {
    accent: '#4454C7',
    lip: '#2D3B96',
    soft: 'rgba(30, 38, 86, 0.80)',
    softBorder: 'rgba(148, 162, 255, 0.32)',
    softText: '#B8C2FF',
    onAccent: '#FFFFFF',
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
  disabledFill: '#EAE0D2',
  disabledBorder: '#D4C3AE',
  disabledInk: '#5E556F',
  // Warm Sunset Terracotta-Coral hero CTA (5.12:1 with #FFFFFF ink)
  primary: '#C63D27',
  primaryLip: '#942817',
  primarySoft: 'rgba(254, 236, 232, 0.94)',
  primarySoftText: '#A83220',
  primaryOn: '#FFFFFF',
  // Jewel-Gouache Semantics (all >= 4.98:1 with #FFFFFF ink)
  mint: '#0F7A58',
  mintLip: '#09573E',
  mintSoft: 'rgba(230, 248, 240, 0.94)',
  mintText: '#0F694D',
  mintOn: '#FFFFFF',
  amber: '#A45A0A',
  amberLip: '#783F04',
  amberSoft: 'rgba(254, 243, 224, 0.94)',
  amberText: '#94520B',
  amberOn: '#FFFFFF',
  coral: '#C12B42',
  coralLip: '#8E1B2D',
  coralSoft: 'rgba(254, 235, 239, 0.94)',
  coralText: '#9E2436',
  coralOn: '#FFFFFF',
  violet: '#6D42CC',
  violetLip: '#4C299B',
  violetSoft: 'rgba(241, 236, 254, 0.94)',
  violetText: '#4F2E9C',
  sky: '#0B7B8A',
  skyLip: '#065863',
  skySoft: 'rgba(229, 248, 250, 0.94)',
  skyText: '#086673',
  // Floating Frosted Parchment Dock (active 5.43:1 on pill / 6.46:1 on bar; idle 6.83:1)
  navBg: 'rgba(255, 250, 241, 0.94)',
  navBorder: 'rgba(214, 192, 168, 0.78)',
  navActiveBg: 'rgba(198, 61, 39, 0.12)',
  navActiveInk: '#A8311E',
  navIdleInk: '#5C5470',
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
  disabledFill: '#242F56',
  disabledBorder: 'rgba(168, 200, 255, 0.24)',
  disabledInk: '#B0BDE0',
  // Warm Glowing Lantern Coral CTA (4.94:1 with #FFFFFF ink)
  primary: '#C9402A',
  primaryLip: '#922818',
  primarySoft: 'rgba(84, 34, 38, 0.80)',
  primarySoftText: '#FFB0A1',
  primaryOn: '#FFFFFF',
  // Bioluminescent Starlight Semantics (all >= 4.85:1 with #FFFFFF ink)
  mint: '#0F7A58',
  mintLip: '#09573E',
  mintSoft: 'rgba(16, 58, 50, 0.80)',
  mintText: '#7CF2CA',
  mintOn: '#FFFFFF',
  amber: '#A85C0B',
  amberLip: '#783F04',
  amberSoft: 'rgba(68, 46, 18, 0.80)',
  amberText: '#FFD682',
  amberOn: '#FFFFFF',
  coral: '#C42E45',
  coralLip: '#8E1B2D',
  coralSoft: 'rgba(74, 24, 38, 0.80)',
  coralText: '#FFA6B4',
  coralOn: '#FFFFFF',
  violet: '#7045CF',
  violetLip: '#4C299B',
  violetSoft: 'rgba(46, 30, 86, 0.80)',
  violetText: '#CDB8FF',
  sky: '#0B7D8C',
  skyLip: '#065863',
  skySoft: 'rgba(14, 54, 68, 0.80)',
  skyText: '#84EEF7',
  // Floating Midnight Glass Dock (active 8.04:1 on pill / 10.47:1 on bar; idle 7.83:1)
  navBg: 'rgba(12, 19, 44, 0.90)',
  navBorder: 'rgba(168, 200, 255, 0.22)',
  navActiveBg: 'rgba(230, 94, 71, 0.22)',
  navActiveInk: '#FFB0A1',
  navIdleInk: '#99A9D1',
  domains: DARK_DOMAINS,
};
