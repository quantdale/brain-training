import { useContext, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Elevation, Motion, Radii, Spacing, type ThemeColor } from '@/theme/tokens';
import { RADIUS_CAP } from './radius';

export interface ToastOptions {
  title: string;
  detail?: string;
  tone?: ThemeColor;
  testID?: string;
}

interface QueuedToast extends ToastOptions {
  id: number;
}

let nextToastId = 1;
const toastQueue: QueuedToast[] = [];
const toastListeners = new Set<() => void>();

// INVARIANT: Cap unmounted toast queue to bound memory during failure bursts.
export const MAX_QUEUED_TOASTS = 8;

export function showToast(options: ToastOptions): void {
  toastQueue.push({ ...options, id: nextToastId++ });
  while (toastQueue.length > MAX_QUEUED_TOASTS) {
    toastQueue.shift();
  }
  toastListeners.forEach((notify) => notify());
}

export function resetToastQueueForTests(): void {
  toastQueue.length = 0;
}

export function toastQueueTitlesForTests(): readonly string[] {
  return toastQueue.map((toast) => toast.title);
}

const TOAST_VISIBLE_MS = Motion.celebration * 4;

export function ToastHost({ testID }: { testID?: string }) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const [active, setActive] = useState<QueuedToast | null>(null);
  // INVARIANT: Keep queue shifts out of setState updaters so StrictMode double-invocation cannot drop queued toasts.
  const activeRef = useRef<QueuedToast | null>(null);
  const show = (toast: QueuedToast | null) => {
    activeRef.current = toast;
    setActive(toast);
  };

  useEffect(() => {
    const pump = () => {
      if (activeRef.current !== null) return;
      const next = toastQueue.shift();
      if (next !== undefined) show(next);
    };
    toastListeners.add(pump);
    pump();
    return () => {
      toastListeners.delete(pump);
    };
  }, []);

  useEffect(() => {
    if (active === null) return;
    const timer = setTimeout(() => {
      show(toastQueue.shift() ?? null);
    }, TOAST_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [active]);

  if (active === null) return null;
  const tone = active.tone ?? 'success';

  return (
    <View
      testID={testID}
      style={[styles.host, { bottom: (insets?.bottom ?? 0) + Spacing.three }]}>
      <View
        testID={active.testID ?? 'toast'}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        accessibilityLabel={active.detail ? `${active.title}. ${active.detail}` : active.title}
        style={[
          styles.card,
          { backgroundColor: theme.surfaceRaised, ...Elevation.overlay },
        ]}>
        <View style={[styles.dot, { backgroundColor: theme[tone] }]} />
        <View style={styles.texts}>
          <ThemedText type="label" numberOfLines={2}>
            {active.title}
          </ThemedText>
          {active.detail ? (
            <ThemedText type="caption" themeColor="textSecondary" numberOfLines={2}>
              {active.detail}
            </ThemedText>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: Spacing.four,
    right: Spacing.four,
    pointerEvents: 'none',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
    padding: Spacing.three,
    borderRadius: Radii.large,
  },
  dot: {
    width: Spacing.two,
    height: Spacing.two,
    borderRadius: RADIUS_CAP,
  },
  texts: {
    flex: 1,
    flexShrink: 1,
  },
});
