import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// INVARIANT: One module-level AccessibilityInfo subscription serves all consumers; incrementing preferenceGeneration invalidates stale async seeds across updates and resets.
const listeners = new Set<(value: boolean) => void>();
let prefersReducedMotion = false;
let nativeSubscription: { remove: () => void } | null = null;
let nativeSeedRequested = false;
let preferenceGeneration = 0;

function publish(value: boolean): void {
  prefersReducedMotion = value;
  listeners.forEach((listener) => listener(value));
}

function ensureNativeSubscription(): void {
  if (nativeSubscription === null) {
    nativeSubscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (value) => {
        preferenceGeneration += 1;
        publish(value);
      },
    );
  }
  if (!nativeSeedRequested) {
    nativeSeedRequested = true;
    const seedGeneration = preferenceGeneration;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (seedGeneration === preferenceGeneration) publish(value);
      })
      .catch(() => undefined);
  }
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);

  useEffect(() => {
    listeners.add(setReduced);
    ensureNativeSubscription();
    return () => {
      listeners.delete(setReduced);
    };
  }, []);

  return reduced;
}

export function resetReducedMotionStoreForTests(): void {
  nativeSubscription?.remove();
  nativeSubscription = null;
  nativeSeedRequested = false;
  preferenceGeneration += 1;
  prefersReducedMotion = false;
  listeners.clear();
}

export function motionValue<T>(reducedMotion: boolean, animated: T, reduced: T): T {
  return reducedMotion ? reduced : animated;
}

// SAFETY: Decorative durations only; gameplay clocks and timers must never pass through reduceDuration.
export function reduceDuration(reducedMotion: boolean, durationMs: number): number {
  return reducedMotion ? 0 : durationMs;
}
