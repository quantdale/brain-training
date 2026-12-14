/**
 * BRIO — Curated Editorial Artwork, Cognitive Domains, Collections & Milestones.
 *
 * Calm, museum-grade ceramic & architectural stone artwork aligned with Elevate,
 * NYT Games, and Apple Editorial restraint.
 */
import type { ImageSourcePropType } from 'react-native';

import type { DomainName } from '@/theme/tokens';

const MILESTONE_ART = require('../../assets/brio/hero-victory-chest.jpg') as ImageSourcePropType;
const DAILY_HERO_ART = require('../../assets/brio/hero-daily-quest.jpg') as ImageSourcePropType;
const SPRINT_HERO_ART = require('../../assets/brio/hero-blitz-arena.jpg') as ImageSourcePropType;
const APP_ICON_ART = require('../../assets/brio/app-icon-brio.jpg') as ImageSourcePropType;

const WORLD_ART = {
  memory: require('../../assets/brio/world-memory.jpg') as ImageSourcePropType,
  attention: require('../../assets/brio/world-attention.jpg') as ImageSourcePropType,
  speed: require('../../assets/brio/world-speed.jpg') as ImageSourcePropType,
  math: require('../../assets/brio/world-math.jpg') as ImageSourcePropType,
  language: require('../../assets/brio/world-language.jpg') as ImageSourcePropType,
  logic: require('../../assets/brio/world-logic.jpg') as ImageSourcePropType,
  flexibility: require('../../assets/brio/world-flexibility.jpg') as ImageSourcePropType,
  spatial: require('../../assets/brio/world-spatial.jpg') as ImageSourcePropType,
} as const;

