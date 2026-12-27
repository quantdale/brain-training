import type { StreakState } from './types';

export interface StreakMilestone {
  id: string;
  days: number;
  label: string;
  description: string;
  rewardXp?: number;
  rewardCurrency?: number;
  cosmeticId?: string;
}

export const STREAK_MILESTONES: readonly StreakMilestone[] = [
  Object.freeze({
    id: 'mil-3',
    days: 3,
    label: 'Getting Started',
    description: 'Reach a 3-day streak.',
    rewardXp: 30,
    rewardCurrency: 15,
    cosmeticId: 'cos-accent-amber',
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-7',
    days: 7,
    label: 'One Week',
    description: 'Reach a 7-day streak.',
    rewardXp: 80,
    rewardCurrency: 40,
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-14',
    days: 14,
    label: 'Two Weeks Strong',
    description: 'Reach a 14-day streak.',
    rewardXp: 150,
    rewardCurrency: 75,
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-30',
    days: 30,
    label: 'Monthly Devotion',
    description: 'Reach a 30-day streak.',
    rewardXp: 300,
    rewardCurrency: 150,
    cosmeticId: 'cos-frame-silver',
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-50',
    days: 50,
    label: 'Half Century',
    description: 'Reach a 50-day streak.',
    rewardXp: 500,
    rewardCurrency: 250,
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-100',
    days: 100,
    label: 'Centurion',
    description: 'Reach a 100-day streak.',
    rewardXp: 1000,
    rewardCurrency: 500,
    cosmeticId: 'cos-accent-rose',
  } satisfies StreakMilestone),
  Object.freeze({
    id: 'mil-365',
    days: 365,
    label: 'Year Strong',
    description: 'Reach a 365-day streak.',
    rewardXp: 5000,
    rewardCurrency: 2000,
  } satisfies StreakMilestone),
];

export function reachedMilestones(bestStreak: number): string[] {
  return STREAK_MILESTONES.filter((m) => bestStreak >= m.days).map((m) => m.id);
}

export interface MilestoneProgress {
  milestone: StreakMilestone;
  reached: boolean;
  remaining: number;
}

export function milestoneProgress(state: StreakState, useCurrent = false): MilestoneProgress[] {
  const best = useCurrent ? state.current : state.longest;
  return STREAK_MILESTONES.map((milestone) => ({
    milestone,
    reached: best >= milestone.days,
    remaining: best >= milestone.days ? 0 : milestone.days - best,
  }));
}

export function readClaimedMilestones(settings: Record<string, unknown>): string[] {
  const block = settings.streaks;
  if (!block || typeof block !== 'object') {
    return [];
  }
  const raw = (block as Record<string, unknown>).claimedMilestones;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((value): value is string => typeof value === 'string');
}

export function markMilestoneClaimed(
  settings: Record<string, unknown>,
  milestoneId: string,
): Record<string, unknown> {
  const block = settings.streaks;
  const streaks =
    block && typeof block === 'object' ? { ...(block as Record<string, unknown>) } : {};
  const claimed = new Set(readClaimedMilestones(settings));
  claimed.add(milestoneId);
  return {
    ...settings,
    streaks: { ...streaks, claimedMilestones: [...claimed] },
  };
}
