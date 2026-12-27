export interface StreakState {
  current: number;
  longest: number;
  lastActiveDate: string | null;
  atRisk: boolean;
  frozenDays: number;
  graceUsed?: boolean;
}

export type StreakItemKind = 'freeze' | 'shield' | 'recovery';

export interface StreakInventory {
  freeze: number;
  shield: number;
  recovery: number;
}

export interface StreakFreezeUsage {
  period: string;
  count: number;
}

export interface StreakSettings {
  freeze: number;
  shield: number;
  recovery: number;
  freezeUsed?: StreakFreezeUsage;
}
