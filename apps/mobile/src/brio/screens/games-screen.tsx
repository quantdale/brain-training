/**
 * BRIO — Games Arcade Screen.
 *
 * Consumer-crafted arcade catalog showcasing all 8 Cognitive Worlds and all
 * playable games with tactile keycap controls, 3D domain dioramas, curated
 * Quick-Play collections, live SQLite ratings & 5-dot mastery strips, and
 * 1-tap Brio Blitz entry. Supports Daylight Studio (Light) & Midnight Arcade (Dark).
 */
import { router, type Href } from 'expo-router';
import {
  ArrowRight,
  Clock,
  Play,
  Search,
  Shuffle,
  Sparkles,
  X,
  Zap,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Image,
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
  FloatingBob,
  PipCompanion,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import {
  BrioFonts,
  domainKeyForCategory,
  hexAlpha,
  useBrioTheme,
} from '../theme';

const WORLD_CARD_WIDTH = 146;
const WORLD_CARD_GAP = 12;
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

  const sessionCountByGame = useMemo(() => {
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

  const openBlitz = useCallback(() => {
    router.push('/(tabs)/flow' as Href);
  }, []);

  const handleSurpriseMe = useCallback(() => {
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
                styles.countPill,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.38 : 0.2),
                },
              ]}>
              <Text
                style={[
                  styles.countPillText,
                  { color: t.primarySoftText, fontFamily: BrioFonts.mono },
                ]}>
                {allGames.length} games
              </Text>
            </View>
          </View>
          <ThemeSwitchPill />
        </View>

        {/* 2. Tactile Search Bar */}
        <View style={styles.searchSection}>
          <View
            style={[
              styles.searchBar,
              {
                backgroundColor: t.surface,
                borderColor: searchFocused ? t.primary : t.border,
                borderBottomColor: searchFocused ? t.primaryLip : t.cardLip,
              },
            ]}>
            <Search
              size={18}
              color={searchFocused ? t.primary : t.inkMuted}
              strokeWidth={2.4}
            />
            <TextInput
              ref={searchInputRef}
              testID="games-search-input"
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="Search games or skills…"
              placeholderTextColor={t.inkMuted}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="never"
              accessibilityLabel="Search games or skills"
              style={[
                styles.searchInput,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}
            />
            {hasQuery ? (
              <BrioPressable
                testID="games-search-clear"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                style={[
                  styles.clearSearchBtn,
                  { backgroundColor: t.surfaceAlt },
                ]}>
                <X size={14} color={t.inkSecondary} strokeWidth={2.6} />
              </BrioPressable>
            ) : null}
          </View>
        </View>

        {/* 3. 8 Illustrated 3D Domain World Cards */}
        <View style={styles.sectionHeaderRow}>
          <Text
            style={[
              styles.sectionLabel,
              { color: t.inkMuted, fontFamily: BrioFonts.display },
            ]}>
            WORLDS
          </Text>
          {selectedWorld ? (
            <BrioPressable
              testID="games-world-reset-all"
              accessibilityLabel="Show all worlds"
              onPress={() => setSelectedCategory(null)}
              style={[
                styles.allResetPill,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.48 : 0.28),
                },
              ]}>
              <X size={12} color={t.primarySoftText} strokeWidth={2.8} />
              <Text
                style={[
                  styles.allResetText,
                  { color: t.primarySoftText, fontFamily: BrioFonts.display },
                ]}>
                All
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
            const cardBg = t.dark ? world.darkBg : world.pastelBg;

            return (
              <TactileCard
                key={world.key}
                testID={`world-card-${world.key}`}
                accessibilityLabel={`${world.name}, ${gameCount} games${rating !== undefined ? `, rating ${rating}` : ''}`}
                padding={12}
                radius={22}
                backgroundColor={cardBg}
                borderColor={isSelected ? swatch.accent : swatch.softBorder}
                lipColor={
                  isSelected
                    ? swatch.lip
                    : t.dark
                      ? hexAlpha(swatch.accent, 0.34)
                      : swatch.softBorder
                }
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
                      borderColor: isSelected
                        ? swatch.accent
                        : hexAlpha(swatch.accent, t.dark ? 0.4 : 0.24),
                      backgroundColor: t.dark
                        ? hexAlpha(swatch.accent, 0.14)
                        : '#FFFFFF',
                    },
                  ]}>
                  <Image
                    source={world.art}
                    style={styles.worldArtImg}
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

                <View style={styles.worldMetaRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.worldCountText,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    {gameCount} {gameCount === 1 ? 'game' : 'games'}
                  </Text>
                  {rating !== undefined ? (
                    <View
                      style={[
                        styles.worldRatingBadge,
                        {
                          backgroundColor: isSelected
                            ? swatch.accent
                            : t.dark
                              ? hexAlpha(swatch.accent, 0.22)
                              : '#FFFFFF',
                          borderColor: isSelected
                            ? swatch.accent
                            : swatch.softBorder,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.worldRatingText,
                          {
                            color: isSelected
                              ? swatch.onAccent
                              : swatch.softText,
                            fontFamily: BrioFonts.mono,
                          },
                        ]}>
                        {rating}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </TactileCard>
            );
          })}
        </ScrollView>

        {/* 4. World Spotlight Banner (selected) OR Quick-Play Collections (unfiltered) */}
        {selectedWorld && selectedSwatch ? (
          <View style={styles.spotlightSection}>
            <TactileCard
              testID={`world-spotlight-${selectedWorld.key}`}
              padding={16}
              radius={24}
              backgroundColor={
                t.dark ? selectedWorld.darkBg : selectedWorld.pastelBg
              }
              borderColor={selectedSwatch.accent}
              lipColor={selectedSwatch.lip}>
              <View style={styles.spotlightRow}>
                <FloatingBob amplitude={2.5} duration={2900}>
                  <View
                    style={[
                      styles.spotlightArtFrame,
                      {
                        borderColor: hexAlpha(
                          selectedSwatch.accent,
                          t.dark ? 0.55 : 0.35,
                        ),
                        backgroundColor: t.dark
                          ? hexAlpha(selectedSwatch.accent, 0.16)
                          : '#FFFFFF',
                      },
                    ]}>
                    <Image
                      source={selectedWorld.art}
                      style={styles.spotlightArtImg}
                      resizeMode="cover"
                    />
                  </View>
                </FloatingBob>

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
                          styles.spotlightRatingPill,
                          {
                            backgroundColor: t.dark
                              ? hexAlpha(selectedSwatch.accent, 0.22)
                              : '#FFFFFF',
                            borderColor: selectedSwatch.softBorder,
                          },
                        ]}>
                        <Sparkles
                          size={11}
                          color={selectedSwatch.softText}
                          strokeWidth={2.4}
                        />
                        <Text
                          style={[
                            styles.spotlightRatingText,
                            {
                              color: selectedSwatch.softText,
                              fontFamily: BrioFonts.mono,
                            },
                          ]}>
                          {selectedRating}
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

                  <View style={styles.spotlightActionWrap}>
                    <TactileButton
                      testID="games-surprise-me-btn"
                      label="Surprise Me"
                      compact
                      tone="custom"
                      fillColor={selectedSwatch.accent}
                      lipColor={selectedSwatch.lip}
                      inkColor={selectedSwatch.onAccent}
                      leftIcon={
                        <Shuffle
                          size={14}
                          color={selectedSwatch.onAccent}
                          strokeWidth={2.5}
                        />
                      }
                      onPress={handleSurpriseMe}
                    />
                  </View>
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
                QUICK-PLAY COLLECTIONS
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.collectionsScroll}>
              {BRIO_COLLECTIONS.map((collection) => {
                const bg = t.dark ? collection.darkBg : collection.pastelBg;
                const border = hexAlpha(
                  collection.accent,
                  t.dark ? 0.45 : 0.28,
                );
                const lip = t.dark
                  ? hexAlpha(collection.lip, 0.72)
                  : hexAlpha(collection.accent, 0.34);

                return (
                  <TactileCard
                    key={collection.id}
                    testID={`collection-card-${collection.id}`}
                    accessibilityLabel={`Play ${collection.title}, ${collection.duration}`}
                    padding={13}
                    radius={20}
                    backgroundColor={bg}
                    borderColor={border}
                    lipColor={lip}
                    onPress={() => handleLaunchCollection(collection)}
                    style={styles.collectionCard}>
                    <View style={styles.collectionRow}>
                      <View
                        style={[
                          styles.collectionArtFrame,
                          {
                            borderColor: hexAlpha(collection.accent, 0.38),
                            backgroundColor: t.dark
                              ? hexAlpha(collection.accent, 0.14)
                              : '#FFFFFF',
                          },
                        ]}>
                        <Image
                          source={collection.art}
                          style={styles.collectionArtImg}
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
                        <View
                          style={[
                            styles.collectionDurationPill,
                            {
                              backgroundColor: t.dark
                                ? hexAlpha(collection.accent, 0.2)
                                : '#FFFFFF',
                              borderColor: hexAlpha(collection.accent, 0.32),
                            },
                          ]}>
                          <Clock
                            size={11}
                            color={
                              t.dark ? '#F5F7FF' : collection.lip
                            }
                            strokeWidth={2.5}
                          />
                          <Text
                            style={[
                              styles.collectionDurationText,
                              {
                                color: t.dark ? '#F5F7FF' : collection.lip,
                                fontFamily: BrioFonts.mono,
                              },
                            ]}>
                            {collection.duration}
                          </Text>
                        </View>
                      </View>

                      <View
                        style={[
                          styles.collectionPlayCircle,
                          {
                            backgroundColor: collection.accent,
                            borderBottomColor: collection.lip,
                          },
                        ]}>
                        <Play
                          size={13}
                          color="#FFFFFF"
                          fill="#FFFFFF"
                          strokeWidth={2}
                        />
                      </View>
                    </View>
                  </TactileCard>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* 5. All 35 Playable Games — Tactile Arcade List */}
        <View style={[styles.sectionHeaderRow, styles.gamesListHeader]}>
          <Text
            style={[
              styles.sectionLabel,
              { color: t.inkMuted, fontFamily: BrioFonts.display },
            ]}>
            {selectedWorld
              ? `${selectedWorld.name.toUpperCase()} GAMES`
              : hasQuery
                ? 'MATCHES'
                : 'ALL GAMES'}
          </Text>
          <Text
            style={[
              styles.listCountLabel,
              { color: t.inkSecondary, fontFamily: BrioFonts.mono },
            ]}>
            {filteredGames.length}
          </Text>
        </View>

        <View style={styles.gamesList}>
          {filteredGames.length === 0 ? (
            <TactileCard
              testID="games-empty-state"
              padding={24}
              radius={24}
              style={styles.emptyCard}>
              <PipCompanion mood="focus" size={76} />
              <Text
                style={[
                  styles.emptyTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                No games match that
              </Text>
              <View style={styles.emptyBtnWrap}>
                <TactileButton
                  testID="games-clear-filters-btn"
                  label="Clear filters"
                  compact
                  tone="primary"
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
              const playedSessions = sessionCountByGame.get(game.id) ?? 0;
              const filledDots = Math.min(MASTERY_DOT_COUNT, playedSessions);

              return (
                <TactileCard
                  key={game.id}
                  testID={`game-card-${game.id}`}
                  accessibilityLabel={`${game.name}, ${world.shortName} ${identity.verb}`}
                  padding={14}
                  radius={20}
                  onPress={() => openGameDetail(game.id)}>
                  <View style={styles.gameRow}>
                    <View
                      style={[
                        styles.gameArtFrame,
                        {
                          backgroundColor: t.dark
                            ? world.darkBg
                            : world.pastelBg,
                          borderColor: swatch.softBorder,
                        },
                      ]}>
                      <Image
                        source={world.art}
                        style={styles.gameArtImg}
                        resizeMode="cover"
                      />
                    </View>

                    <View style={styles.gameCenter}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.gameName,
                          { color: t.ink, fontFamily: BrioFonts.display },
                        ]}>
                        {game.name}
                      </Text>

                      <View
                        style={[
                          styles.domainVerbPill,
                          {
                            backgroundColor: swatch.soft,
                            borderColor: swatch.softBorder,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.domainVerbText,
                            {
                              color: swatch.softText,
                              fontFamily: BrioFonts.sans,
                            },
                          ]}>
                          {world.shortName} · {identity.verb}
                        </Text>
                      </View>

                      <View
                        accessible
                        accessibilityLabel={`${filledDots} of ${MASTERY_DOT_COUNT} mastery`}
                        style={styles.masteryRow}>
                        {Array.from({ length: MASTERY_DOT_COUNT }, (_, idx) => {
                          const active = idx < filledDots;
                          return (
                            <View
                              key={idx}
                              style={[
                                styles.masteryDot,
                                {
                                  backgroundColor: active
                                    ? swatch.accent
                                    : t.dark
                                      ? hexAlpha(swatch.accent, 0.2)
                                      : t.track,
                                },
                              ]}
                            />
                          );
                        })}
                      </View>
                    </View>

                    <TactileButton
                      testID={`game-play-${game.id}`}
                      label="Play"
                      compact
                      tone="custom"
                      fillColor={swatch.accent}
                      lipColor={swatch.lip}
                      inkColor={swatch.onAccent}
                      accessibilityLabel={`Play ${game.name}`}
                      onPress={() => launchGame(game.id)}
                      style={styles.gamePlayBtn}
                    />
                  </View>
                </TactileCard>
              );
            })
          )}
        </View>

        {/* 6. Bottom Blitz Banner */}
        <View style={styles.blitzSection}>
          <TactileCard
            testID="games-blitz-banner"
            accessibilityLabel="Try 60s Brio Blitz"
            padding={14}
            radius={22}
            backgroundColor="#191D3A"
            borderColor="#36407A"
            lipColor="#0B0E22"
            onPress={openBlitz}>
            <View style={styles.blitzRow}>
              <View style={styles.blitzArtFrame}>
                <Image
                  source={BRIO_ART.heroBlitzArena}
                  style={styles.blitzArtImg}
                  resizeMode="cover"
                />
              </View>

              <View style={styles.blitzCopy}>
                <View style={styles.blitzEyebrowRow}>
                  <Zap
                    size={12}
                    color="#FFB020"
                    fill="#FFB020"
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      styles.blitzEyebrow,
                      { fontFamily: BrioFonts.display },
                    ]}>
                    BRIO BLITZ
                  </Text>
                  {journal.data.blitzBest > 0 ? (
                    <View style={styles.blitzBestPill}>
                      <Text
                        style={[
                          styles.blitzBestText,
                          { fontFamily: BrioFonts.mono },
                        ]}>
                        Best {journal.data.blitzBest.toLocaleString()}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.blitzTitle,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  Try 60s Brio Blitz
                </Text>
              </View>

              <View style={styles.blitzArrowPill}>
                <ArrowRight size={17} color="#1A1204" strokeWidth={2.8} />
              </View>
            </View>
          </TactileCard>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 36,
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
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.7,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  countPillText: {
    fontSize: 12,
    fontWeight: '800',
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
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 10,
  },
  clearSearchBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  allResetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  allResetText: {
    fontSize: 12,
    fontWeight: '800',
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
    borderWidth: 2.5,
  },
  worldArtFrame: {
    width: 76,
    height: 76,
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
    marginBottom: 10,
  },
  worldArtImg: {
    width: '100%',
    height: '100%',
  },
  worldTitle: {
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: -0.25,
    textAlign: 'center',
  },
  worldMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 4,
  },
  worldCountText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  worldRatingBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  worldRatingText: {
    fontSize: 10.5,
    fontWeight: '800',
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
    width: 84,
    height: 84,
    borderRadius: 20,
    borderWidth: 2,
    overflow: 'hidden',
  },
  spotlightArtImg: {
    width: '100%',
    height: '100%',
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
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.4,
    flexShrink: 1,
  },
  spotlightRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  spotlightRatingText: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  spotlightTagline: {
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 3,
  },
  spotlightActionWrap: {
    alignSelf: 'flex-start',
    marginTop: 12,
  },
  collectionsSection: {
    marginTop: 16,
  },
  collectionsScroll: {
    paddingHorizontal: 20,
    gap: 12,
    paddingBottom: 4,
  },
  collectionCard: {
    width: 232,
  },
  collectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  collectionArtFrame: {
    width: 56,
    height: 56,
    borderRadius: 15,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  collectionArtImg: {
    width: '100%',
    height: '100%',
  },
  collectionInfo: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  collectionTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  collectionDurationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  collectionDurationText: {
    fontSize: 11,
    fontWeight: '800',
  },
  collectionPlayCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gamesListHeader: {
    marginTop: 20,
  },
  listCountLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  gamesList: {
    paddingHorizontal: 20,
    gap: 10,
  },
  gameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  gameArtFrame: {
    width: 54,
    height: 54,
    borderRadius: 15,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  gameArtImg: {
    width: '100%',
    height: '100%',
  },
  gameCenter: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  gameName: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: -0.25,
  },
  domainVerbPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  domainVerbText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  masteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  masteryDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  gamePlayBtn: {
    minWidth: 74,
  },
  emptyCard: {
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
    marginTop: 14,
  },
  emptyBtnWrap: {
    marginTop: 16,
  },
  blitzSection: {
    paddingHorizontal: 20,
    marginTop: 22,
  },
  blitzRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  blitzArtFrame: {
    width: 58,
    height: 58,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 176, 32, 0.45)',
    overflow: 'hidden',
    backgroundColor: '#252B57',
  },
  blitzArtImg: {
    width: '100%',
    height: '100%',
  },
  blitzCopy: {
    flex: 1,
    minWidth: 0,
  },
  blitzEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  blitzEyebrow: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 1,
    color: '#FFB020',
  },
  blitzBestPill: {
    marginLeft: 4,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 176, 32, 0.18)',
  },
  blitzBestText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FDE68A',
    fontVariant: ['tabular-nums'],
  },
  blitzTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    letterSpacing: -0.3,
    color: '#F8FAFF',
    marginTop: 3,
  },
  blitzArrowPill: {
    width: 38,
    height: 38,
    borderRadius: 14,
    backgroundColor: '#FFB020',
    borderBottomWidth: 3,
    borderBottomColor: '#C47700',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
