/**
 * Active equipped cosmetics store (Change 081 / PR-21).
 *
 * Lightweight reactive mirror of the player's equipped cosmetic IDs so
 * `useTheme()` (accent tint) and `RewardCelebrationHost` (celebration motif)
 * update immediately when a cosmetic is equipped or hydrated from profile
 * settings — without requiring extra provider nesting or breaking isolated
 * component tests.
 */
import { useSyncExternalStore } from 'react';

import type { CosmeticSlot } from './types';

export type ActiveCosmeticsSnapshot = Readonly<Partial<Record<CosmeticSlot, string>>>;

const EMPTY: ActiveCosmeticsSnapshot = Object.freeze({});

let currentSnapshot: ActiveCosmeticsSnapshot = EMPTY;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Read the current active equipped cosmetic IDs synchronously. */
export function getActiveCosmetics(): ActiveCosmeticsSnapshot {
  return currentSnapshot;
}

/** Replace the active equipped cosmetic IDs (no-op if unchanged). */
export function setActiveCosmetics(
  equipped: Partial<Record<CosmeticSlot, string>>,
): void {
  if (
    currentSnapshot.avatarFrame === equipped.avatarFrame &&
    currentSnapshot.accent === equipped.accent &&
    currentSnapshot.celebration === equipped.celebration
  ) {
    return;
  }
  const next: Partial<Record<CosmeticSlot, string>> = {};
  if (equipped.avatarFrame) next.avatarFrame = equipped.avatarFrame;
  if (equipped.accent) next.accent = equipped.accent;
  if (equipped.celebration) next.celebration = equipped.celebration;
  currentSnapshot = Object.freeze(next);
  emit();
}

/** Update a single equipped cosmetic slot (no-op if unchanged). */
export function setActiveCosmeticSlot(slot: CosmeticSlot, id: string): void {
  if (currentSnapshot[slot] === id) {
    return;
  }
  currentSnapshot = Object.freeze({ ...currentSnapshot, [slot]: id });
  emit();
}

/** Test-only: clear active cosmetics back to defaults. */
export function resetActiveCosmeticsForTests(): void {
  if (currentSnapshot === EMPTY) {
    return;
  }
  currentSnapshot = EMPTY;
  emit();
}

/** Subscribe to active equipped cosmetic IDs in React components/hooks. */
export function useActiveCosmetics(): ActiveCosmeticsSnapshot {
  return useSyncExternalStore(subscribe, getActiveCosmetics, getActiveCosmetics);
}
