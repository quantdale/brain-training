import type { AppDatabase, LedgerEntry, QuestDefinition as DbQuestDefinition, XpAward } from '@/db';
import type { QuestDefinition } from './types';

export class QuestNotCompleteError extends Error {
  constructor(
    readonly questId: string,
    readonly periodKey: string,
  ) {
    super(`quest "${questId}" is not complete for period "${periodKey}" — refusing to reward`);
    this.name = 'QuestNotCompleteError';
  }
}

export type QuestRewardResult =
  | { status: 'claimed'; progress: number; xpAward: XpAward; ledgerEntry: LedgerEntry }
  | { status: 'already-claimed'; progress: number };

export async function applyQuestReward(
  db: AppDatabase,
  definition: QuestDefinition,
  periodKey: string,
  now: Date = new Date(),
): Promise<QuestRewardResult> {
  const nowMs = now.getTime();
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError('applyQuestReward: now must be a valid safe-integer Date');
  }
  return db.transaction(async (txn) => {
    const rows = await db.quests.listProgressForPeriod(periodKey, txn);
    const row = rows.find((r) => r.questId === definition.id);
    if (
      !row ||
      row.completedAt === null ||
      row.completedAt > nowMs ||
      row.progress < definition.criteria.goal
    ) {
      throw new QuestNotCompleteError(definition.id, periodKey);
    }
    if (row.claimedAt !== null) {
      return { status: 'already-claimed', progress: row.progress };
    }

    const claimed = await db.quests.claim(definition.id, periodKey, txn);
    if (!claimed) {
      return { status: 'already-claimed', progress: row.progress };
    }

    const xpAward = await db.xpAwards.award(
      definition.reward.xp,
      'quest',
      `quest:${definition.id}:${periodKey}`,
      txn,
    );
    const ledgerEntry = await db.ledger.append(
      {
        amount: definition.reward.coins,
        reason: 'quest',
        operationId: `quest:${definition.id}:${periodKey}`,
      },
      txn,
    );
    return { status: 'claimed', progress: row.progress, xpAward, ledgerEntry };
  });
}

export function toDbQuestDefinition(definition: QuestDefinition): DbQuestDefinition {
  return {
    id: definition.id,
    kind: definition.kind,
    title: definition.title,
    description: definition.description,
    criteria: definition.criteria,
    rewardXp: definition.reward.xp,
    rewardCurrency: definition.reward.coins,
    version: definition.version,
  };
}
