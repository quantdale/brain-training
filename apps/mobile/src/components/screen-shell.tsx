import type { ReactNode } from 'react';
import { useContext } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaView } from 'react-native-safe-area-context';
import { useSegments } from 'expo-router';

import { BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useContentMaxWidth, useLayoutTier, useScreenGutter } from '@/platform/layout';

function resolveBottomPadding(insetsBottom: number | null | undefined, isTabRoute: boolean): number {
  if (Platform.OS === 'web') {
    return BottomTabInset + Spacing.four;
  }
  if (isTabRoute) {
    return Spacing.four;
  }
  return Math.max(insetsBottom ?? 0, Spacing.four);
}

export function ScreenShell({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const gutter = useScreenGutter();
  const contentWidth = useContentMaxWidth();
  const topPadding = useLayoutTier() === 'expanded' ? Spacing.five : Spacing.four;
  const isTabRoute = (useSegments() as readonly string[]).includes('(tabs)');
  const bottomPadding = resolveBottomPadding(insets?.bottom, isTabRoute);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]} edges={['top', 'left', 'right']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets>
        <View style={[styles.inner, { maxWidth: contentWidth, paddingHorizontal: gutter, paddingTop: topPadding }]}>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexDirection: 'row',
    justifyContent: 'center',
    // INVARIANT: Use flexGrow: 1 (not flex: 1) on ScrollView contentContainerStyle so flex children fill the viewport without breaking scroll measurement.
    flexGrow: 1,
  },
  inner: {
    flexGrow: 1,
    gap: Spacing.three,
  },
});
