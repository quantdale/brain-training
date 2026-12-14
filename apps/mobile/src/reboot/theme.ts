/**
 * CORTEX — Tactile Cognitive Observatory Theme System.
 *
 * Dual art-directed palettes:
 *  - Sunlit Archival Linen (Light): warm hand-pressed paper, deep botanical
 *    obsidian ink, stone fields, forest-emerald actions, phosphor chartreuse sparks.
 *  - Nocturnal Brass Observatory (Dark): deep nocturnal slate-green inkwell,
 *    warm ivory parchment copy, luminous phosphor-lime highlights, warm brass accents.
 */
import { useColorScheme } from 'react-native';

import { useSettings } from '@/components/settings/settings-provider';
import { resolveThemeMode } from '@/theme/registry';
import { DomainColors, type DomainName } from '@/theme/tokens';

export interface CortexPalette {
  readonly dark: boolean;
  /** Primary archival canvas (Sunlit Linen / Nocturnal Inkwell). */
  readonly paper: string;
  /** Elevated vellum/slate panel. */
  readonly vellum: string;
  /** Recessed warm stone / deep slate field. */
  readonly field: string;
  /** Primary editorial ink. */
  readonly ink: string;
  /** Secondary body ink. */
  readonly inkSecondary: string;
  /** Quiet metadata / mono plate ink. */
  readonly muted: string;
  /** Architectural hairline rule. */
  readonly rule: string;
  /** Emphasized structural border. */
  readonly ruleStrong: string;
  /** High-contrast nocturnal observatory stage (used for interactive canvases). */
  readonly stage: string;
  /** Raised panel inside the nocturnal stage. */
  readonly stageRaised: string;
  /** Crisp warm-ivory reading ink on nocturnal stages. */
  readonly stageInk: string;
  /** Muted label ink on nocturnal stages. */
  readonly stageMuted: string;
  /** Hairline grid/border on nocturnal stages. */
  readonly stageBorder: string;
  /** Signature electric phosphor-lime spark. */
  readonly phosphor: string;
  /** Deep ink drawn on phosphor-lime fills. */
  readonly phosphorInk: string;
  /** Botanical forest primary fill (light) / luminous phosphor (dark). */
  readonly ctaBg: string;
  /** Text drawn on ctaBg. */
  readonly ctaInk: string;
  /** Physical 3D lip under primary tactile keys. */
  readonly ctaLip: string;
  /** Warm brass gold for streaks, coins, and honors. */
  readonly brass: string;
  readonly brassSoft: string;
  readonly brassInk: string;
  /** Vermilion coral for streaks/alerts. */
  readonly coral: string;
  readonly coralSoft: string;
  /** Emerald for verified completion. */
  readonly emerald: string;
  readonly emeraldSoft: string;
  /** Domain pigments resolved for the active mode. */
  readonly domains: typeof DomainColors.light | typeof DomainColors.dark;
}

export const CORTEX_LIGHT: CortexPalette = {
  dark: false,
  paper: '#F5EFE4',
  vellum: '#FBF8F1',
  field: '#EAE1D0',
  ink: '#16221E',
  inkSecondary: '#47514A',
  muted: '#6E6B5F',
  rule: '#D5CBB7',
  ruleStrong: '#8F8573',
  stage: '#14211D',
  stageRaised: '#1D2F29',
  stageInk: '#F4EDE0',
  stageMuted: '#9FB1A6',
  stageBorder: 'rgba(216, 255, 90, 0.16)',
  phosphor: '#C7EB48',
  phosphorInk: '#14211D',
  ctaBg: '#16382E',
  ctaInk: '#F6F2E8',
  ctaLip: '#0B1F19',
  brass: '#B57D06',
  brassSoft: '#FBF0D1',
  brassInk: '#6B4803',
  coral: '#D4521E',
  coralSoft: '#FCE6DA',
  emerald: '#18794E',
  emeraldSoft: '#D8F1E4',
  domains: DomainColors.light,
};

export const CORTEX_DARK: CortexPalette = {
  dark: true,
  paper: '#0D1316',
  vellum: '#151E22',
  field: '#1B262B',
  ink: '#F4EDE0',
  inkSecondary: '#B5BBB1',
  muted: '#859089',
  rule: '#2A373D',
  ruleStrong: '#5B6F76',
  stage: '#0A0F12',
  stageRaised: '#141D22',
  stageInk: '#F4EDE0',
  stageMuted: '#8FA19A',
  stageBorder: 'rgba(216, 255, 90, 0.2)',
  phosphor: '#D8FF5A',
  phosphorInk: '#101B16',
  ctaBg: '#D8FF5A',
  ctaInk: '#101B16',
  ctaLip: '#89A825',
  brass: '#F5C842',
  brassSoft: '#33270B',
  brassInk: '#FDE8A6',
  coral: '#FF8A54',
  coralSoft: '#381E12',
  emerald: '#3EE09A',
  emeraldSoft: '#102D22',
  domains: DomainColors.dark,
};

export function useCortexTheme(): CortexPalette {
  const scheme = useColorScheme();
  const { themeId } = useSettings();
  const mode = resolveThemeMode(themeId, scheme === 'dark' ? 'dark' : 'light');
  return mode === 'dark' ? CORTEX_DARK : CORTEX_LIGHT;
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
