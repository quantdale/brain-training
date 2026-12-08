/**
 * `GamePosterTile` — the Atelier catalog grid tile (change 087).
 *
 * Flat-2D game cover artwork sits in a rounded frame above a quiet plinth:
 * game title, optional favorite indicator, and a 5-dot mastery progression bar.
 * Full domain and mastery semantics remain exposed in the tile's accessible
 * name for screen readers.
 */

import { router } from 'expo-router';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { GameWorldArt } from '@/components/discovery/game-identity';
import { masteryTierLabel, useDomainHue } from '@/components/discovery/game-card';
import { ThemedText } from '@/components/themed-text';
import { Tappable } from '@/components/ui/tappable';
import { AppIcon } from '@/components/ui/app-icon';
import { useTheme } from '@/hooks/use-theme';
import { MASTERY_TIERS, type MasterySummary } from '@/mastery';
import type { GameDefinition } from '@/registry/registry';
import { Radii, Spacing } from '@/theme/tokens';
import { HAIRLINE } from '@/components/ui/radius';

const MASTERY_DOT_COUNT = MASTERY_TIERS.length - 1;

export interface GamePosterTileProps {
  game: Pick<GameDefinition, 'id' | 'name' | 'primaryCategory'>;
  isFavorite?: boolean;
  mastery?: MasterySummary | null;
  testID?: string;
}

export const GamePosterTile = memo(function GamePosterTile({
  game,
  isFavorite = false,
  mastery = null,
  testID,
}: GamePosterTileProps) {
  const theme = useTheme();
  const hue = useDomainHue(game.primaryCategory);
  const tier = mastery ? masteryTierLabel(mastery.tier) : null;
  const filledDots = mastery ? Math.max(0, Math.min(MASTERY_DOT_COUNT, mastery.rank)) : 0;
  const dotColor = hue?.base ?? theme.accent;
  const tileID = testID ?? `game-card-${game.id}`;

  return (
    <Tappable
      testID={tileID}
      onPress={() => router.push(`/game-detail/${game.id}`)}
      accessibilityLabel={`${game.name}, ${game.primaryCategory} game${isFavorite ? ', favorited' : ''}${tier ? `, ${tier}` : ''}`}
      accessibilityHint="Open game details"
      style={[styles.tile, { backgroundColor: theme.surface, borderColor: theme.border }]}
      pressedStyle={{ backgroundColor: theme.backgroundSelected, opacity: 0.96 }}>
      <View style={[styles.artFrame, { backgroundColor: hue?.soft ?? theme.surfaceSunken }]}>
        <GameWorldArt game={game} size="card" testID={`${tileID}-world`} />
      </View>
      <View style={styles.plinth}>
        <View style={styles.titleRow}>
          <ThemedText type="body" numberOfLines={2} style={styles.name}>
            {game.name}
          </ThemedText>
          {isFavorite ? (
            <AppIcon name="favorite" size={14} tone="warningText" />
          ) : null}
        </View>
        <View
          style={styles.dotsRow}
          testID={`${tileID}-mastery-dots`}
          accessible={false}
          importantForAccessibility="no-hide-descendants">
          {Array.from({ length: MASTERY_DOT_COUNT }, (_, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                { backgroundColor: index < filledDots ? dotColor : theme.meterTrack },
              ]}
            />
          ))}
        </View>
      </View>
    </Tappable>
  );
});

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    borderRadius: Radii.large,
    borderWidth: HAIRLINE,
    padding: Spacing.two,
    gap: Spacing.two,
  },
  artFrame: {
    height: 112,
    borderRadius: Radii.medium,
    overflow: 'hidden',
  },
  plinth: {
    paddingHorizontal: Spacing.half,
    paddingBottom: Spacing.half,
    gap: Spacing.oneHalf,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.one,
  },
  name: {
    flex: 1,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: Radii.pill,
  },
});
