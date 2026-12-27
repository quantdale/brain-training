import type {
  CosmeticDef,
  CosmeticProgression,
  CosmeticSlot,
} from './types';
import { COSMETIC_SLOTS } from './types';
import { isCosmeticOwned } from './state';

export interface CollectionSlotProgress {
  slot: CosmeticSlot;
  owned: number;
  total: number;
  ratio: number;
}

export interface CollectionSummary {
  slots: CollectionSlotProgress[];
  ownedTotal: number;
  total: number;
  ratio: number;
}

export function collectionProgress(
  definitions: readonly CosmeticDef[],
  progression: CosmeticProgression,
  settings: Record<string, unknown>,
): CollectionSummary {
  const slots: CollectionSlotProgress[] = COSMETIC_SLOTS.map((slot) => {
    const defs = definitions.filter((def) => def.slot === slot);
    const owned = defs.filter((def) => isCosmeticOwned(def, progression, settings)).length;
    return {
      slot,
      owned,
      total: defs.length,
      ratio: defs.length === 0 ? 0 : Math.min(owned / defs.length, 1),
    };
  });
  const ownedTotal = slots.reduce((sum, slot) => sum + slot.owned, 0);
  const total = slots.reduce((sum, slot) => sum + slot.total, 0);
  return { slots, ownedTotal, total, ratio: total === 0 ? 0 : Math.min(ownedTotal / total, 1) };
}

export interface ProvenanceEvidence {
  achievementUnlocks?: ReadonlyMap<string, { unlockedAt: number; claimedAt: number | null }>;
  questClaims?: ReadonlyMap<string, number>;
  milestoneClaims?: ReadonlyMap<string, number>;
  ledgerByOperation?: ReadonlyMap<string, number>;
}

export interface CosmeticProvenance {
  owned: boolean;
  source:
    | 'default'
    | 'purchase'
    | 'achievement'
    | 'quest'
    | 'streak-milestone';
  earnedAt: number | null;
  hint: string;
}

export function cosmeticProvenance(
  def: CosmeticDef,
  progression: CosmeticProgression,
  settings: Record<string, unknown>,
  evidence: ProvenanceEvidence = {},
): CosmeticProvenance {
  switch (def.unlock.type) {
    case 'default':
      return { owned: true, source: 'default', earnedAt: null, hint: 'Unlocked by default.' };
    case 'purchase': {
      const earnedAt =
        evidence.ledgerByOperation?.get(`cosmetic:${def.id}`) ?? null;
      return {
        owned: isCosmeticOwned(def, progression, settings),
        source: 'purchase',
        earnedAt,
        hint: `Buy with ${def.price ?? 0} earned coins.`,
      };
    }
    case 'achievement': {
      const unlock = evidence.achievementUnlocks?.get(def.unlock.achievementId);
      const earnedAt = unlock?.claimedAt ?? null;
      return {
        owned: isCosmeticOwned(def, progression, settings),
        source: 'achievement',
        earnedAt,
        hint: `Earned by unlocking achievement "${def.unlock.achievementId}".`,
      };
    }
    case 'quest': {
      const earnedAt = evidence.questClaims?.get(def.unlock.questId) ?? null;
      return {
        owned: isCosmeticOwned(def, progression, settings),
        source: 'quest',
        earnedAt,
        hint: `Earned by completing quest "${def.unlock.questId}".`,
      };
    }
    case 'streakMilestone': {
      const earnedAt = evidence.milestoneClaims?.get(`mil-${def.unlock.days}`) ?? null;
      return {
        owned: isCosmeticOwned(def, progression, settings),
        source: 'streak-milestone',
        earnedAt,
        hint: `Earned by reaching a ${def.unlock.days}-day streak.`,
      };
    }
  }
}
