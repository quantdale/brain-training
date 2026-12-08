/**
 * Games — Atelier Games Library (change 087).
 *
 * Renders the 35 active playable games (`getPlayableGames()`):
 * - Clean title + search (`Search 35 games`)
 * - Horizontal domain filter pills with color dots (zero helper text)
 * - ONE domain-tinted Recommended card with direct Play CTA
 * - Flat-2D cover grid with 5-dot mastery indicators
 */

import { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useDiscoveryData } from '@/components/discovery/discovery-data';
import { getGameIdentity } from '@/components/discovery/game-identity';
import { GamePosterTile } from '@/components/discovery/game-poster-tile';
import { SuggestedNext } from '@/components/discovery/suggested-next';
import { ScreenShell } from '@/components/screen-shell';
import { domainKeyFor } from '@/components/shell/domain';
import { ThemedText } from '@/components/themed-text';
import { AppIcon, Button, EmptyState } from '@/components/ui';
import { HAIRLINE } from '@/components/ui/radius';
import { Tappable } from '@/components/ui/tappable';
import { useTheme } from '@/hooks/use-theme';
import { useGridColumns } from '@/platform/layout';
import { getPlayableGames, type GameDefinition } from '@/registry/registry';
import { GAME_CATEGORIES } from '@/sdk';
import { Fonts, Radii, Spacing, Typography, type ColorTheme } from '@/theme/tokens';

function categoryTestID(category: string): string {
  return `games-filter-${category.toLowerCase().replace(/[^a-z]/g, '')}`;
}

function categoryPillLabel(category: string): string {
  return category === 'Logic & Problem Solving' ? 'Logic' : category;
}

function domainDotColor(category: string, theme: ColorTheme): string {
  const key = domainKeyFor(category);
  return key ? theme[key] : theme.accent;
}

/** Split the visible games into poster rows of `columns` tiles. */
function chunkRows(
  games: readonly GameDefinition[],
  columns: number,
): GameDefinition[][] {
  const width = Math.max(1, columns);
  const rows: GameDefinition[][] = [];
  for (let index = 0; index < games.length; index += width) {
    rows.push(games.slice(index, index + width));
  }
  return rows;
}

interface FilterPillProps {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  onPress: () => void;
  dotColor?: string;
  icon?: 'favorite';
  testID: string;
}

function FilterPill({
  label,
  accessibilityLabel,
  selected,
  onPress,
  dotColor,
  icon,
  testID,
}: FilterPillProps) {
  const theme = useTheme();
  return (
    <Tappable
      testID={testID}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      renderedSize={MIN_TOUCH_TARGET}
      style={[
        styles.pill,
        {
          backgroundColor: selected ? theme.ctaPrimary : theme.surface,
          borderColor: selected ? theme.ctaPrimary : theme.border,
        },
      ]}
      pressedStyle={{ opacity: 0.86 }}>
      {dotColor ? (
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={[styles.pillDot, { backgroundColor: dotColor }]}
        />
      ) : null}
      {icon ? (
        <AppIcon
          name={icon}
          size={14}
          tone={selected ? 'ctaPrimaryOn' : 'warningText'}
        />
      ) : null}
      <ThemedText
        type="label"
        themeColor={selected ? 'ctaPrimaryOn' : 'text'}
        numberOfLines={1}>
        {label}
      </ThemedText>
    </Tappable>
  );
}

