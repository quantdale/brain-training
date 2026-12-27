import type { AppDatabase, LedgerEntry, XpAward } from '@/db';

export interface RewardHistoryEntry {
  id: string;
  at: number;
  xp?: number;
  coins?: number;
  label: string;
  detail?: string;
}

export function describeXpSource(source: string): { label: string; detail?: string } {
  const [kind, ...rest] = source.split(':');
  const id = rest.join(':');
  switch (kind) {
    case 'quest':
      return { label: 'Quest reward', detail: id || undefined };
    case 'achievement':
      return { label: 'Achievement reward', detail: id || undefined };
    case 'streak-milestone':
    case 'milestone':
      return { label: 'Streak milestone', detail: id || undefined };
    case 'brio-blitz':
    case 'brio_blitz_run':
    case 'prism-flow':
    case 'prism_flow_run': {
      const mode = rest[0];
      if (mode === 'sprint') return { label: 'Timed Sprint', detail: '60s Sprint' };
      if (mode === 'endless') return { label: 'Timed Sprint', detail: 'Endless' };
      if (mode === 'zen') return { label: 'Timed Sprint', detail: 'Untimed' };
      return { label: 'Timed Sprint' };
    }
    default:
      return { label: 'XP award', detail: source || undefined };
  }
}

export function describeLedgerReason(reason: string): { label: string; detail?: string } {
  if (reason.startsWith('streak-item')) {
    return { label: 'Streak item', detail: reason.slice('streak-item-'.length) || undefined };
  }
  switch (reason) {
    case 'gameplay':
      return { label: 'Session reward' };
    case 'quest':
      return { label: 'Quest reward' };
    case 'achievement':
      return { label: 'Achievement reward' };
    case 'streak-milestone':
      return { label: 'Streak milestone' };
    case 'cosmetic':
      return { label: 'Cosmetic purchase' };
    case 'reroll':
    case 'workout-reroll':
      return { label: 'Workout reroll' };
    case 'brio-blitz':
    case 'brio_blitz_run':
    case 'prism-flow':
    case 'prism_flow_run':
      return { label: 'Sprint reward' };
    default:
      return { label: 'Coin update', detail: reason || undefined };
  }
}

export function mergeRewardHistory(
  xpAwards: readonly XpAward[],
  ledgerEntries: readonly LedgerEntry[],
  limit = 20,
): RewardHistoryEntry[] {
  const merged: RewardHistoryEntry[] = [];
  for (const award of xpAwards) {
    const { label, detail } = describeXpSource(award.source);
    merged.push({
      id: `xp:${award.id}`,
      at: award.createdAt,
      xp: award.amount,
      label,
      detail,
    });
  }
  for (const entry of ledgerEntries) {
    const { label, detail } = describeLedgerReason(entry.reason);
    merged.push({
      id: `coins:${entry.id}`,
      at: entry.createdAt,
      coins: entry.amount,
      label,
      detail,
    });
  }
  merged.sort(
    (a, b) => b.at - a.at || b.id.localeCompare(a.id),
  );
  return merged.slice(0, Math.max(0, limit));
}

export async function loadRewardHistory(
  db: AppDatabase,
  limit = 20,
  throughMs = Date.now(),
): Promise<RewardHistoryEntry[]> {
  const [xpAwards, ledgerEntries] = await Promise.all([
    db.xpAwards.listByCreatedAt(limit, throughMs),
    db.ledger.listByCreatedAt(limit, throughMs),
  ]);
  return mergeRewardHistory(xpAwards, ledgerEntries, limit);
}
