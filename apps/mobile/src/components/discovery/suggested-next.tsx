/**
 * Suggested Next — Atelier single Recommended card (change 087).
 *
 * Surfaces the personalization kernel's top pick as one domain-tinted card
 * with flat-2D artwork, uppercase domain kicker, title, and a direct Play
 * pill CTA (`skipIntro=1`). Tapping the card opens `/game-detail/[id]`.
 */

import { router } from 'expo-router';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useDomainHue } from '@/components/discovery/game-card';
import { GameWorldArt } from '@/components/discovery/game-identity';
import { ThemedText } from '@/components/themed-text';
import { Tappable } from '@/components/ui/tappable';
import { HAIRLINE } from '@/components/ui/radius';
import { useTheme } from '@/hooks/use-theme';
import { Radii, Spacing } from '@/theme/tokens';
import type { DiscoverySnapshot } from './discovery-data';

function domainKickerLabel(category: string): string {
  return category === 'Logic & Problem Solving' ? 'LOGIC' : category.toUpperCase();
}

export function SuggestedNext({ data }: { data: DiscoverySnapshot }) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const singleColumn = width < 360 || fontScale >= 1.5;
  const top = data.recommended[0];
  const hue = useDomainHue(top?.game.primaryCategory ?? '');

  if (!top) {
    return null;
  }

  return (
    <View testID="games-suggested-next" style={styles.root}>
      <ThemedText type="caption" themeColor="textSecondary" style={styles.sectionLabel}>
        Recommended
      </ThemedText>
      <View style={styles.primary} testID="games-suggested-primary">
        <View
          testID="games-featured"
          style={[
            styles.featured,
            singleColumn && styles.featuredColumn,
            {
              backgroundColor: hue?.soft ?? theme.surfaceRaised,
              borderColor: theme.border,
            },
          ]}>
          <Tappable
            testID="games-suggested-open"
            onPress={() => router.push(`/game-detail/${top.game.id}`)}
            accessibilityLabel={`${top.game.name}, ${top.game.primaryCategory}`}
            accessibilityHint="Open game details"
            style={styles.cardMain}
            pressedStyle={{ opacity: 0.88 }}>
            {!singleColumn ? (
              <View style={styles.thumb}>
                <GameWorldArt game={top.game} size="thumbnail" testID="games-featured-world" />
              </View>
            ) : null}
            <View style={styles.info}>
              <ThemedText
                type="eyebrow"
                numberOfLines={1}
                style={[styles.kicker, { color: hue?.softText ?? theme.textSecondary }]}>
                {domainKickerLabel(top.game.primaryCategory)}
              </ThemedText>
              <ThemedText
                type="bodyLarge"
                numberOfLines={2}
                testID="games-suggested-title"
                style={styles.name}>
                {top.game.name}
              </ThemedText>
            </View>
          </Tappable>
          <Tappable
            testID="games-suggested-play"
            onPress={() => router.push(`/game/${top.game.id}?skipIntro=1`)}
            accessibilityLabel={`Play ${top.game.name}`}
            accessibilityHint="Start playing immediately"
            renderedSize={MIN_TOUCH_TARGET}
            style={[
              styles.playPill,
              singleColumn && styles.playPillFull,
              { backgroundColor: theme.ctaPrimary },
            ]}
            pressedStyle={{ opacity: 0.86 }}>
            <ThemedText type="label" themeColor="ctaPrimaryOn" style={styles.playLabel}>
              Play
            </ThemedText>
          </Tappable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.oneHalf,
  },
  sectionLabel: {
    fontWeight: '600',
  },
  primary: {
    gap: Spacing.one,
  },
  featured: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radii.large,
    borderWidth: HAIRLINE,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  featuredColumn: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  cardMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: MIN_TOUCH_TARGET,
  },
  thumb: {
    width: 72,
    height: 64,
    borderRadius: Radii.medium,
    overflow: 'hidden',
  },
  info: {
    flex: 1,
    gap: Spacing.half,
    justifyContent: 'center',
  },
  kicker: {
    fontWeight: '700',
  },
  name: {
    fontWeight: '700',
  },
  playPill: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 72,
    paddingHorizontal: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPillFull: {
    alignSelf: 'stretch',
  },
  playLabel: {
    fontWeight: '700',
  },
});
