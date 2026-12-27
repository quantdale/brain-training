import type { StreakFreezeUsage, StreakInventory, StreakItemKind, StreakState } from './types';
import { addCoveredDates, consumeItem, readInventory } from './inventory';
import { daysBetween, logicalDateKey, nextDate, previousDate } from './reconstruct';

export const FREEZE_COST_COINS = 100;
export const SHIELD_COST_COINS = 150;
export const RECOVERY_COST_COINS = 200;

export const ITEM_COSTS: Record<StreakItemKind, number> = {
  freeze: FREEZE_COST_COINS,
  shield: SHIELD_COST_COINS,
  recovery: RECOVERY_COST_COINS,
};

export const FREEZE_MAX_PER_PERIOD = 3;

export const RECOVERY_MAX_STREAK_RESTORE_DAYS = 3;

export function streakPeriodKey(now: Date): string {
  requireValidDate(now, 'streakPeriodKey');
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function readFreezeUsage(settings: Record<string, unknown>): StreakFreezeUsage {
  const block = settings.streaks;
  if (!block || typeof block !== 'object') {
    return { period: '', count: 0 };
  }
  const usage = (block as Record<string, unknown>).freezeUsed;
  if (!usage || typeof usage !== 'object') {
    return { period: '', count: 0 };
  }
  const raw = usage as Record<string, unknown>;
  return {
    period: isValidStreakPeriod(raw.period) ? raw.period : '',
    count:
      typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count > 0
        ? Math.floor(raw.count)
        : 0,
  };
}

export function freezeUsedThisPeriod(settings: Record<string, unknown>, now: Date): number {
  const usage = readFreezeUsage(settings);
  return usage.period === streakPeriodKey(now) ? usage.count : 0;
}

export function recordFreezeUse(
  settings: Record<string, unknown>,
  now: Date,
): Record<string, unknown> {
  const period = streakPeriodKey(now);
  const usage = readFreezeUsage(settings);
  const count = (usage.period === period ? usage.count : 0) + 1;
  const block = settings.streaks;
  const streaks =
    block && typeof block === 'object' ? { ...(block as Record<string, unknown>) } : {};
  return { ...settings, streaks: { ...streaks, freezeUsed: { period, count } } };
}

export function canPurchase(
  balance: number,
  kind: StreakItemKind,
  settings: Record<string, unknown>,
  now: Date,
): boolean {
  if (!Number.isFinite(balance) || balance < 0) {
    return false;
  }
  const cost = (ITEM_COSTS as Record<string, number | undefined>)[kind];
  if (cost === undefined || balance < cost) {
    return false;
  }
  if (kind === 'freeze' && freezeUsedThisPeriod(settings, now) >= FREEZE_MAX_PER_PERIOD) {
    return false;
  }
  return true;
}

export function canApplyFreeze(
  state: StreakState,
  settings: Record<string, unknown>,
  now: Date,
): boolean {
  if (!state.atRisk) {
    return false;
  }
  const inventory: StreakInventory = readInventory(settings);
  if (inventory.freeze < 1) {
    return false;
  }
  return freezeUsedThisPeriod(settings, now) < FREEZE_MAX_PER_PERIOD;
}

export function applyFreeze(state: StreakState, coveredDate: string): StreakState {
  return {
    ...state,
    current: state.current + 1,
    lastActiveDate: coveredDate,
    atRisk: false,
    frozenDays: state.frozenDays + 1,
  };
}

export function applyRecovery(state: StreakState, maxRestoreDays: number, today: string): StreakState {
  if (!Number.isInteger(maxRestoreDays) || maxRestoreDays < 0) {
    throw new RangeError('applyRecovery: maxRestoreDays must be a non-negative integer');
  }
  if (state.lastActiveDate === null) {
    return state;
  }
  if (state.lastActiveDate === today || state.lastActiveDate === previousDate(today)) {
    return state;
  }
  const missedDays = daysBetween(today, state.lastActiveDate) - 1;
  if (missedDays < 1 || missedDays > maxRestoreDays) {
    return state;
  }
  return {
    ...state,
    current: state.current + missedDays,
    lastActiveDate: today,
    atRisk: false,
    frozenDays: state.frozenDays + missedDays,
  };
}

export function canApplyRecovery(
  state: StreakState,
  settings: Record<string, unknown>,
  now: Date,
): boolean {
  if (state.lastActiveDate === null) {
    return false;
  }
  const today = localDateOf(now);
  if (state.lastActiveDate === today || state.lastActiveDate === previousDate(today)) {
    return false;
  }
  const missedDays = daysBetween(today, state.lastActiveDate) - 1;
  if (missedDays < 1 || missedDays > RECOVERY_MAX_STREAK_RESTORE_DAYS) {
    return false;
  }
  const inventory: StreakInventory = readInventory(settings);
  return inventory.recovery >= 1;
}

function localDateOf(now: Date): string {
  requireValidDate(now, 'streak date');
  return logicalDateKey(now);
}

function requireValidDate(value: Date, field: string): void {
  if (!(value instanceof Date) || !Number.isSafeInteger(value.getTime())) {
    throw new RangeError(`${field}: expected a valid safe-integer Date`);
  }
}

function isValidStreakPeriod(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function applyFreezeToSettings(
  settings: Record<string, unknown>,
  now: Date,
): Record<string, unknown> {
  const today = localDateOf(now);
  const consumed = consumeItem(settings, 'freeze');
  const withUsage = recordFreezeUse(consumed, now);
  return addCoveredDates(withUsage, [today]);
}

export function applyRecoveryToSettings(
  settings: Record<string, unknown>,
  state: StreakState,
  now: Date,
): Record<string, unknown> {
  if (state.lastActiveDate === null) {
    return settings;
  }
  const today = localDateOf(now);
  const missed = missedDateRange(state.lastActiveDate, today);
  const consumed = consumeItem(settings, 'recovery');
  return addCoveredDates(consumed, missed);
}

function missedDateRange(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = nextDate(start);
  while (cursor <= end) {
    dates.push(cursor);
    cursor = nextDate(cursor);
  }
  return dates;
}

function inFreezeWindow(state: StreakState, now: Date): boolean {
  if (state.lastActiveDate === null) {
    return false;
  }
  return state.lastActiveDate === previousDate(localDateOf(now));
}

function inRecoveryWindow(state: StreakState, now: Date): boolean {
  if (state.lastActiveDate === null) {
    return false;
  }
  const today = localDateOf(now);
  if (state.lastActiveDate === today || state.lastActiveDate === previousDate(today)) {
    return false;
  }
  const missedDays = daysBetween(today, state.lastActiveDate) - 1;
  return missedDays >= 1 && missedDays <= RECOVERY_MAX_STREAK_RESTORE_DAYS;
}

export function canApplyShield(
  state: StreakState,
  settings: Record<string, unknown>,
  now: Date,
): boolean {
  const inventory: StreakInventory = readInventory(settings);
  if (inventory.shield < 1) {
    return false;
  }
  if (inRecoveryWindow(state, now)) {
    return true;
  }
  return (
    inFreezeWindow(state, now) &&
    freezeUsedThisPeriod(settings, now) < FREEZE_MAX_PER_PERIOD
  );
}

export function applyShieldToSettings(
  settings: Record<string, unknown>,
  state: StreakState,
  now: Date,
): Record<string, unknown> {
  const lastActive = state.lastActiveDate;
  if (inRecoveryWindow(state, now)) {
    const missed = missedDateRange(lastActive as string, localDateOf(now));
    return addCoveredDates(consumeItem(settings, 'shield'), missed);
  }
  if (inFreezeWindow(state, now)) {
    const withUsage = recordFreezeUse(consumeItem(settings, 'shield'), now);
    return addCoveredDates(withUsage, [localDateOf(now)]);
  }
  return settings;
}
