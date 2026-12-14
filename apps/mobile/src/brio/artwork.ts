/**
 * BRIO — Curated 3D Tactile Artwork, Worlds, Collections & Trophies.
 *
 * Every visual asset is a bespoke Nano Banana studio render tailored for
 * BRIO's 60% playful / 40% refined Daylight Studio & Midnight Arcade identity.
 */
import type { ImageSourcePropType } from 'react-native';

import type { DomainName } from '@/theme/tokens';

export const BRIO_ART = {
  pipHappy: require('../../assets/brio/mascot-pip-happy.jpg') as ImageSourcePropType,
  pipCelebrate: require('../../assets/brio/mascot-pip-celebrate.jpg') as ImageSourcePropType,
  pipFocus: require('../../assets/brio/mascot-pip-focus.jpg') as ImageSourcePropType,
  heroDailyQuest: require('../../assets/brio/hero-daily-quest.jpg') as ImageSourcePropType,
  heroBlitzArena: require('../../assets/brio/hero-blitz-arena.jpg') as ImageSourcePropType,
  heroVictoryChest: require('../../assets/brio/hero-victory-chest.jpg') as ImageSourcePropType,
  appIcon: require('../../assets/brio/app-icon-brio.jpg') as ImageSourcePropType,
  trophySpark: require('../../assets/brio/trophy-spark.jpg') as ImageSourcePropType,
  trophyStreak: require('../../assets/brio/trophy-streak.jpg') as ImageSourcePropType,
  trophyMaster: require('../../assets/brio/trophy-master.jpg') as ImageSourcePropType,
  trophyLegend: require('../../assets/brio/trophy-legend.jpg') as ImageSourcePropType,
  worlds: {
    memory: require('../../assets/brio/world-memory.jpg') as ImageSourcePropType,
    attention: require('../../assets/brio/world-attention.jpg') as ImageSourcePropType,
    speed: require('../../assets/brio/world-speed.jpg') as ImageSourcePropType,
    math: require('../../assets/brio/world-math.jpg') as ImageSourcePropType,
    language: require('../../assets/brio/world-language.jpg') as ImageSourcePropType,
    logic: require('../../assets/brio/world-logic.jpg') as ImageSourcePropType,
    flexibility: require('../../assets/brio/world-flexibility.jpg') as ImageSourcePropType,
    spatial: require('../../assets/brio/world-spatial.jpg') as ImageSourcePropType,
  },
} as const;

export interface BrioWorldMeta {
  readonly key: DomainName;
  readonly category: string;
  readonly name: string;
  readonly shortName: string;
  readonly tagline: string;
  readonly accent: string;
  readonly lip: string;
  readonly pastelBg: string;
  readonly darkBg: string;
  readonly art: ImageSourcePropType;
}

