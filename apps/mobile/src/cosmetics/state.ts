import type {
  CosmeticDef,
  CosmeticProgression,
  CosmeticSettings,
  CosmeticSlot,
} from './types';
import { COSMETIC_SLOTS } from './types';

const EMPTY: CosmeticSettings = { owned: [], equipped: {} };

export function readCosmeticSettings(settings: Record<string, unknown>): CosmeticSettings {
  const block = settings.cosmetics;
  if (!block || typeof block !== 'object') {
    return EMPTY;
  }
  const b = block as Record<string, unknown>;
  const owned = Array.isArray(b.owned)
    ? b.owned.filter((value): value is string => typeof value === 'string')
    : [];
  const equippedRaw = (b.equipped ?? {}) as Record<string, unknown>;
  const equipped: Partial<Record<CosmeticSlot, string>> = {};
  for (const slot of COSMETIC_SLOTS) {
    const value = equippedRaw[slot];
    if (typeof value === 'string') {
      equipped[slot] = value;
    }
  }
  return { owned, equipped };
}

export function isCosmeticOwned(
  def: CosmeticDef,
  progression: CosmeticProgression,
  settings: Record<string, unknown>,
): boolean {
  switch (def.unlock.type) {
    case 'default':
      return true;
    case 'purchase':
      return readCosmeticSettings(settings).owned.includes(def.id);
    case 'achievement':
      return progression.claimedAchievements.has(def.unlock.achievementId);
    case 'quest':
      return progression.claimedQuests.has(def.unlock.questId);
    case 'streakMilestone':
      return progression.longestStreak >= def.unlock.days;
  }
}

export function grantOwned(
  settings: Record<string, unknown>,
  id: string,
): Record<string, unknown> {
  const current = readCosmeticSettings(settings);
  if (current.owned.includes(id)) {
    return settings;
  }
  return {
    ...settings,
    cosmetics: { ...asCosmeticsBlock(settings), owned: [...current.owned, id] },
  };
}

export function equipCosmetic(
  settings: Record<string, unknown>,
  slot: CosmeticSlot,
  id: string,
): Record<string, unknown> {
  const current = readCosmeticSettings(settings);
  return {
    ...settings,
    cosmetics: {
      ...asCosmeticsBlock(settings),
      equipped: { ...current.equipped, [slot]: id },
    },
  };
}

export function defaultForSlot(
  definitions: readonly CosmeticDef[],
  slot: CosmeticSlot,
): CosmeticDef | undefined {
  return definitions.find((def) => def.slot === slot && def.unlock.type === 'default');
}

export function resolveEquipped(
  definitions: readonly CosmeticDef[],
  settings: Record<string, unknown>,
  progression: CosmeticProgression,
): Partial<Record<CosmeticSlot, CosmeticDef>> {
  const current = readCosmeticSettings(settings);
  const result: Partial<Record<CosmeticSlot, CosmeticDef>> = {};
  for (const slot of COSMETIC_SLOTS) {
    const id = current.equipped[slot];
    const def = id ? definitions.find((d) => d.id === id) : undefined;
    const owned = def ? isCosmeticOwned(def, progression, settings) : false;
    result[slot] = owned ? def : defaultForSlot(definitions, slot);
  }
  return result;
}

function asCosmeticsBlock(settings: Record<string, unknown>): Record<string, unknown> {
  const block = settings.cosmetics;
  return block && typeof block === 'object' ? { ...(block as Record<string, unknown>) } : {};
}