export default function GamesScreen() {
  const theme = useTheme();
  const games = getPlayableGames();
  const { width, fontScale } = useWindowDimensions();
  const gridColumns = useGridColumns();
  const columns = fontScale >= 1.5 || width < 360 ? 1 : Math.max(2, gridColumns);
  const discovery = useDiscoveryData();

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [favOnly, setFavOnly] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const isDefaultView = normalizedQuery.length === 0 && category === null && !favOnly;

  const visible = useMemo(
    () =>
      games.filter((game) => {
        if (category && game.primaryCategory !== category) {
          return false;
        }
        if (favOnly && !discovery.favorites.has(game.id)) {
          return false;
        }
        if (normalizedQuery.length === 0) {
          return true;
        }
        const identity = getGameIdentity(game);
        return (
          game.name.toLowerCase().includes(normalizedQuery) ||
          (game.description ?? '').toLowerCase().includes(normalizedQuery) ||
          game.primaryCategory.toLowerCase().includes(normalizedQuery) ||
          identity.verb.toLowerCase().includes(normalizedQuery) ||
          identity.interaction.toLowerCase().includes(normalizedQuery)
        );
      }),
    [games, category, favOnly, normalizedQuery, discovery.favorites],
  );

  const rows = useMemo(() => chunkRows(visible, columns), [visible, columns]);

  const clearFilters = () => {
    setQuery('');
    setCategory(null);
    setFavOnly(false);
  };

  const hasActiveFilters =
    normalizedQuery.length > 0 || category !== null || favOnly;
  const favoritesEmpty =
    favOnly &&
    normalizedQuery.length === 0 &&
    category === null &&
    discovery.favorites.size === 0;

  return (
    <ScreenShell>
      <ThemedText type="title" testID="games-title">
        Games
      </ThemedText>

      {games.length === 0 ? (
        <EmptyState
          testID="games-empty"
          icon={<AppIcon name="games" size={40} tone="accentText" />}
          title="No games yet"
          message="The game library is being built."
        />
      ) : (
        <>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: theme.surface,
                borderColor: searchFocused ? theme.borderStrong : theme.border,
              },
            ]}>
            <AppIcon name="search" size={18} tone="textMuted" />
            <TextInput
              testID="games-search"
              accessibilityLabel="Search all games"
              placeholder={`Search ${games.length} games`}
              placeholderTextColor={theme.textMuted}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              returnKeyType="search"
              style={[styles.searchInput, { color: theme.text }]}
            />
            {query.length > 0 ? (
              <Tappable
                testID="games-search-clear"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                style={styles.clearButton}>
                <AppIcon name="close" size={18} tone="textSecondary" />
              </Tappable>
            ) : null}
          </View>

          <View style={styles.browseBlock} testID="games-browse-all">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
              testID="games-filters">
              <FilterPill
                testID="games-filter-all"
                label="All"
                selected={category === null && !favOnly}
                onPress={() => {
                  setCategory(null);
                  setFavOnly(false);
                }}
              />
              {GAME_CATEGORIES.map((c) => (
                <FilterPill
                  key={c}
                  testID={categoryTestID(c)}
                  label={categoryPillLabel(c)}
                  accessibilityLabel={c}
                  dotColor={domainDotColor(c, theme)}
                  selected={category === c}
                  onPress={() => setCategory(category === c ? null : c)}
                />
              ))}
              <FilterPill
                testID="games-filter-favorites"
                label="Favorites"
                icon="favorite"
                selected={favOnly}
                onPress={() => setFavOnly((value) => !value)}
              />
              {hasActiveFilters ? (
                <Button
                  testID="games-filter-reset"
                  label="Reset"
                  variant="ghost"
                  size="sm"
                  fullWidth={false}
                  onPress={clearFilters}
                />
              ) : null}
            </ScrollView>
          </View>

          {discovery.loaded && discovery.error != null ? (
            <EmptyState
              testID="games-data-error"
              icon={<AppIcon name="retry" size={28} tone="dangerText" />}
              title="Couldn’t load your game activity"
              message="Your favorites and recommendations couldn’t be read. The full library is still available."
              actionLabel="Try again"
              onAction={discovery.retry}
            />
          ) : isDefaultView ? (
            <SuggestedNext data={discovery} />
          ) : null}

          {hasActiveFilters ? (
            <ThemedText type="caption" themeColor="textSecondary" testID="games-count">
              {favOnly && (!discovery.loaded || discovery.error != null)
                ? discovery.loaded
                  ? 'Favorites unavailable'
                  : 'Loading favorites…'
                : `Showing ${visible.length} of ${games.length} games`}
            </ThemedText>
          ) : null}

          {favOnly && (!discovery.loaded || discovery.error != null) ? (
            <ThemedText
              type="bodySmall"
              themeColor="textSecondary"
              testID="games-favorites-unavailable">
              {discovery.loaded
                ? 'Favorites are temporarily unavailable. Try loading your activity again.'
                : 'Loading your favorite games…'}
            </ThemedText>
          ) : visible.length === 0 ? (
            <EmptyState
              testID={favoritesEmpty ? 'games-favorites-empty' : 'games-no-results'}
              icon={
                <AppIcon
                  name={favoritesEmpty ? 'favorite' : 'search'}
                  size={32}
                  tone="textMuted"
                />
              }
              title={favoritesEmpty ? 'No favorites yet' : 'No matches'}
              message={
                favoritesEmpty
                  ? 'Favorite a game from its details and it will appear here.'
                  : 'No games match your current search or filters.'
              }
              actionLabel={favoritesEmpty ? 'Browse all games' : 'Clear filters'}
              onAction={clearFilters}
            />
          ) : (
            <View style={styles.grid} testID="games-grid">
              {rows.map((row) => (
                <View key={row[0].id} style={styles.gridRow}>
                  {row.map((game) => (
                    <View key={game.id} style={styles.gridCell}>
                      <GamePosterTile
                        game={game}
                        isFavorite={discovery.favorites.has(game.id)}
                        mastery={discovery.masteryByGame.get(game.id) ?? null}
                      />
                    </View>
                  ))}
                  {row.length < columns
                    ? Array.from({ length: columns - row.length }, (_, index) => (
                        <View key={`spacer-${index}`} style={styles.gridCell} />
                      ))
                    : null}
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    borderWidth: HAIRLINE,
    borderRadius: Radii.medium,
    gap: Spacing.two,
  },
  searchInput: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: Typography.body.size,
    lineHeight: Typography.body.lineHeight,
    fontWeight: Typography.body.weight,
  },
  clearButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  browseBlock: {
    gap: Spacing.two,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingRight: Spacing.three,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.oneHalf,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radii.pill,
    borderWidth: HAIRLINE,
  },
  pillDot: {
    width: 8,
    height: 8,
    borderRadius: Radii.pill,
  },
  grid: {
    gap: Spacing.three,
  },
  gridRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  gridCell: {
    flex: 1,
  },
});
