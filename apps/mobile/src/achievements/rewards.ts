import type { AppDatabase, AchievementDefinition as DbAchievementDefinition } from '@/db';
import type { AchievementDef } from './types';

export type AchievementClaimResult =
  | { status: 'claimed' }
  | { status: 'already-claimed' }
  | { status: 'not-unlocked' };

export function toDbAchievementDefinition(
  definition: AchievementDef,
): DbAchievementDefinition {
  return {
    id: definition.id,
    title: definition.title,
    description: definition.description,
    criteria: definition.criteria,
    rewardXp: definition.rewardXp,
    rewardCurrency: definition.rewardCurrency,
    version: definition.version,
  };
}

export async function claimAchievementReward(
  db: AppDatabase,
  definition: AchievementDef,
  now: Date = new Date(),
): Promise<AchievementClaimResult> {
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError('claimAchievementReward: now must be a valid safe-integer Date');
  }
  return db.transaction(async (txn) => {
    const unlock = await db.achievements.getUnlock(definition.id, txn);
    if (!unlock) {
      return { status: 'not-unlocked' };
    }
    if (unlock.unlockedAt > nowMs) {
      return { status: 'not-unlocked' };
    }
    if (unlock.claimedAt !== null) {
      return { status: 'already-claimed' };
    }
    const claimed = await db.achievements.claim(definition.id, txn);
    if (!claimed) {
      return { status: 'already-claimed' };
    }
    await db.xpAwards.award(definition.rewardXp, 'achievement', `achievement:${definition.id}`, txn);
    await db.ledger.append(
      {
        amount: definition.rewardCurrency,
        reason: 'achievement',
        operationId: `achievement:${definition.id}`,
      },
      txn,
    );
    return { status: 'claimed' };
  });
}
