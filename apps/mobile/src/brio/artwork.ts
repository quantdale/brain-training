/**
 * Brain Training — Living Game World Artwork, 8 Painted Realm Biomes,
 * Quest Packs & Explorer Milestones.
 *
 * Monument Valley × Two Dots × Alto's Odyssey cohesive gouache & cut-paper
 * visual world. Every screen and live game stage draws from these painted
 * environments and realm dioramas.
 */
import type { ImageSourcePropType } from 'react-native';

import type { DomainName } from '@/theme/tokens';

export const WORLD_BACKDROPS = {
  daylightWorld: require('../../assets/world/env-daylight-world.jpg') as ImageSourcePropType,
  starlightWorld: require('../../assets/world/env-starlight-world.jpg') as ImageSourcePropType,
  arcadeArena: require('../../assets/world/env-arcade-arena.jpg') as ImageSourcePropType,
  observatoryDark: require('../../assets/world/env-observatory-dark.jpg') as ImageSourcePropType,
  sanctuaryDay: require('../../assets/world/env-sanctuary-day.jpg') as ImageSourcePropType,
} as const;

const RELIC_VAULT_ART = require('../../assets/world/relic-vault-chest.jpg') as ImageSourcePropType;
const APP_ICON_ART = require('../../assets/world/app-icon-game.jpg') as ImageSourcePropType;

const REALM_ART = {
  memory: require('../../assets/world/realm-memory.jpg') as ImageSourcePropType,
  attention: require('../../assets/world/realm-attention.jpg') as ImageSourcePropType,
  speed: require('../../assets/world/realm-speed.jpg') as ImageSourcePropType,
  math: require('../../assets/world/realm-math.jpg') as ImageSourcePropType,
  language: require('../../assets/world/realm-language.jpg') as ImageSourcePropType,
  logic: require('../../assets/world/realm-logic.jpg') as ImageSourcePropType,
  flexibility: require('../../assets/world/realm-flexibility.jpg') as ImageSourcePropType,
  spatial: require('../../assets/world/realm-spatial.jpg') as ImageSourcePropType,
} as const;

export const BRIO_ART = {
  pipHappy: RELIC_VAULT_ART,
  pipCelebrate: RELIC_VAULT_ART,
  pipFocus: REALM_ART.logic,
  heroDailyQuest: WORLD_BACKDROPS.daylightWorld,
  heroDailyQuestDark: WORLD_BACKDROPS.starlightWorld,
  heroBlitzArena: WORLD_BACKDROPS.arcadeArena,
  heroVictoryChest: RELIC_VAULT_ART,
  appIcon: APP_ICON_ART,
  trophySpark: REALM_ART.math,
  trophyStreak: REALM_ART.attention,
  trophyMaster: RELIC_VAULT_ART,
  trophyLegend: REALM_ART.spatial,
  worlds: REALM_ART,
  backdrops: WORLD_BACKDROPS,
} as const;

export interface BrioWorldMeta {
  readonly key: DomainName;
  readonly category: string;
  readonly name: string;
  readonly realmTitle: string;
  readonly shortName: string;
  readonly tagline: string;
  readonly accent: string;
  readonly lip: string;
  readonly pastelBg: string;
  readonly darkBg: string;
  readonly glowHex: string;
  readonly art: ImageSourcePropType;
}

