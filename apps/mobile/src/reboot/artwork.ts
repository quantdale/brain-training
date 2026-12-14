/**
 * Legacy artwork bridge -> PRISM 3D Optical Glass Sculptures.
 * Keeps every existing game-detail, results, and workout component rendering
 * the brand-new museum-grade 3D obsidian sculptures seamlessly.
 */
import type { ImageSourcePropType } from 'react-native';

import {
  PRISM_HERO_ART,
  PRISM_WORLDS,
  PRISM_WORLD_BY_KEY,
  getPrismWorldByCategory,
} from '@/prism/artwork';
import type { DomainName } from '@/theme/tokens';

export interface CortexDomainMeta {
  readonly key: DomainName;
  readonly category: string;
  readonly chapter: string;
  readonly roomTitle: string;
  readonly subtitle: string;
  readonly artwork: ImageSourcePropType;
}

export const CORTEX_HERO_ART = {
  expeditionLight: PRISM_HERO_ART.core,
  expeditionDark: PRISM_HERO_ART.core,
  signalLab: PRISM_HERO_ART.flowOrb,
  workoutVictory: PRISM_HERO_ART.apexRelic,
  studioCrest: PRISM_HERO_ART.core,
  achievementCrown: PRISM_HERO_ART.apexRelic,
} as const;

export const CORTEX_DOMAINS: readonly CortexDomainMeta[] = PRISM_WORLDS.map((w, i) => ({
  key: w.key,
  category: w.category,
  chapter: String(i + 1).padStart(2, '0'),
  roomTitle: w.epithet,
  subtitle: w.material,
  artwork: w.artwork,
}));

export const CORTEX_DOMAIN_BY_KEY: Record<DomainName, CortexDomainMeta> = {
  memory: CORTEX_DOMAINS[0],
  attention: CORTEX_DOMAINS[1],
  speed: CORTEX_DOMAINS[2],
  math: CORTEX_DOMAINS[3],
  language: CORTEX_DOMAINS[4],
  logic: CORTEX_DOMAINS[5],
  flexibility: CORTEX_DOMAINS[6],
  spatial: CORTEX_DOMAINS[7],
};

export function getCortexDomainByCategory(category: string | undefined): CortexDomainMeta {
  const w = getPrismWorldByCategory(category);
  return CORTEX_DOMAIN_BY_KEY[w.key];
}

export const FLAGSHIP_REBOOT_GAMES = [
  { id: 'memory-grid-recall', domain: 'memory' as DomainName, tag: 'MEMORY', blurb: 'Rose quartz lattice recall' },
  { id: 'speed-reaction-time', domain: 'speed' as DomainName, tag: 'SPEED', blurb: 'Precision optical trigger' },
  { id: 'math-fast-math', domain: 'math' as DomainName, tag: 'MATH', blurb: 'Tactile arithmetic sprint' },
  { id: 'flexibility-color-stroop', domain: 'flexibility' as DomainName, tag: 'FLEXIBILITY', blurb: 'Chromatic inhibition clash' },
  { id: 'logic-code-cracker', domain: 'logic' as DomainName, tag: 'LOGIC', blurb: 'Jewel cipher deduction' },
  { id: 'spatial-mental-rotation', domain: 'spatial' as DomainName, tag: 'SPATIAL', blurb: 'Prism silhouette rotation' },
] as const;
