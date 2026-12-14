/**
 * PRISM — Museum-Grade 3D Optical Sculpture Registry & Collectible Relics.
 *
 * Every artifact is rendered on pure OLED pitch-black (#000000) so it floats
 * seamlessly on Obsidian stages without rectangular frames or boxy borders.
 */
import type { ImageSourcePropType } from 'react-native';

import type { DomainName } from '@/theme/tokens';

export interface PrismWorldMeta {
  readonly key: DomainName;
  readonly category: string;
  readonly name: string;
  readonly epithet: string;
  readonly material: string;
  readonly glow: string;
  readonly secondaryGlow: string;
  readonly artwork: ImageSourcePropType;
}

export const PRISM_HERO_ART = {
  core: require('../../assets/prism/prism-core.jpg') as ImageSourcePropType,
  apexRelic: require('../../assets/prism/relic-apex.jpg') as ImageSourcePropType,
  flowOrb: require('../../assets/prism/flow-orb.jpg') as ImageSourcePropType,
};

export const PRISM_WORLDS: readonly PrismWorldMeta[] = [
  {
    key: 'memory',
    category: 'Memory',
    name: 'Memory',
    epithet: 'Rose Quartz Lattice',
    material: 'Working recall & spatial retention',
    glow: '#FF7EA8',
    secondaryGlow: '#FB7185',
    artwork: require('../../assets/prism/world-memory.jpg') as ImageSourcePropType,
  },
  {
    key: 'attention',
    category: 'Attention',
    name: 'Attention',
    epithet: 'Titanium Optical Iris',
    material: 'Selective focus & visual precision',
    glow: '#FBBF24',
    secondaryGlow: '#F59E0B',
    artwork: require('../../assets/prism/world-attention.jpg') as ImageSourcePropType,
  },
  {
    key: 'speed',
    category: 'Speed',
    name: 'Speed',
    epithet: 'Solar Kinetic Turbine',
    material: 'Split-second reflex & processing velocity',
    glow: '#FDE047',
    secondaryGlow: '#F59E0B',
    artwork: require('../../assets/prism/world-speed.jpg') as ImageSourcePropType,
  },
  {
    key: 'math',
    category: 'Math',
    name: 'Math',
    epithet: 'Cobalt Dodecahedron',
    material: 'Mental arithmetic & numerical intuition',
    glow: '#60A5FA',
    secondaryGlow: '#3B82F6',
    artwork: require('../../assets/prism/world-math.jpg') as ImageSourcePropType,
  },
  {
    key: 'language',
    category: 'Language',
    name: 'Language',
    epithet: 'Emerald Möbius Ribbon',
    material: 'Verbal fluency & semantic agility',
    glow: '#34D399',
    secondaryGlow: '#10B981',
    artwork: require('../../assets/prism/world-language.jpg') as ImageSourcePropType,
  },
  {
    key: 'logic',
    category: 'Logic & Problem Solving',
    name: 'Logic',
    epithet: 'Obsidian Monolith',
    material: 'Deduction, rules & causal reasoning',
    glow: '#22D3EE',
    secondaryGlow: '#06B6D4',
    artwork: require('../../assets/prism/world-logic.jpg') as ImageSourcePropType,
  },
  {
    key: 'flexibility',
    category: 'Flexibility',
    name: 'Flexibility',
    epithet: 'Dichroic Torus Knot',
    material: 'Task switching & cognitive inhibition',
    glow: '#C084FC',
    secondaryGlow: '#A855F7',
    artwork: require('../../assets/prism/world-flexibility.jpg') as ImageSourcePropType,
  },
  {
    key: 'spatial',
    category: 'Spatial',
    name: 'Spatial',
    epithet: 'Sapphire Stairwell',
    material: 'Mental rotation & geometric perspective',
    glow: '#818CF8',
    secondaryGlow: '#6366F1',
    artwork: require('../../assets/prism/world-spatial.jpg') as ImageSourcePropType,
  },
];

export const PRISM_WORLD_BY_KEY: Record<DomainName, PrismWorldMeta> = {
  memory: PRISM_WORLDS[0],
  attention: PRISM_WORLDS[1],
  speed: PRISM_WORLDS[2],
  math: PRISM_WORLDS[3],
  language: PRISM_WORLDS[4],
  logic: PRISM_WORLDS[5],
  flexibility: PRISM_WORLDS[6],
  spatial: PRISM_WORLDS[7],
};

export function getPrismWorldByCategory(category: string | undefined): PrismWorldMeta {
  const found = PRISM_WORLDS.find((w) => w.category === category);
  return found ?? PRISM_WORLDS[0];
}