export const BRIO_ART = {
  // Calm editorial aliases (replacing cartoon mascot / loud chest references seamlessly)
  pipHappy: MILESTONE_ART,
  pipCelebrate: MILESTONE_ART,
  pipFocus: WORLD_ART.logic,
  heroDailyQuest: DAILY_HERO_ART,
  heroBlitzArena: SPRINT_HERO_ART,
  heroVictoryChest: MILESTONE_ART,
  appIcon: APP_ICON_ART,
  trophySpark: WORLD_ART.math,
  trophyStreak: WORLD_ART.attention,
  trophyMaster: MILESTONE_ART,
  trophyLegend: WORLD_ART.spatial,
  worlds: WORLD_ART,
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
    tagline: 'Hold patterns, recall accurately',
    accent: '#B85A68',
    lip: '#9A4754',
    pastelBg: '#F9F1F2',
    darkBg: '#241B1E',
    art: WORLD_ART.memory,
  },
  {
    key: 'attention',
    category: 'Attention',
    name: 'Attention',
    shortName: 'Attention',
    tagline: 'Filter distractions, lock onto signals',
    accent: '#B57435',
    lip: '#945D27',
    pastelBg: '#FAF4EC',
    darkBg: '#241F19',
    art: WORLD_ART.attention,
  },
  {
    key: 'speed',
    category: 'Speed',
    name: 'Speed',
    shortName: 'Speed',
    tagline: 'Process and respond cleanly',
    accent: '#9A8032',
    lip: '#7D6725',
    pastelBg: '#F9F6EC',
    darkBg: '#232018',
    art: WORLD_ART.speed,
  },
  {
    key: 'math',
    category: 'Math',
    name: 'Math',
    shortName: 'Math',
    tagline: 'Mental arithmetic & estimation',
    accent: '#3562AD',
    lip: '#274C8C',
    pastelBg: '#EFF3FA',
    darkBg: '#19212E',
    art: WORLD_ART.math,
  },
  {
    key: 'language',
    category: 'Language',
    name: 'Language',
    shortName: 'Language',
    tagline: 'Vocabulary, precision & phrasing',
    accent: '#2E7D63',
    lip: '#22634D',
    pastelBg: '#EEF6F3',
    darkBg: '#172420',
    art: WORLD_ART.language,
  },
  {
    key: 'logic',
    category: 'Logic & Problem Solving',
    name: 'Logic',
    shortName: 'Logic',
    tagline: 'Deduction, rules & sequences',
    accent: '#2A7585',
    lip: '#1F5C69',
    pastelBg: '#EEF5F7',
    darkBg: '#172226',
    art: WORLD_ART.logic,
  },
  {
    key: 'flexibility',
    category: 'Flexibility',
    name: 'Flexibility',
    shortName: 'Flexibility',
    tagline: 'Adapt smoothly as rules change',
    accent: '#6A5A9E',
    lip: '#534580',
    pastelBg: '#F4F2F9',
    darkBg: '#1F1C2A',
    art: WORLD_ART.flexibility,
  },
  {
    key: 'spatial',
    category: 'Spatial',
    name: 'Spatial',
    shortName: 'Spatial',
    tagline: 'Mental rotation & orientation',
    accent: '#4B5C9E',
    lip: '#3A4880',
    pastelBg: '#F0F2F9',
    darkBg: '#1B1E2C',
    art: WORLD_ART.spatial,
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
    id: 'morning-warmup',
    title: 'Morning Warm-Up',
    duration: '3 min',
    accent: '#B57435',
    lip: '#945D27',
    pastelBg: '#FAF4EC',
    darkBg: '#241F19',
    art: WORLD_ART.speed,
    gameIds: ['speed-reaction-time', 'memory-grid-recall', 'math-fast-math'],
  },
  {
    id: 'deep-focus',
    title: 'Deep Focus',
    duration: '4 min',
    accent: '#6A5A9E',
    lip: '#534580',
    pastelBg: '#F4F2F9',
    darkBg: '#1F1C2A',
    art: WORLD_ART.attention,
    gameIds: ['flexibility-color-stroop', 'attention-odd-one-out', 'attention-symbol-tracker'],
  },
  {
    id: 'analytical',
    title: 'Analytical Thinking',
    duration: '5 min',
    accent: '#2A7585',
    lip: '#1F5C69',
    pastelBg: '#EEF5F7',
    darkBg: '#172226',
    art: WORLD_ART.logic,
    gameIds: ['logic-code-cracker', 'spatial-mental-rotation', 'logic-next-sequence'],
  },
  {
    id: 'verbal-clarity',
    title: 'Verbal Clarity',
    duration: '4 min',
    accent: '#2E7D63',
    lip: '#22634D',
    pastelBg: '#EEF6F3',
    darkBg: '#172420',
    art: WORLD_ART.language,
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
    id: 'first-session',
    title: 'First Session',
    criterion: 'Complete your first training exercise',
    accent: '#3562AD',
    pastelBg: '#EFF3FA',
    art: WORLD_ART.math,
    targetLabel: '1 session',
    check: (p) => ({
      unlocked: p.totalSessions >= 1,
      progress: Math.min(1, p.totalSessions / 1),
      status: `${Math.min(1, p.totalSessions)} / 1`,
    }),
  },
  {
    id: 'three-day-cadence',
    title: '3-Day Cadence',
    criterion: 'Train three consecutive days',
    accent: '#B57435',
    pastelBg: '#FAF4EC',
    art: WORLD_ART.attention,
    targetLabel: '3-day streak',
    check: (p) => ({
      unlocked: p.streak >= 3,
      progress: Math.min(1, p.streak / 3),
      status: `${Math.min(3, p.streak)} / 3 days`,
    }),
  },
  {
    id: 'balanced-mind',
    title: 'Balanced Mind',
    criterion: 'Train across 4 different cognitive domains',
    accent: '#2E7D63',
    pastelBg: '#EEF6F3',
    art: WORLD_ART.language,
    targetLabel: '4 domains',
    check: (p) => ({
      unlocked: p.domainsRated >= 4,
      progress: Math.min(1, p.domainsRated / 4),
      status: `${Math.min(4, p.domainsRated)} / 4 domains`,
    }),
  },
  {
    id: 'sprint-milestone',
    title: 'Sprint Pacer',
    criterion: 'Score 1,000+ in a Timed Sprint run',
    accent: '#9A8032',
    pastelBg: '#F9F6EC',
    art: WORLD_ART.speed,
    targetLabel: '1,000 pts',
    check: (p) => ({
      unlocked: p.blitzBest >= 1000,
      progress: Math.min(1, p.blitzBest / 1000),
      status: `${p.blitzBest} / 1,000`,
    }),
  },
  {
    id: 'steady-practice',
    title: 'Steady Practice',
    criterion: 'Log 10 completed sessions',
    accent: '#B85A68',
    pastelBg: '#F9F1F2',
    art: WORLD_ART.memory,
    targetLabel: '10 sessions',
    check: (p) => ({
      unlocked: p.totalSessions >= 10,
      progress: Math.min(1, p.totalSessions / 10),
      status: `${Math.min(10, p.totalSessions)} / 10`,
    }),
  },
  {
    id: 'level-five',
    title: 'Senior Practitioner',
    criterion: 'Reach Level 5 across all training',
    accent: '#4B5C9E',
    pastelBg: '#F0F2F9',
    art: WORLD_ART.spatial,
    targetLabel: 'Level 5',
    check: (p) => ({
      unlocked: p.level >= 5,
      progress: Math.min(1, p.level / 5),
      status: `Lv ${p.level} / 5`,
    }),
  },
] as const;

export function playerRankForLevel(level: number): string {
  if (level >= 25) return 'Master';
  if (level >= 15) return 'Expert';
  if (level >= 10) return 'Advanced';
  if (level >= 6) return 'Proficient';
  if (level >= 3) return 'Focused';
  return 'Starter';
}
