export type CosmeticSlot = 'avatarFrame' | 'accent' | 'celebration';

export type CosmeticUnlock =
  | { type: 'default' }
  | { type: 'purchase' }
  | { type: 'achievement'; achievementId: string }
  | { type: 'quest'; questId: string }
  | { type: 'streakMilestone'; days: number };

export interface CosmeticDef {
  id: string;
  name: string;
  slot: CosmeticSlot;
  description: string;
  unlock: CosmeticUnlock;
  price?: number;
  preview: { emoji?: string; color?: string };
  equippable?: boolean;
}

export interface CosmeticProgression {
  claimedAchievements: ReadonlySet<string>;
  claimedQuests: ReadonlySet<string>;
  longestStreak: number;
}

export interface CosmeticSettings {
  owned: string[];
  equipped: Partial<Record<CosmeticSlot, string>>;
}

export const COSMETIC_SLOTS: readonly CosmeticSlot[] = ['avatarFrame', 'accent', 'celebration'];
