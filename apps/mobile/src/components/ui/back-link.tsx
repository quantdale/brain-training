import { useCallback, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter, type Href } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Tappable } from './tappable';
import { AppIcon } from './app-icon';

export interface BackLinkProps {
  onPress: () => void;
  label?: string;
  accessibilityLabel?: string;
  testID?: string;
}

export function backOrFallback(canGoBack: boolean): 'back' | 'replace' {
  return canGoBack ? 'back' : 'replace';
}

export function useSafeBack(fallbackHref: Href): () => void {
  const router = useRouter();
  return useCallback(() => {
    if (backOrFallback(router.canGoBack()) === 'back') {
      router.back();
    } else {
      router.replace(fallbackHref);
    }
  }, [router, fallbackHref]);
}

export function useSafeBackAffordance(
  fallbackHref: Href,
  labels: { back: string; fallback: string },
): { onPress: () => void; label: string; accessibilityLabel: string } {
  const router = useRouter();
  const canGoBack = router.canGoBack();
  return useMemo(() => {
    return {
      onPress: canGoBack ? () => router.back() : () => router.replace(fallbackHref),
      label: canGoBack ? labels.back : `${labels.back} to ${labels.fallback}`,
      accessibilityLabel: canGoBack
        ? `Go back`
        : `Go back to ${labels.fallback}`,
    };
  }, [canGoBack, fallbackHref, labels.back, labels.fallback, router]);
}

export function BackLink({
  onPress,
  label = 'Back',
  accessibilityLabel = 'Go back',
  testID,
}: BackLinkProps) {
  return (
    <Tappable
      testID={testID}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={styles.row}
      pressedScale={0.97}>
      <AppIcon name="back" size={18} tone="accentText" />
      <ThemedText type="bodySmall" themeColor="accentText">
        {label}
      </ThemedText>
    </Tappable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingRight: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
