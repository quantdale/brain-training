/**
 * BRIO — Games Catalog Screen.
 *
 * Calm, structured NYT Games × Elevate editorial catalog showcasing all 8
 * cognitive domains, curated collections, and all 35 playable exercises with
 * split non-nested row actions, subtle 5-dot mastery indicators, and full
 * Light / Dark theme parity.
 */
import { router, type Href } from 'expo-router';
import { ChevronRight, Search, Shuffle, X } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getGameIdentity } from '@/components/discovery/game-identity';
import {
  getGameDefinition,
  getPlayableGames,
  type GameDefinition,
} from '@/registry/registry';
import {
  BRIO_ART,
  BRIO_COLLECTIONS,
  BRIO_WORLDS,
  getBrioWorldByCategory,
  type BrioCollection,
  type BrioWorldMeta,
} from '../artwork';
import {
  BrioPressable,
  BrioScreen,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import {
  BrioFonts,
  domainKeyForCategory,
  useBrioTheme,
} from '../theme';

const WORLD_CARD_WIDTH = 112;
const WORLD_CARD_GAP = 10;
const WORLD_SNAP_INTERVAL = WORLD_CARD_WIDTH + WORLD_CARD_GAP;
const MASTERY_DOT_COUNT = 5;

export default function BrioGamesScreen() {
  const t = useBrioTheme();
  const journal = useBrioJournal();
  const searchInputRef = useRef<TextInput>(null);

  const allGames = useMemo(() => getPlayableGames(), []);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const hasQuery = normalizedQuery.length > 0;

  const ratingByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of journal.data.ratings) {
      map.set(r.domain, Math.round(r.rating));
    }
    return map;
  }, [journal.data.ratings]);

  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const game of allGames) {
      map.set(game.primaryCategory, (map.get(game.primaryCategory) ?? 0) + 1);
    }
    return map;
  }, [allGames]);

  const recentCountByGame = useMemo(() => {
    const map = new Map<string, number>();
    for (const session of journal.data.recent) {
      map.set(session.gameId, (map.get(session.gameId) ?? 0) + 1);
    }
    return map;
  }, [journal.data.recent]);

  const selectedWorld: BrioWorldMeta | null = useMemo(
    () =>
      selectedCategory
        ? (BRIO_WORLDS.find((w) => w.category === selectedCategory) ?? null)
        : null,
    [selectedCategory],
  );

  const filteredGames = useMemo(() => {
    return allGames.filter((game) => {
      if (selectedCategory && game.primaryCategory !== selectedCategory) {
        return false;
      }
      if (!hasQuery) return true;
      const world = getBrioWorldByCategory(game.primaryCategory);
      const identity = getGameIdentity(game);
      const haystack = [
        game.name,
        game.primaryCategory,
        world.name,
        world.shortName,
        identity.verb,
        identity.interaction,
        game.description ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [allGames, hasQuery, normalizedQuery, selectedCategory]);

  const launchGame = useCallback((gameId: string) => {
    router.push(`/game/${gameId}?difficulty=normal&skipIntro=1` as Href);
  }, []);

  const openGameDetail = useCallback((gameId: string) => {
    router.push(`/game-detail/${gameId}` as Href);
  }, []);

  const handleRandomInDomain = useCallback(() => {
    const pool = selectedWorld
      ? allGames.filter((g) => g.primaryCategory === selectedWorld.category)
      : allGames;
    if (pool.length === 0) return;
    const lastPlayed = journal.data.recentGameIds[0];
    const candidates =
      pool.length > 1 && lastPlayed
        ? pool.filter((g) => g.id !== lastPlayed)
        : pool;
    const source = candidates.length > 0 ? candidates : pool;
    const picked = source[Math.floor(Math.random() * source.length)];
    if (picked) {
      launchGame(picked.id);
    }
  }, [allGames, journal.data.recentGameIds, launchGame, selectedWorld]);

  const handleLaunchCollection = useCallback(
    (collection: BrioCollection) => {
      const target =
        collection.gameIds
          .map((id) => getGameDefinition(id))
          .find((g): g is GameDefinition => Boolean(g)) ?? allGames[0];
      if (!target) return;
      launchGame(target.id);
    },
    [allGames, launchGame],
  );

  const clearFilters = useCallback(() => {
    setSelectedCategory(null);
    setQuery('');
    searchInputRef.current?.blur();
  }, []);

  const selectedSwatch = selectedWorld ? t.domains[selectedWorld.key] : null;
  const selectedRating = selectedWorld
    ? ratingByCategory.get(selectedWorld.category)
    : undefined;

  return (
    <BrioScreen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        {/* 1. Clean Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <Text
              style={[
                styles.headerTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Games
            </Text>
            <View
              style={[
                styles.countBadge,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Text
                style={[
                  styles.countBadgeText,
                  { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                ]}>
                {allGames.length}
              </Text>
            </View>
          </View>
          <ThemeSwitchPill />
        </View>

        {/* 2. Clean Hairline Search Input */}
        <View style={styles.searchSection}>
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: t.surface,
                borderColor: searchFocused ? t.primary : t.border,
              },
            ]}>
            <Search
              size={17}
              color={searchFocused ? t.primary : t.inkMuted}
              strokeWidth={2}
            />
            <TextInput
              ref={searchInputRef}
              testID="games-search-input"
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search exercises or skills…"
              placeholderTextColor={t.inkMuted}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="never"
              accessibilityLabel="Search exercises or skills"
              style={[
                styles.searchInput,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}
            />
            {hasQuery ? (
              <Pressable
                testID="games-search-clear"
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={8}
                onPress={() => setQuery('')}
                style={({ pressed }) => [
                  styles.clearSearchBtn,
                  { backgroundColor: t.surfaceAlt },
                  pressed && styles.pressedFade,
                ]}>
                <X size={13} color={t.inkSecondary} strokeWidth={2.2} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* 3. Calm 8-Domain Horizontal Filter Cards */}
        <View style={styles.sectionHeaderRow}>
          <Text
            style={[
              styles.sectionLabel,
              { color: t.inkMuted, fontFamily: BrioFonts.display },
            ]}>
            DOMAINS
          </Text>
          {selectedWorld ? (
            <BrioPressable
              testID="games-world-reset-all"
              accessibilityLabel="All domains"
              onPress={() => setSelectedCategory(null)}
              style={[
                styles.allResetChip,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <X size={12} color={t.inkSecondary} strokeWidth={2.2} />
              <Text
                style={[
                  styles.allResetText,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                All domains
              </Text>
            </BrioPressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={WORLD_SNAP_INTERVAL}
          decelerationRate="fast"
          snapToAlignment="start"
          contentContainerStyle={styles.worldsCarousel}>
          {BRIO_WORLDS.map((world) => {
            const swatch = t.domains[world.key];
            const isSelected = selectedCategory === world.category;
            const gameCount = countByCategory.get(world.category) ?? 0;
            const rating = ratingByCategory.get(world.category);

            return (
              <TactileCard
                key={world.key}
                testID={`world-card-${world.key}`}
                accessibilityLabel={`${world.name}, ${gameCount} ${gameCount === 1 ? 'game' : 'games'}${rating !== undefined ? `, rating ${rating.toLocaleString()}` : ''}`}
                padding={10}
                radius={14}
                backgroundColor={t.surface}
                borderColor={isSelected ? swatch.accent : t.border}
                onPress={() =>
                  setSelectedCategory((prev) =>
                    prev === world.category ? null : world.category,
                  )
                }
                style={[
                  styles.worldCard,
                  isSelected ? styles.worldCardSelected : null,
                ]}>
                <View
                  style={[
                    styles.worldArtFrame,
                    {
                      backgroundColor: swatch.soft,
                      borderColor: isSelected ? swatch.softBorder : t.border,
                    },
                  ]}>
                  <Image
                    source={world.art}
                    style={styles.coverImg}
                    resizeMode="cover"
                  />
                </View>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.worldTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {world.shortName}
                </Text>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.worldMetaText,
                    rating !== undefined
                      ? {
                          color: isSelected ? swatch.softText : t.inkSecondary,
                          fontFamily: BrioFonts.mono,
                        }
                      : {
                          color: t.inkMuted,
                          fontFamily: BrioFonts.sans,
                        },
                  ]}>
                  {rating !== undefined
                    ? rating.toLocaleString()
                    : `${gameCount} ${gameCount === 1 ? 'game' : 'games'}`}
                </Text>
              </TactileCard>
            );
          })}
        </ScrollView>

        {/* 4. World Spotlight (filtered) OR Curated Collections (unfiltered & no search) */}
        {selectedWorld && selectedSwatch ? (
          <View style={styles.spotlightSection}>
            <TactileCard
              testID={`world-spotlight-${selectedWorld.key}`}
              padding={14}
              radius={16}
              backgroundColor={t.surface}
              borderColor={t.border}>
              <View style={styles.spotlightRow}>
                <View
                  style={[
                    styles.spotlightArtFrame,
                    {
                      backgroundColor: selectedSwatch.soft,
                      borderColor: selectedSwatch.softBorder,
                    },
                  ]}>
                  <Image
                    source={selectedWorld.art}
                    style={styles.coverImg}
                    resizeMode="cover"
                  />
                </View>

                <View style={styles.spotlightBody}>
                  <View style={styles.spotlightTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.spotlightTitle,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {selectedWorld.name}
                    </Text>
                    {selectedRating !== undefined ? (
                      <View
                        style={[
                          styles.spotlightRatingBadge,
                          {
                            backgroundColor: selectedSwatch.soft,
                            borderColor: selectedSwatch.softBorder,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.spotlightRatingText,
                            {
                              color: selectedSwatch.softText,
                              fontFamily: BrioFonts.mono,
                            },
                          ]}>
                          {selectedRating.toLocaleString()}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Text
                    numberOfLines={2}
                    style={[
                      styles.spotlightTagline,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    {selectedWorld.tagline}
                  </Text>

                  <Pressable
                    testID="games-surprise-me-btn"
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityLabel={`Play random ${selectedWorld.name} exercise`}
                    onPress={handleRandomInDomain}
                    style={({ pressed }) => [
                      styles.randomBtn,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                      pressed && styles.pressedFade,
                    ]}>
                    <Shuffle size={13} color={t.inkSecondary} strokeWidth={2} />
                    <Text
                      style={[
                        styles.randomBtnText,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      Random
                    </Text>
                  </Pressable>
                </View>
              </View>
            </TactileCard>
          </View>
        ) : !hasQuery ? (
          <View style={styles.collectionsSection}>
            <View style={styles.sectionHeaderRow}>
              <Text
                style={[
                  styles.sectionLabel,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                COLLECTIONS
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.collectionsScroll}>
              {BRIO_COLLECTIONS.map((collection) => {
                const firstGame =
                  collection.gameIds
                    .map((id) => getGameDefinition(id))
                    .find((g): g is GameDefinition => Boolean(g)) ?? allGames[0];
                const collectionSubtitle = firstGame
                  ? `Quick start · ${firstGame.name}`
                  : collection.duration;

                return (
                  <TactileCard
                    key={collection.id}
                    testID={`collection-card-${collection.id}`}
                    accessibilityLabel={`${collection.title}, ${collectionSubtitle}`}
                    padding={11}
                    radius={14}
                    backgroundColor={t.surface}
                    borderColor={t.border}
                    onPress={() => handleLaunchCollection(collection)}
                    style={styles.collectionCard}>
                    <View style={styles.collectionRow}>
                      <View
                        style={[
                          styles.collectionArtFrame,
                          {
                            backgroundColor: t.surfaceAlt,
                            borderColor: t.border,
                          },
                        ]}>
                        <Image
                          source={collection.art}
                          style={styles.coverImg}
                          resizeMode="cover"
                        />
                      </View>

                      <View style={styles.collectionInfo}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.collectionTitle,
                            { color: t.ink, fontFamily: BrioFonts.display },
                          ]}>
                          {collection.title}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.collectionDuration,
                            { color: t.inkMuted, fontFamily: BrioFonts.sans },
                          ]}>
                          {collectionSubtitle}
                        </Text>
                      </View>

                      <ChevronRight
                        size={15}
                        color={t.inkMuted}
                        strokeWidth={2}
                      />
                    </View>
                  </TactileCard>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* 5. Playable Exercises — Split Non-Nested Editorial Rows */}
        <View style={[styles.sectionHeaderRow, styles.gamesListHeader]}>
          <Text
            style={[
              styles.sectionLabel,
              { color: t.inkMuted, fontFamily: BrioFonts.display },
            ]}>
            {selectedWorld
              ? `${selectedWorld.name.toUpperCase()} EXERCISES`
              : hasQuery
                ? 'MATCHING EXERCISES'
                : 'ALL EXERCISES'}
          </Text>
          <Text
            style={[
              styles.listCountLabel,
              { color: t.inkMuted, fontFamily: BrioFonts.mono },
            ]}>
            {filteredGames.length}
          </Text>
        </View>

        <View style={styles.gamesList}>
          {filteredGames.length === 0 ? (
            /* 6. Clean Empty State */
            <TactileCard
              testID="games-empty-state"
              padding={28}
              radius={16}
              style={styles.emptyCard}>
              <View
                style={[
                  styles.emptyArtFrame,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Image
                  source={BRIO_ART.pipFocus}
                  style={styles.coverImg}
                  resizeMode="cover"
                />
              </View>
              <Text
                style={[
                  styles.emptyTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                No matching exercises
              </Text>
              <View style={styles.emptyBtnWrap}>
                <TactileButton
                  testID="games-clear-filters-btn"
                  label="Clear filters"
                  compact
                  tone="surface"
                  onPress={clearFilters}
                />
              </View>
            </TactileCard>
          ) : (
            filteredGames.map((game) => {
              const world = getBrioWorldByCategory(game.primaryCategory);
              const domainKey = domainKeyForCategory(game.primaryCategory);
              const swatch = t.domains[domainKey];
              const identity = getGameIdentity(game);
              const lifetimeCount = journal.data.gameCounts?.[game.id];
              const playedSessions =
                typeof lifetimeCount === 'number'
                  ? lifetimeCount
                  : (recentCountByGame.get(game.id) ?? 0);
              const filledDots = Math.min(MASTERY_DOT_COUNT, playedSessions);

              return (
                <View
                  key={game.id}
                  testID={`game-card-${game.id}`}
                  style={[
                    styles.gameCard,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                      boxShadow: t.dark
                        ? 'none'
                        : '0 1px 4px rgba(15, 23, 42, 0.04)',
                    },
                  ]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${game.name}, ${world.name} · ${identity.verb}`}
                    onPress={() => openGameDetail(game.id)}
                    style={({ pressed }) => [
                      styles.gameDetailPressable,
                      pressed && styles.pressedFade,
                    ]}>
                    <View
                      style={[
                        styles.gameArtFrame,
                        {
                          backgroundColor: swatch.soft,
                          borderColor: swatch.softBorder,
                        },
                      ]}>
                      <Image
                        source={world.art}
                        style={styles.coverImg}
                        resizeMode="cover"
                      />
                    </View>

                    <View style={styles.gameTextCol}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.gameName,
                          { color: t.ink, fontFamily: BrioFonts.display },
                        ]}>
                        {game.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.gameSubtitle,
                          {
                            color: t.inkSecondary,
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {world.name} · {identity.verb}
                      </Text>
                      <View style={styles.masteryRow}>
                        {Array.from(
                          { length: MASTERY_DOT_COUNT },
                          (_, idx) => (
                            <View
                              key={idx}
                              style={[
                                styles.masteryDot,
                                {
                                  backgroundColor:
                                    idx < filledDots ? swatch.accent : t.track,
                                },
                              ]}
                            />
                          ),
                        )}
                      </View>
                    </View>
                  </Pressable>

                  <Pressable
                    testID={`game-play-${game.id}`}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityLabel={`Play ${game.name}`}
                    onPress={() => launchGame(game.id)}
                    style={({ pressed }) => [
                      styles.gamePlayBtn,
                      { backgroundColor: t.primarySoft },
                      pressed && styles.pressedFade,
                    ]}>
                    <Text
                      style={[
                        styles.gamePlayBtnText,
                        {
                          color: t.primarySoftText,
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      Play
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 36,
  },
  coverImg: {
    width: '100%',
    height: '100%',
  },
  pressedFade: {
    opacity: 0.72,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 14,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  countBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  searchSection: {
    paddingHorizontal: 20,
    marginBottom: 18,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '500',
    paddingVertical: 9,
  },
  clearSearchBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  allResetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  allResetText: {
    fontSize: 12,
    fontWeight: '600',
  },
  worldsCarousel: {
    paddingHorizontal: 20,
    gap: WORLD_CARD_GAP,
    paddingBottom: 4,
  },
  worldCard: {
    width: WORLD_CARD_WIDTH,
    alignItems: 'center',
  },
  worldCardSelected: {
    borderWidth: 1.5,
  },
  worldArtFrame: {
    width: 64,
    height: 64,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 8,
  },
  worldTitle: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.15,
    textAlign: 'center',
  },
  worldMetaText: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  spotlightSection: {
    paddingHorizontal: 20,
    marginTop: 14,
  },
  spotlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  spotlightArtFrame: {
    width: 68,
    height: 68,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  spotlightBody: {
    flex: 1,
    minWidth: 0,
  },
  spotlightTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  spotlightTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  spotlightRatingBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  spotlightRatingText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  spotlightTagline: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
    marginTop: 2,
  },
  randomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
  },
  randomBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  collectionsSection: {
    marginTop: 18,
  },
  collectionsScroll: {
    paddingHorizontal: 20,
    gap: 10,
    paddingBottom: 4,
  },
  collectionCard: {
    width: 268,
  },
  collectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  collectionArtFrame: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  collectionInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  collectionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  collectionDuration: {
    fontSize: 12,
    fontWeight: '500',
  },
  gamesListHeader: {
    marginTop: 22,
  },
  listCountLabel: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  gamesList: {
    paddingHorizontal: 20,
    gap: 10,
  },
  gameCard: {
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 12,
  },
  gameDetailPressable: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  gameArtFrame: {
    width: 50,
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  gameTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  gameName: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  gameSubtitle: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  masteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  masteryDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  gamePlayBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gamePlayBtnText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  emptyCard: {
    alignItems: 'center',
  },
  emptyArtFrame: {
    width: 60,
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
    marginTop: 14,
  },
  emptyBtnWrap: {
    marginTop: 16,
  },
});
