import type { StreakInventory, StreakItemKind } from './types';
import { toUtcDate } from './reconstruct';

function normalizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function readStreaksBlock(settings: Record<string, unknown>): Record<string, unknown> {
  const block = settings.streaks;
  return block && typeof block === 'object' ? (block as Record<string, unknown>) : {};
}

export function readInventory(profileSettings: Record<string, unknown>): StreakInventory {
  const block = readStreaksBlock(profileSettings);
  return {
    freeze: normalizeCount(block.freeze),
    shield: normalizeCount(block.shield),
    recovery: normalizeCount(block.recovery),
  };
}

export function grantItems(
  settings: Record<string, unknown>,
  items: Partial<StreakInventory>,
): Record<string, unknown> {
  const block = readStreaksBlock(settings);
  const current = readInventory(settings);
  return {
    ...settings,
    streaks: {
      ...block,
      freeze: current.freeze + normalizeCount(items.freeze),
      shield: current.shield + normalizeCount(items.shield),
      recovery: current.recovery + normalizeCount(items.recovery),
    },
  };
}

export function consumeItem(
  settings: Record<string, unknown>,
  kind: StreakItemKind,
): Record<string, unknown> {
  if (!isStreakItemKind(kind)) {
    throw new TypeError(`consumeItem: unknown streak item kind "${String(kind)}"`);
  }
  const block = readStreaksBlock(settings);
  const current = readInventory(settings);
  return {
    ...settings,
    streaks: {
      ...block,
      freeze: current.freeze,
      shield: current.shield,
      recovery: current.recovery,
      [kind]: Math.max(0, current[kind] - 1),
    },
  };
}

export function isStreakItemKind(value: unknown): value is StreakItemKind {
  return value === 'freeze' || value === 'shield' || value === 'recovery';
}

export function readCoveredDates(settings: Record<string, unknown>): string[] {
  const block = settings.streaks;
  if (!block || typeof block !== 'object') {
    return [];
  }
  const raw = (block as Record<string, unknown>).coveredDates;
  if (!Array.isArray(raw)) {
    return [];
  }
  const dates = new Set<string>();
  for (const value of raw) {
    if (typeof value === 'string' && toUtcDate(value) !== null) {
      dates.add(value);
    }
  }
  return [...dates].sort();
}

export function addCoveredDates(
  settings: Record<string, unknown>,
  dates: readonly string[],
): Record<string, unknown> {
  const block = readStreaksBlock(settings);
  const existing = new Set(readCoveredDates(settings));
  for (const date of dates) {
    if (typeof date === 'string' && toUtcDate(date) !== null) {
      existing.add(date);
    }
  }
  return {
    ...settings,
    streaks: {
      ...block,
      coveredDates: [...existing].sort(),
    },
  };
}

export function clearCoveredDates(settings: Record<string, unknown>): Record<string, unknown> {
  const block = readStreaksBlock(settings);
  return {
    ...settings,
    streaks: {
      ...block,
      coveredDates: [],
    },
  };
}