export interface PrismRelic {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly story: string;
  readonly glow: string;
  readonly artwork: ImageSourcePropType;
  readonly requirementLabel: string;
  readonly checkUnlocked: (stats: {
    totalSessions: number;
    streak: number;
    level: number;
    ratedDomains: number;
    xp: number;
  }) => boolean;
}

export const PRISM_RELICS: readonly PrismRelic[] = [
  {
    id: 'first-light',
    name: 'First Light Monolith',
    subtitle: 'Origin Crystal',
    story: 'Awarded the moment you enter the PRISM studio. Every refracted facet begins as pure dark obsidian.',
    glow: '#A5B4FC',
    artwork: PRISM_HERO_ART.core,
    requirementLabel: 'Always awakened',
    checkUnlocked: () => true,
  },
  {
    id: 'rose-lattice',
    name: 'Memory Palace Lattice',
    subtitle: 'Quartz Artifact',
    story: 'Crystallized working recall. Unlocked after logging your first cognitive session.',
    glow: '#FF7EA8',
    artwork: PRISM_WORLD_BY_KEY.memory.artwork,
    requirementLabel: 'Complete 1 session',
    checkUnlocked: (s) => s.totalSessions >= 1,
  },
  {
    id: 'optical-iris',
    name: 'Amber Optical Aperture',
    subtitle: 'Precision Lens',
    story: 'Forged from unbroken focus across consecutive days of practice.',
    glow: '#FBBF24',
    artwork: PRISM_WORLD_BY_KEY.attention.artwork,
    requirementLabel: 'Reach a 2-day ritual streak',
    checkUnlocked: (s) => s.streak >= 2,
  },
  {
    id: 'kinetic-turbine',
    name: 'Solar Kinetic Sphere',
    subtitle: 'Velocity Relic',
    story: 'Liquid chrome spinning at peak neural velocity. Earned after 5 total sessions.',
    glow: '#FDE047',
    artwork: PRISM_WORLD_BY_KEY.speed.artwork,
    requirementLabel: 'Complete 5 sessions',
    checkUnlocked: (s) => s.totalSessions >= 5,
  },
  {
    id: 'dichroic-torus',
    name: 'Dichroic Flux Torus',
    subtitle: 'Adaptation Relic',
    story: 'Refracts across multiple cognitive domains simultaneously without losing clarity.',
    glow: '#C084FC',
    artwork: PRISM_WORLD_BY_KEY.flexibility.artwork,
    requirementLabel: 'Train across 3+ domains',
    checkUnlocked: (s) => s.ratedDomains >= 3,
  },
  {
    id: 'apex-crown',
    name: 'The Apex Crown',
    subtitle: 'Rare Mastery Relic',
    story: 'Diamond optical glass threaded with liquid champagne gold. Reserved for deeply disciplined minds.',
    glow: '#F5C953',
    artwork: PRISM_HERO_ART.apexRelic,
    requirementLabel: 'Reach Level 5 or 10 sessions',
    checkUnlocked: (s) => s.level >= 5 || s.totalSessions >= 10,
  },
];

export interface CuratedPlaylist {
  readonly id: string;
  readonly title: string;
  readonly duration: string;
  readonly accent: string;
  readonly artwork: ImageSourcePropType;
  readonly gameIds: readonly string[];
  readonly mood: string;
}

export const CURATED_PLAYLISTS: readonly CuratedPlaylist[] = [
  {
    id: 'morning-ignition',
    title: 'Morning Ignition',
    duration: '3 min',
    accent: '#FDE047',
    artwork: PRISM_WORLD_BY_KEY.speed.artwork,
    gameIds: ['speed-reaction-time', 'math-fast-math', 'flexibility-color-stroop'],
    mood: 'Wake up reflexes, arithmetic & switching',
  },
  {
    id: 'deep-architecture',
    title: 'Deep Logic',
    duration: '5 min',
    accent: '#22D3EE',
    artwork: PRISM_WORLD_BY_KEY.logic.artwork,
    gameIds: ['logic-code-cracker', 'spatial-mental-rotation', 'logic-deduction-table'],
    mood: 'Deduction, spatial geometry & proof',
  },
  {
    id: 'memory-palace',
    title: 'Memory Palace',
    duration: '4 min',
    accent: '#FF7EA8',
    artwork: PRISM_WORLD_BY_KEY.memory.artwork,
    gameIds: ['memory-grid-recall', 'memory-pair-recall', 'memory-running-order'],
    mood: 'Spatial matrices & working recall',
  },
  {
    id: 'laser-aperture',
    title: 'Laser Focus',
    duration: '3 min',
    accent: '#FBBF24',
    artwork: PRISM_WORLD_BY_KEY.attention.artwork,
    gameIds: ['attention-visual-search', 'attention-odd-one-out', 'attention-symbol-tracker'],
    mood: 'Visual scanning & sustained vigilance',
  },
];
