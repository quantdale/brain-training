/**
 * CORTEX — Bespoke Nano Banana Illustrated Asset Registry & Domain Metadata.
 *
 * Every PNG is statically required so Metro bundles it cleanly offline on
 * Android, iOS, and Web.
 */
import type { ImageSourcePropType } from 'react-native';

import type { DomainName } from '@/theme/tokens';

export interface CortexDomainMeta {
  readonly key: DomainName;
  readonly category: string;
  readonly chapter: string;
  readonly shortName: string;
  readonly roomTitle: string;
  readonly poeticLine: string;
  readonly flagshipGameId: string;
  readonly artwork: ImageSourcePropType;
}

export const CORTEX_HERO_ART = {
  expeditionLight: require('../../assets/reboot/hero-expedition-light.jpg') as ImageSourcePropType,
  expeditionDark: require('../../assets/reboot/hero-expedition-dark.jpg') as ImageSourcePropType,
  workoutVictory: require('../../assets/reboot/workout-victory.jpg') as ImageSourcePropType,
  signalLab: require('../../assets/reboot/signal-lab.jpg') as ImageSourcePropType,
  studioCrest: require('../../assets/reboot/studio-crest.jpg') as ImageSourcePropType,
  achievementCrown: require('../../assets/reboot/achievement-crown.jpg') as ImageSourcePropType,
} as const;

export const CORTEX_DOMAINS: readonly CortexDomainMeta[] = [
  {
    key: 'memory',
    category: 'Memory',
    chapter: '01',
    shortName: 'Recall',
    roomTitle: 'The Memory Palace',
    poeticLine: 'Hold patterns, sequences, and spatial traces in luminous clarity.',
    flagshipGameId: 'memory-grid-recall',
    artwork: require('../../assets/reboot/domain-memory.jpg') as ImageSourcePropType,
  },
  {
    key: 'attention',
    category: 'Attention',
    chapter: '02',
    shortName: 'Focus',
    roomTitle: 'The Prism Gallery',
    poeticLine: 'Isolate one clear signal amid dense visual noise.',
    flagshipGameId: 'attention-visual-search',
    artwork: require('../../assets/reboot/domain-attention.jpg') as ImageSourcePropType,
  },
  {
    key: 'speed',
    category: 'Speed',
    chapter: '03',
    shortName: 'Tempo',
    roomTitle: 'The Chronograph Hall',
    poeticLine: 'Sharpen split-second perception and decisive reflex timing.',
    flagshipGameId: 'speed-reaction-time',
    artwork: require('../../assets/reboot/domain-speed.jpg') as ImageSourcePropType,
  },
  {
    key: 'math',
    category: 'Math',
    chapter: '04',
    shortName: 'Numbers',
    roomTitle: 'The Balance Foundry',
    poeticLine: 'Build effortless numeric intuition and rapid mental calculation.',
    flagshipGameId: 'math-fast-math',
    artwork: require('../../assets/reboot/domain-math.jpg') as ImageSourcePropType,
  },
  {
    key: 'language',
    category: 'Language',
    chapter: '05',
    shortName: 'Words',
    roomTitle: 'The Letterpress Aviary',
    poeticLine: 'Weave vocabulary, context, and verbal agility with precision.',
    flagshipGameId: 'language-word-scramble',
    artwork: require('../../assets/reboot/domain-language.jpg') as ImageSourcePropType,
  },
  {
    key: 'logic',
    category: 'Logic & Problem Solving',
    chapter: '06',
    shortName: 'Logic',
    roomTitle: 'The Cipher Aqueduct',
    poeticLine: 'Deduce hidden structures, rules, and elegant solutions.',
    flagshipGameId: 'logic-code-cracker',
    artwork: require('../../assets/reboot/domain-logic.jpg') as ImageSourcePropType,
  },
  {
    key: 'flexibility',
    category: 'Flexibility',
    chapter: '07',
    shortName: 'Switch',
    roomTitle: 'The Mobius Bridge',
    poeticLine: 'Override impulse and pivot cleanly as rules invert mid-flight.',
    flagshipGameId: 'flexibility-color-stroop',
    artwork: require('../../assets/reboot/domain-flexibility.jpg') as ImageSourcePropType,
  },
  {
    key: 'spatial',
    category: 'Spatial',
    chapter: '08',
    shortName: 'Space',
    roomTitle: 'The Isometric Observatory',
    poeticLine: 'Rotate, fold, and navigate architecture inside your mind.',
    flagshipGameId: 'spatial-mental-rotation',
    artwork: require('../../assets/reboot/domain-spatial.jpg') as ImageSourcePropType,
  },
] as const;

export const CORTEX_DOMAIN_BY_KEY: Readonly<Record<DomainName, CortexDomainMeta>> = {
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
  return (
    CORTEX_DOMAINS.find((d) => d.category === category) ??
    CORTEX_DOMAINS[0]
  );
}

export const FLAGSHIP_REBOOT_GAMES = [
  {
    id: 'memory-grid-recall',
    tag: 'LUMINOUS MATRIX',
    domain: 'memory' as DomainName,
    blurb: 'Choreographed ceramic vault tiles & precision recall',
  },
  {
    id: 'speed-reaction-time',
    tag: 'REFLEX REACTOR',
    domain: 'speed' as DomainName,
    blurb: 'Sonar tension rings, shockwave bursts & ms telemetry',
  },
  {
    id: 'flexibility-color-stroop',
    tag: 'CHROMATIC CLASH',
    domain: 'flexibility' as DomainName,
    blurb: 'Kinetic poster trials, rule flips & tactile swatch keys',
  },
  {
    id: 'math-fast-math',
    tag: 'MECHANICAL SPRINT',
    domain: 'math' as DomainName,
    blurb: 'Recessed tactical readout & 3D tactile number pad',
  },
  {
    id: 'spatial-mental-rotation',
    tag: 'KINETIC BLUEPRINT',
    domain: 'spatial' as DomainName,
    blurb: 'Isometric drafting polyominoes on an architect grid',
  },
  {
    id: 'logic-code-cracker',
    tag: 'CIPHER VAULT',
    domain: 'logic' as DomainName,
    blurb: 'Enamel cipher discs & brass vault-unlock deduction',
  },
] as const;
