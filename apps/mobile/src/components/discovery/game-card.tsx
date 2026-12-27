import { domainKeyFor } from '@/components/shell/domain';
import { useBrioTheme } from '@/brio/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MasteryTier } from '@/mastery';
import { DomainColors } from '@/theme/tokens';

const TIER_LABEL: Record<MasteryTier, string> = {
  unplayed: 'New',
  learning: 'Learning',
  developing: 'Developing',
  proficient: 'Proficient',
  advanced: 'Advanced',
  mastered: 'Mastered',
};

export function masteryTierLabel(tier: MasteryTier): string {
  return TIER_LABEL[tier];
}

export interface DomainHue {
  base: string;
  soft: string;
  softText: string;
  on: string;
}

export function useDomainHue(category: string): DomainHue | null {
  const theme = useTheme() as unknown as Record<string, string | undefined>;
  const scheme = useBrioTheme().dark ? 'dark' : 'light';
  const domain = domainKeyFor(category);
  if (!domain) {
    return null;
  }
  const flat: DomainHue = {
    base: theme[domain] ?? '',
    soft: theme[`${domain}Soft`] ?? '',
    softText: theme[`${domain}SoftText`] ?? '',
    on: theme[`${domain}On`] ?? '',
  };
  if (flat.base && flat.soft && flat.softText && flat.on) {
    return flat;
  }
  const family = DomainColors[scheme][domain];
  return { base: family.base, soft: family.soft, softText: family.softText, on: family.on };
}