export const BRIO_WORLDS: readonly BrioWorldMeta[] = [
  {
    key: 'memory',
    category: 'Memory',
    name: 'Memory',
    shortName: 'Memory',
    tagline: 'Hold patterns, recall fast',
    accent: '#FF4D6D',
    lip: '#D42A4C',
    pastelBg: '#FFF0F3',
    darkBg: '#2B1726',
    art: BRIO_ART.worlds.memory,
  },
  {
    key: 'attention',
    category: 'Attention',
    name: 'Attention',
    shortName: 'Focus',
    tagline: 'Spot signals in the noise',
    accent: '#FF8A00',
    lip: '#D16C00',
    pastelBg: '#FFF4E5',
    darkBg: '#2C2014',
    art: BRIO_ART.worlds.attention,
  },
  {
    key: 'speed',
    category: 'Speed',
    name: 'Speed',
    shortName: 'Speed',
    tagline: 'React on a hairpin',
    accent: '#EAB308',
    lip: '#B88600',
    pastelBg: '#FEFCE8',
    darkBg: '#292514',
    art: BRIO_ART.worlds.speed,
  },
  {
    key: 'math',
    category: 'Math',
    name: 'Math',
    shortName: 'Math',
    tagline: 'Mental arithmetic agility',
    accent: '#3B82F6',
    lip: '#1D5ED4',
    pastelBg: '#EFF6FF',
    darkBg: '#14223B',
    art: BRIO_ART.worlds.math,
  },
  {
    key: 'language',
    category: 'Language',
    name: 'Language',
    shortName: 'Words',
    tagline: 'Sharp phrasing & recall',
    accent: '#10B981',
    lip: '#058C60',
    pastelBg: '#ECFDF5',
    darkBg: '#122926',
    art: BRIO_ART.worlds.language,
  },
  {
    key: 'logic',
    category: 'Logic & Problem Solving',
    name: 'Logic',
    shortName: 'Logic',
    tagline: 'Crack codes & sequences',
    accent: '#06B6D4',
    lip: '#0288A1',
    pastelBg: '#ECFEFF',
    darkBg: '#112733',
    art: BRIO_ART.worlds.logic,
  },
  {
    key: 'flexibility',
    category: 'Flexibility',
    name: 'Flexibility',
    shortName: 'Switch',
    tagline: 'Pivot rules without blinking',
    accent: '#8B5CF6',
    lip: '#6836D6',
    pastelBg: '#F5F3FF',
    darkBg: '#221A3B',
    art: BRIO_ART.worlds.flexibility,
  },
  {
    key: 'spatial',
    category: 'Spatial',
    name: 'Spatial',
    shortName: 'Spatial',
    tagline: 'Rotate, map & navigate',
    accent: '#6366F1',
    lip: '#4345C9',
    pastelBg: '#EEF2FF',
    darkBg: '#1A1F3E',
    art: BRIO_ART.worlds.spatial,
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
    id: 'morning-spark',
    title: 'Morning Warm-Up',
    duration: '3 min',
    accent: '#FF8A00',
    lip: '#D16C00',
    pastelBg: '#FFF4E5',
    darkBg: '#2C2014',
    art: BRIO_ART.worlds.speed,
    gameIds: ['speed-reaction-time', 'memory-grid-recall', 'math-fast-math'],
  },
  {
    id: 'laser-focus',
    title: 'Laser Focus',
    duration: '4 min',
    accent: '#8B5CF6',
    lip: '#6836D6',
    pastelBg: '#F5F3FF',
    darkBg: '#221A3B',
    art: BRIO_ART.worlds.attention,
    gameIds: ['flexibility-color-stroop', 'attention-odd-one-out', 'attention-symbol-tracker'],
  },
  {
    id: 'puzzle-craft',
    title: 'Puzzle Craft',
    duration: '5 min',
    accent: '#06B6D4',
    lip: '#0288A1',
    pastelBg: '#ECFEFF',
    darkBg: '#112733',
    art: BRIO_ART.worlds.logic,
    gameIds: ['logic-code-cracker', 'spatial-mental-rotation', 'logic-next-sequence'],
  },
  {
    id: 'word-flow',
    title: 'Word Play',
    duration: '4 min',
    accent: '#10B981',
    lip: '#058C60',
    pastelBg: '#ECFDF5',
    darkBg: '#122926',
    art: BRIO_ART.worlds.language,
    gameIds: ['language-word-scramble', 'language-context-fit', 'language-word-chain'],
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
    id: 'first-spark',
    title: 'First Spark',
    criterion: 'Complete your first training session',
    accent: '#4F46E5',
    pastelBg: '#EEF2FF',
    art: BRIO_ART.trophySpark,
    targetLabel: '1 session',
    check: (p) => ({
      unlocked: p.totalSessions >= 1,
      progress: Math.min(1, p.totalSessions / 1),
      status: `${Math.min(1, p.totalSessions)} / 1`,
    }),
  },
  {
    id: 'streak-ignite',
    title: 'Hot Streak',
    criterion: 'Train 3 days in a row',
    accent: '#FF8A00',
    pastelBg: '#FFF4E5',
    art: BRIO_ART.trophyStreak,
    targetLabel: '3-day streak',
    check: (p) => ({
      unlocked: p.streak >= 3,
      progress: Math.min(1, p.streak / 3),
      status: `${Math.min(3, p.streak)} / 3 days`,
    }),
  },
  {
    id: 'world-explorer',
    title: 'All-Rounder',
    criterion: 'Play games across 4 different worlds',
    accent: '#10B981',
    pastelBg: '#ECFDF5',
    art: BRIO_ART.trophyMaster,
    targetLabel: '4 worlds',
    check: (p) => ({
      unlocked: p.domainsRated >= 4,
      progress: Math.min(1, p.domainsRated / 4),
      status: `${Math.min(4, p.domainsRated)} / 4 worlds`,
    }),
  },
  {
    id: 'blitz-ace',
    title: 'Blitz Ace',
    criterion: 'Score 1,000+ in Brio Blitz',
    accent: '#EAB308',
    pastelBg: '#FEFCE8',
    art: BRIO_ART.worlds.speed,
    targetLabel: '1,000 pts',
    check: (p) => ({
      unlocked: p.blitzBest >= 1000,
      progress: Math.min(1, p.blitzBest / 1000),
      status: `${p.blitzBest} / 1,000`,
    }),
  },
  {
    id: 'ten-club',
    title: 'Momentum Builder',
    criterion: 'Complete 10 total sessions',
    accent: '#FF4D6D',
    pastelBg: '#FFF0F3',
    art: BRIO_ART.worlds.memory,
    targetLabel: '10 sessions',
    check: (p) => ({
      unlocked: p.totalSessions >= 10,
      progress: Math.min(1, p.totalSessions / 10),
      status: `${Math.min(10, p.totalSessions)} / 10`,
    }),
  },
  {
    id: 'grandmaster',
    title: 'Brio Crown',
    criterion: 'Reach Level 5 across your training',
    accent: '#8B5CF6',
    pastelBg: '#F5F3FF',
    art: BRIO_ART.trophyLegend,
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
  if (level >= 15) return 'Virtuoso';
  if (level >= 10) return 'Tactician';
  if (level >= 6) return 'Pathfinder';
  if (level >= 3) return 'Sharp Mind';
  return 'Quick Spark';
}