export const BRIO_WORLDS: readonly BrioWorldMeta[] = [
  {
    key: 'memory',
    category: 'Memory',
    name: 'Memory',
    realmTitle: 'Blossom Lanterns',
    shortName: 'Memory',
    tagline: 'Hold glowing patterns & recall every sequence',
    accent: '#BF3052',
    lip: '#8E1F3A',
    pastelBg: '#FDEFF2',
    darkBg: '#2A182D',
    glowHex: '#FF7A96',
    art: REALM_ART.memory,
  },
  {
    key: 'attention',
    category: 'Attention',
    name: 'Attention',
    realmTitle: 'Sunburst Canyon',
    shortName: 'Attention',
    tagline: 'Spot hidden beacons & filter distractions',
    accent: '#B35714',
    lip: '#853D0B',
    pastelBg: '#FEF3E7',
    darkBg: '#2C1F1A',
    glowHex: '#FFB35C',
    art: REALM_ART.attention,
  },
  {
    key: 'speed',
    category: 'Speed',
    name: 'Speed',
    realmTitle: 'Coral Currents',
    shortName: 'Speed',
    tagline: 'Ride quick reflexes & swift split-second reads',
    accent: '#0A7B8A',
    lip: '#065863',
    pastelBg: '#E6F9FB',
    darkBg: '#102936',
    glowHex: '#3FE0EE',
    art: REALM_ART.speed,
  },
  {
    key: 'math',
    category: 'Math',
    name: 'Math',
    realmTitle: 'Clockwork Spire',
    shortName: 'Math',
    tagline: 'Snap mental arithmetic & celestial estimation',
    accent: '#2F57C9',
    lip: '#1E3C96',
    pastelBg: '#ECF2FE',
    darkBg: '#152042',
    glowHex: '#73A2FF',
    art: REALM_ART.math,
  },
  {
    key: 'language',
    category: 'Language',
    name: 'Language',
    realmTitle: 'Cloud Pagoda',
    shortName: 'Language',
    tagline: 'Weave crisp words, chains & nuance',
    accent: '#117A57',
    lip: '#0A573D',
    pastelBg: '#E9F8F2',
    darkBg: '#112B28',
    glowHex: '#4DE3AE',
    art: REALM_ART.language,
  },
  {
    key: 'logic',
    category: 'Logic & Problem Solving',
    name: 'Logic',
    realmTitle: 'Astrolabe Foundry',
    shortName: 'Logic',
    tagline: 'Crack codes, deduce rules & unlock paths',
    accent: '#15707E',
    lip: '#0D4E59',
    pastelBg: '#E9F6F8',
    darkBg: '#122733',
    glowHex: '#50CEDE',
    art: REALM_ART.logic,
  },
  {
    key: 'flexibility',
    category: 'Flexibility',
    name: 'Flexibility',
    realmTitle: 'Aurora Peaks',
    shortName: 'Flexibility',
    tagline: 'Pivot smoothly as colors & rules shift',
    accent: '#6D42CC',
    lip: '#4C299B',
    pastelBg: '#F2EEFE',
    darkBg: '#22183E',
    glowHex: '#B694FF',
    art: REALM_ART.flexibility,
  },
  {
    key: 'spatial',
    category: 'Spatial',
    name: 'Spatial',
    realmTitle: 'Escher Citadel',
    shortName: 'Spatial',
    tagline: 'Rotate shapes, fold geometry & chart grids',
    accent: '#4454C7',
    lip: '#2D3B96',
    pastelBg: '#EEF0FE',
    darkBg: '#191E45',
    glowHex: '#8C9BFF',
    art: REALM_ART.spatial,
  },
] as const;

export function getBrioWorldByCategory(category: string | undefined): BrioWorldMeta {
  return (
    BRIO_WORLDS.find((w) => w.category === category || w.key === category) ??
    BRIO_WORLDS[0]
  );
}

export function getBrioWorldByKey(key: DomainName): BrioWorldMeta {
  return BRIO_WORLDS.find((w) => w.key === key) ?? BRIO_WORLDS[0];
}

export interface BrioCollection {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly duration: string;
  readonly accent: string;
  readonly lip: string;
  readonly pastelBg: string;
  readonly darkBg: string;
  readonly art: ImageSourcePropType;
  readonly gameIds: readonly string[];
}

export const BRIO_COLLECTIONS: readonly BrioCollection[] = [
  {
    id: 'peak-agility',
    title: 'Peak Agility',
    subtitle: 'Rapid sorting, symbol sprints & flanker focus',
    duration: '4 min',
    accent: '#6D42CC',
    lip: '#4C299B',
    pastelBg: '#F2EEFE',
    darkBg: '#22183E',
    art: REALM_ART.flexibility,
    gameIds: ['flexibility-must-sort', 'speed-symbol-match', 'attention-flanker-arrows'],
  },
  {
    id: 'elevate-daily',
    title: 'Sharp & Practical',
    subtitle: 'Crisp prose, deal math & fourfold word links',
    duration: '5 min',
    accent: '#117A57',
    lip: '#0A573D',
    pastelBg: '#E9F8F2',
    darkBg: '#112B28',
    art: REALM_ART.language,
    gameIds: ['language-brevity-trim', 'math-deal-hunter', 'logic-word-connections'],
  },
  {
    id: 'citadel-echoes',
    title: 'Citadel Echoes',
    subtitle: 'N-back lantern pulse & mirror symmetry',
    duration: '4 min',
    accent: '#4454C7',
    lip: '#2D3B96',
    pastelBg: '#EEF0FE',
    darkBg: '#191E45',
    art: REALM_ART.spatial,
    gameIds: ['memory-nback-pulse', 'spatial-mirror-mosaic', 'memory-grid-recall'],
  },
  {
    id: 'morning-warmup',
    title: 'Sunrise Spark',
    subtitle: 'Quick reflexes & pattern snap',
    duration: '3 min',
    accent: '#B35714',
    lip: '#853D0B',
    pastelBg: '#FEF3E7',
    darkBg: '#2C1F1A',
    art: REALM_ART.speed,
    gameIds: ['speed-reaction-time', 'memory-grid-recall', 'math-fast-math'],
  },
  {
    id: 'deep-focus',
    title: 'Aurora Focus',
    subtitle: 'Rule shifts & sharp signal hunting',
    duration: '4 min',
    accent: '#0A7B8A',
    lip: '#065863',
    pastelBg: '#E6F9FB',
    darkBg: '#102936',
    art: REALM_ART.attention,
    gameIds: ['flexibility-color-stroop', 'attention-odd-one-out', 'attention-symbol-tracker'],
  },
  {
    id: 'analytical',
    title: 'Citadel Mind',
    subtitle: 'Code breaking & impossible geometry',
    duration: '5 min',
    accent: '#15707E',
    lip: '#0D4E59',
    pastelBg: '#E9F6F8',
    darkBg: '#122733',
    art: REALM_ART.logic,
    gameIds: ['logic-code-cracker', 'spatial-mental-rotation', 'logic-next-sequence'],
  },
] as const;

