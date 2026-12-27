import type { AppDatabase } from '@/db';
import type { StreakItemKind, StreakState } from './types';
import { logicalDateKey, reconstructStreak } from './reconstruct';
import {
  applyFreezeToSettings,
  applyRecoveryToSettings,
  applyShieldToSettings,
  canApplyFreeze,
  canApplyRecovery,
  canApplyShield,
} from './rules';
import { isStreakItemKind, readInventory, readCoveredDates } from './inventory';
import {
  markMilestoneClaimed,
  readClaimedMilestones,
  type StreakMilestone,
} from './milestones';

export type StreakApplyResult = 'applied' | 'not-allowed' | 'no-item';

export async function applyOwnedStreakItem(
  db: AppDatabase,
  kind: StreakItemKind,
  _state: StreakState,
  now: Date,
): Promise<StreakApplyResult> {
  if (!isStreakItemKind(kind)) {
    return 'not-allowed';
  }
  return db.transaction(async (txn) => {
    const settings0 = (await db.profile.get(txn))?.settings ?? {};
    const inventory = readInventory(settings0);
    const nowMs = now.getTime();
    if (!Number.isSafeInteger(nowMs)) {
      throw new RangeError('applyOwnedStreakItem: now must be a valid safe-integer Date');
    }
    const activityDates = await db.sessions.getDistinctActivityDates(nowMs, txn);
    const state = reconstructStreak(
      activityDates,
      logicalDateKey(now),
      readCoveredDates(settings0),
    );

    const allowed =
      kind === 'freeze'
        ? canApplyFreeze(state, settings0, now)
        : kind === 'recovery'
          ? canApplyRecovery(state, settings0, now)
          : canApplyShield(state, settings0, now);
    if (!allowed) {
      const hasItem = inventory[kind] >= 1;
      return hasItem ? 'not-allowed' : 'no-item';
    }

    const nextSettings =
      kind === 'freeze'
        ? applyFreezeToSettings(settings0, now)
        : kind === 'recovery'
          ? applyRecoveryToSettings(settings0, state, now)
          : applyShieldToSettings(settings0, state, now);

    const coveredBefore = new Set(readCoveredDates(settings0));
    const addsCoverage = readCoveredDates(nextSettings).some(
      (date) => !coveredBefore.has(date),
    );
    if (!addsCoverage) {
      return 'not-allowed' as const;
    }

    await db.profile.update({ settings: nextSettings }, txn);
    return 'applied' as const;
  });
}

export type MilestoneClaimStatus = 'claimed' | 'already-claimed' | 'not-reached' | 'no-reward';

export async function claimStreakMilestoneReward(
  db: AppDatabase,
  milestone: StreakMilestone,
  bestStreak: number,
  now: Date,
): Promise<MilestoneClaimStatus> {
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError('claimStreakMilestoneReward: now must be a valid safe-integer Date');
  }
  if (!Number.isSafeInteger(bestStreak) || bestStreak < 0) {
    throw new RangeError('claimStreakMilestoneReward: bestStreak must be a non-negative safe integer');
  }
  if (milestone.rewardXp == null && milestone.rewardCurrency == null) {
    return 'no-reward';
  }
  const operationId = `milestone:${milestone.id}`;
  return db.transaction(async (txn) => {
    const settings = (await db.profile.get(txn))?.settings ?? {};
    if (readClaimedMilestones(settings).includes(milestone.id)) {
      return 'already-claimed' as const;
    }
    const activityDates = await db.sessions.getDistinctActivityDates(nowMs, txn);
    const verifiedBestStreak = reconstructStreak(
      activityDates,
      logicalDateKey(now),
      readCoveredDates(settings),
    ).longest;
    if (verifiedBestStreak < milestone.days) {
      return 'not-reached' as const;
    }
    await db.profile.update({ settings: markMilestoneClaimed(settings, milestone.id) }, txn);
    if (milestone.rewardXp != null) {
      await db.xpAwards.award(milestone.rewardXp, 'streak-milestone', operationId, txn);
    }
    if (milestone.rewardCurrency != null) {
      await db.ledger.append(
        { amount: milestone.rewardCurrency, reason: 'streak-milestone', operationId },
        txn,
      );
    }
    return 'claimed' as const;
  });
}
