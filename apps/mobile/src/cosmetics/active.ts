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

export function getActiveCosmetics(): ActiveCosmeticsSnapshot {
  return currentSnapshot;
}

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

export function setActiveCosmeticSlot(slot: CosmeticSlot, id: string): void {
  if (currentSnapshot[slot] === id) {
    return;
  }
  currentSnapshot = Object.freeze({ ...currentSnapshot, [slot]: id });
  emit();
}

export function resetActiveCosmeticsForTests(): void {
  if (currentSnapshot === EMPTY) {
    return;
  }
  currentSnapshot = EMPTY;
  emit();
}

export function useActiveCosmetics(): ActiveCosmeticsSnapshot {
  return useSyncExternalStore(subscribe, getActiveCosmetics, getActiveCosmetics);
}