export interface BrioTrophyProgress {
  readonly totalSessions: number;
  readonly streak: number;
  readonly level: number;
  readonly domainsRated: number;
  readonly blitzBest: number;
}

export interface BrioTrophy {
  readonly id: string;
  readonly title: string;
  readonly criterion: string;
  readonly accent: string;
  readonly pastelBg: string;
  readonly art: ImageSourcePropType;
  readonly targetLabel: string;
  readonly check: (p: BrioTrophyProgress) => { unlocked: boolean; progress: number; status: string };
}

export const BRIO_TROPHIES: readonly BrioTrophy[] = [
  {
    id: 'first-session',
    title: 'First Spark',
    criterion: 'Complete your very first game stage',
    accent: '#3660D6',
    pastelBg: '#ECF2FE',
    art: REALM_ART.math,
    targetLabel: '1 game',
    check: (p) => ({
      unlocked: p.totalSessions >= 1,
      progress: Math.min(1, p.totalSessions / 1),
      status: `${Math.min(1, p.totalSessions)} / 1`,
    }),
  },
  {
    id: 'three-day-cadence',
    title: 'Lantern Keeper',
    criterion: 'Keep your flame lit 3 days in a row',
    accent: '#E07A2F',
    pastelBg: '#FEF3E7',
    art: REALM_ART.attention,
    targetLabel: '3-day streak',
    check: (p) => ({
      unlocked: p.streak >= 3,
      progress: Math.min(1, p.streak / 3),
      status: `${Math.min(3, p.streak)} / 3 days`,
    }),
  },
  {
    id: 'balanced-mind',
    title: 'Atlas Explorer',
    criterion: 'Chart 4 distinct cognitive realms',
    accent: '#1D966E',
    pastelBg: '#E9F8F2',
    art: REALM_ART.language,
    targetLabel: '4 realms',
    check: (p) => ({
      unlocked: p.domainsRated >= 4,
      progress: Math.min(1, p.domainsRated / 4),
      status: `${Math.min(4, p.domainsRated)} / 4 realms`,
    }),
  },
  {
    id: 'sprint-milestone',
    title: 'Blitz Ace',
    criterion: 'Score 1,000+ in a 60s Blitz run',
    accent: '#0F9EB0',
    pastelBg: '#E6F9FB',
    art: REALM_ART.speed,
    targetLabel: '1,000 pts',
    check: (p) => ({
      unlocked: p.blitzBest >= 1000,
      progress: Math.min(1, p.blitzBest / 1000),
      status: `${p.blitzBest} / 1,000`,
    }),
  },
  {
    id: 'steady-practice',
    title: 'Island Voyager',
    criterion: 'Finish 10 complete game sessions',
    accent: '#D94B6A',
    pastelBg: '#FDEFF2',
    art: REALM_ART.memory,
    targetLabel: '10 games',
    check: (p) => ({
      unlocked: p.totalSessions >= 10,
      progress: Math.min(1, p.totalSessions / 10),
      status: `${Math.min(10, p.totalSessions)} / 10`,
    }),
  },
  {
    id: 'level-five',
    title: 'Citadel Sage',
    criterion: 'Reach Explorer Level 5',
    accent: '#4E5ED1',
    pastelBg: '#EEF0FE',
    art: REALM_ART.spatial,
    targetLabel: 'Level 5',
    check: (p) => ({
      unlocked: p.level >= 5,
      progress: Math.min(1, p.level / 5),
      status: `Lv ${p.level} / 5`,
    }),
  },
] as const;

export function playerRankForLevel(level: number): string {
  if (level >= 25) return 'Grandmaster';
  if (level >= 15) return 'Luminary';
  if (level >= 10) return 'Navigator';
  if (level >= 6) return 'Pathfinder';
  if (level >= 3) return 'Wayfarer';
  return 'Stargazer';
}
