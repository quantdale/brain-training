import type { AppDatabase } from '@/db';
import { isReentrantTransactionError } from '@/db/transaction-scope';
import { invalidateProgressionFocusSync } from '@/progression/focus-sync';
import {
  ACHIEVEMENT_DEFINITIONS_V1,
  claimAchievementReward,
} from '@/achievements';
import {
  applyQuestReward,
  QuestNotCompleteError,
  QUEST_DEFINITIONS_V1,
} from '@/quests';
import {
  claimStreakMilestoneReward,
  readClaimedMilestones,
  reconstructStreak,
  readCoveredDates,
  STREAK_MILESTONES,
} from '@/streaks';
import { localDateString } from '@/workout/today';

export interface RewardInboxItem {
  key: string;
  kind: 'achievement' | 'quest' | 'milestone';
  id: string;
  periodKey?: string;
  title: string;
  description: string;
  rewardXp: number;
  rewardCurrency: number;
}

export type ClaimOutcome =
  | { status: 'claimed'; xp: number; coins: number }
  | { status: 'already-claimed' }
  | { status: 'unavailable' };

export interface ClaimAllResult {
  attempted: number;
  claimedCount: number;
  totalXp: number;
  totalCoins: number;
}

async function currentBestStreak(db: AppDatabase, now: Date): Promise<number> {
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError('currentBestStreak: now must be a valid safe-integer Date');
  }
  const [activityDates, profile] = await Promise.all([
    db.sessions.getDistinctActivityDates(nowMs),
    db.profile.get(),
  ]);
  const settings = profile?.settings ?? {};
  return reconstructStreak(
    activityDates,
    localDateString(now),
    readCoveredDates(settings),
  ).longest;
}

export async function collectClaimableRewards(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<RewardInboxItem[]> {
  const [unlockRows, profile] = await Promise.all([
    db.achievements.listUnlocks(),
    db.profile.get(),
  ]);
  const settings = profile?.settings ?? {};
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError('collectClaimableRewards: now must be a valid safe-integer Date');
  }

  const items: RewardInboxItem[] = [];

  const unclaimedUnlockIds = new Set(
    unlockRows
      .filter((row) => row.claimedAt === null && row.unlockedAt <= nowMs)
      .map((row) => row.achievementId),
  );
  for (const def of ACHIEVEMENT_DEFINITIONS_V1) {
    if (unclaimedUnlockIds.has(def.id)) {
      items.push({
        key: `achievement:${def.id}`,
        kind: 'achievement',
        id: def.id,
        title: def.title,
        description: def.description,
        rewardXp: def.rewardXp,
        rewardCurrency: def.rewardCurrency,
      });
    }
  }

  for (const def of QUEST_DEFINITIONS_V1) {
    const rows = await db.quests.listProgressForQuest(def.id);
    for (const row of rows) {
      if (
        row.completedAt !== null &&
        row.completedAt <= nowMs &&
        row.claimedAt === null &&
        row.progress >= def.criteria.goal
      ) {
        items.push({
          key: `quest:${def.id}:${row.period}`,
          kind: 'quest',
          id: def.id,
          periodKey: row.period,
          title: def.title,
          description: def.description,
          rewardXp: def.reward.xp,
          rewardCurrency: def.reward.coins,
        });
      }
    }
  }

  const bestStreak = await currentBestStreak(db, now);
  const claimedMilestones = new Set(readClaimedMilestones(settings));
  for (const milestone of STREAK_MILESTONES) {
    if (
      bestStreak >= milestone.days &&
      !claimedMilestones.has(milestone.id) &&
      (milestone.rewardXp != null || milestone.rewardCurrency != null)
    ) {
      items.push({
        key: `milestone:${milestone.id}`,
        kind: 'milestone',
        id: milestone.id,
        title: milestone.label,
        description: milestone.description,
        rewardXp: milestone.rewardXp ?? 0,
        rewardCurrency: milestone.rewardCurrency ?? 0,
      });
    }
  }

  return items;
}

export async function claimReward(
  db: AppDatabase,
  item: RewardInboxItem,
  now: Date = new Date(),
): Promise<ClaimOutcome> {
  const outcome = await claimInboxItem(db, item, now);
  if (outcome.status === 'claimed' && outcome.xp > 0) invalidateProgressionFocusSync();
  return outcome;
}

async function claimInboxItem(db: AppDatabase, item: RewardInboxItem, now: Date): Promise<ClaimOutcome> {
  switch (item.kind) {
    case 'achievement': {
      const def = ACHIEVEMENT_DEFINITIONS_V1.find((d) => d.id === item.id);
      if (!def) {
        return { status: 'unavailable' };
      }
      const result = await claimAchievementReward(db, def, now);
      if (result.status === 'claimed') {
        return { status: 'claimed', xp: def.rewardXp, coins: def.rewardCurrency };
      }
      return result.status === 'already-claimed'
        ? { status: 'already-claimed' }
        : { status: 'unavailable' };
    }
    case 'quest': {
      const def = QUEST_DEFINITIONS_V1.find((d) => d.id === item.id);
      if (!def || !item.periodKey) {
        return { status: 'unavailable' };
      }
      try {
        const result = await applyQuestReward(db, def, item.periodKey, now);
        if (result.status === 'claimed') {
          return {
            status: 'claimed',
            xp: result.xpAward.amount,
            coins: result.ledgerEntry.amount,
          };
        }
        return { status: 'already-claimed' };
      } catch (error) {
        if (error instanceof QuestNotCompleteError) {
          return { status: 'unavailable' };
        }
        throw error;
      }
    }
    case 'milestone': {
      const milestone = STREAK_MILESTONES.find((m) => m.id === item.id);
      if (!milestone) {
        return { status: 'unavailable' };
      }
      const bestStreak = await currentBestStreak(db, now);
      const result = await claimStreakMilestoneReward(db, milestone, bestStreak, now);
      if (result === 'claimed') {
        return {
          status: 'claimed',
          xp: milestone.rewardXp ?? 0,
          coins: milestone.rewardCurrency ?? 0,
        };
      }
      return result === 'already-claimed'
        ? { status: 'already-claimed' }
        : { status: 'unavailable' };
    }
  }
}

export async function claimAllRewards(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<ClaimAllResult> {
  const items = await collectClaimableRewards(db, now);
  let claimedCount = 0;
  let totalXp = 0;
  let totalCoins = 0;
  for (const item of items) {
    try {
      const outcome = await claimReward(db, item, now);
      if (outcome.status === 'claimed') {
        claimedCount += 1;
        totalXp += outcome.xp;
        totalCoins += outcome.coins;
      }
    } catch (error) {
      if (!isReentrantTransactionError(error)) {
        throw error;
      }
    }
  }
  return { attempted: items.length, claimedCount, totalXp, totalCoins };
}
