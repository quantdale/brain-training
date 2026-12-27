import { useEffect, useRef, type Component, type RefObject } from 'react';
import { AccessibilityInfo, type HostInstance } from 'react-native';

const FOCUS_RETRY_DELAY_MS = 250;

let latestGeneration = 0;

const FOCUS_ATTEMPTS = 3;

// INVARIANT: Generation guard and cleanup timer cancel prevent stale overlay focus retries from firing after unmount or superseding requests.
export function requestAccessibilityFocus(
  target: RefObject<Component | null>,
  attempts: number = FOCUS_ATTEMPTS,
): () => void {
  const generation = (latestGeneration += 1);
  let remaining = attempts;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;
  const attempt = (): void => {
    timer = null;
    if (cancelled || generation !== latestGeneration) {
      return;
    }
    if (!target.current || remaining <= 0) {
      return;
    }
    remaining -= 1;
    try {
      // SAFETY: Use sendAccessibilityEvent(handle, 'focus') instead of legacy setAccessibilityFocus(reactTag), which silently fails on Fabric/Android; swallow errors so focus never crashes a screen.
      AccessibilityInfo.sendAccessibilityEvent(
        target.current as unknown as HostInstance,
        'focus',
      );
    } catch {
    }
    if (remaining > 0) {
      timer = setTimeout(attempt, FOCUS_RETRY_DELAY_MS);
    }
  };
  attempt();
  return () => {
    cancelled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

export function useInitialA11yFocus<T extends Component>(active: boolean): RefObject<T | null> {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }
    return requestAccessibilityFocus(ref as RefObject<T | null>);
  }, [active]);

  return ref;
}
