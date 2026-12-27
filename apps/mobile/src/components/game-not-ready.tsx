import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { MinTouchTarget } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Radii, Spacing } from '@/constants/theme';
// INVARIANT: Keep MinTouchTarget on the visible child label because expo-router Link asChild cloning can hide the Pressable's own style from the rendered tree.
export function GameNotReady({
  variant = 'not-implemented',
}: {
  variant?: 'not-implemented' | 'not-found' | 'loading';
}) {
  const isNotFound = variant === 'not-found';
  const isLoading = variant === 'loading';
  return (
    <ThemedView type="surface" style={styles.card}>
      <View style={styles.content}>
        <ThemedText type="subtitle" themeColor="text">
          {isNotFound ? 'Game not found' : isLoading ? 'Loading…' : 'Not ready yet'}
        </ThemedText>
        <ThemedText
          type="small"
          themeColor="textSecondary"
          style={styles.body}
          accessibilityLiveRegion="polite">
          {isNotFound
            ? 'This game is not in the library. It may have been renamed or removed.'
            : isLoading
              ? 'Starting the game…'
              : 'This game is not playable in this release. Check the library for another game.'}
        </ThemedText>
        <Link href="/games" asChild>
          <Pressable
            testID={`game-not-ready-${isNotFound ? 'not-found' : isLoading ? 'loading' : 'back-to-library'}`}
            accessibilityRole="button"
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
            <ThemedText type="smallBold" themeColor="accentText" style={MinTouchTarget}>
              {isLoading ? 'Cancel' : 'Back to library'}
            </ThemedText>
          </Pressable>
        </Link>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.large,
    padding: Spacing.four,
  },
  content: {
    gap: Spacing.two,
  },
  body: {
    marginBottom: Spacing.two,
  },
  button: {
    alignSelf: 'flex-start',
    ...MinTouchTarget,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radii.pill,
    backgroundColor: 'transparent',
  },
  pressed: {
    opacity: 0.6,
  },
});
