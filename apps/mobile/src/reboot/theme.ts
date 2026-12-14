/**
 * Legacy compatibility bridge for CORTEX palette consumers -> PRISM Obsidian/Alabaster.
 * Ensures every game component and secondary route inherits PRISM's pure obsidian
 * and alabaster luxury studio visual language automatically.
 */
import { useColorScheme } from 'react-native';

import { useOptionalSettings } from '@/components/settings/settings-provider';
import { DEFAULT_THEME_ID, resolveThemeMode } from '@/theme/registry';
import { DomainColors, type DomainName } from '@/theme/tokens';

export interface CortexPalette {
  readonly dark: boolean;
  readonly paper: string;
  readonly vellum: string;
  readonly field: string;
  readonly ink: string;
  readonly inkSecondary: string;
  readonly muted: string;
  readonly rule: string;
  readonly ruleStrong: string;
  readonly stage: string;
  readonly stageRaised: string;
  readonly stageInk: string;
  readonly stageMuted: string;
  readonly stageBorder: string;
  readonly phosphor: string;
  readonly phosphorInk: string;
  readonly ctaBg: string;
  readonly ctaInk: string;
  readonly ctaLip: string;
  readonly brass: string;
  readonly brassSoft: string;
  readonly brassInk: string;
  readonly coral: string;
  readonly coralSoft: string;
  readonly emerald: string;
  readonly emeraldSoft: string;
  readonly domains: typeof DomainColors.light | typeof DomainColors.dark;
}

export const CORTEX_LIGHT: CortexPalette = {
  dark: false,
  paper: '#F7F6F3',
  vellum: '#FFFFFF',
  field: '#EFECE7',
  ink: '#0C0D11',
  inkSecondary: '#4E5361',
  muted: '#808594',
  rule: 'rgba(12, 13, 17, 0.09)',
  ruleStrong: 'rgba(12, 13, 17, 0.22)',
  stage: '#050608',
  stageRaised: '#11131B',
  stageInk: '#F7F8FA',
  stageMuted: '#98A0B2',
  stageBorder: 'rgba(255, 255, 255, 0.12)',
  phosphor: '#FFFFFF',
  phosphorInk: '#050608',
  ctaBg: '#0B0C10',
  ctaInk: '#FFFFFF',
  ctaLip: '#000000',
  brass: '#D97706',
  brassSoft: '#FEF3DF',
  brassInk: '#854D0E',
  coral: '#E11D48',
  coralSoft: '#FFE4E8',
  emerald: '#059669',
  emeraldSoft: '#E2F7F0',
  domains: DomainColors.light,
};

export const CORTEX_DARK: CortexPalette = {
  dark: true,
  paper: '#000000',
  vellum: '#0B0C10',
  field: '#14161F',
  ink: '#F7F8FA',
  inkSecondary: '#9CA3B5',
  muted: '#61687A',
  rule: 'rgba(255, 255, 255, 0.08)',
  ruleStrong: 'rgba(255, 255, 255, 0.18)',
  stage: '#050608',
  stageRaised: '#10121A',
  stageInk: '#F7F8FA',
  stageMuted: '#8B93A7',
  stageBorder: 'rgba(255, 255, 255, 0.12)',
  phosphor: '#FFFFFF',
  phosphorInk: '#050608',
  ctaBg: '#FFFFFF',
  ctaInk: '#050608',
  ctaLip: '#C7CDD9',
  brass: '#FBBF24',
  brassSoft: 'rgba(251, 191, 36, 0.14)',
  brassInk: '#FDE68A',
  coral: '#FB7185',
  coralSoft: 'rgba(251, 113, 133, 0.15)',
  emerald: '#34D399',
  emeraldSoft: 'rgba(52, 211, 153, 0.14)',
  domains: DomainColors.dark,
};

export function useCortexTheme(): CortexPalette {
  const scheme = useColorScheme();
  const themeId = useOptionalSettings()?.themeId ?? DEFAULT_THEME_ID;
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
