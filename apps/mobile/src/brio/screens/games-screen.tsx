/**
 * Brain Training — Mind Atlas & 35-Game World Library.
 *
 * Monument Valley × Two Dots (Owen Davey) craft:
 *  - Living painted world backdrop subtly tinted by the selected realm's
 *    jewel-gouache accent.
 *  - 8 full-bleed Illustrated Realm Portal Cards + tactile "All Realms" pill.
 *  - Curated Quest Pack travel-poster tickets with honest "Starts with <Game>"
 *    subtitles and duration gems.
 *  - All 35 playable games as sculpted translucent frosted cartridges with
 *    58×58 painted biome dioramas, gleaming star/gem mastery pips, and
 *    non-nested sibling physical 3D Play keys.
 */
import { router, type Href } from 'expo-router';
import {
  ChevronRight,
  Clock,
  Compass,
  Search,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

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
  hexAlpha,
  useBrioTheme,
} from '../theme';

const REALM_CARD_WIDTH = 138;
const REALM_CARD_HEIGHT = 172;
const REALM_CARD_GAP = 12;
const REALM_SNAP_INTERVAL = REALM_CARD_WIDTH + REALM_CARD_GAP;
const QUEST_TICKET_WIDTH = 276;
const QUEST_TICKET_GAP = 12;
const MASTERY_PIP_COUNT = 5;

const DISPLAY_WEIGHT = Platform.OS === 'web' ? '400' : '700';
const SEMIBOLD_WEIGHT = Platform.OS === 'web' ? '400' : '600';

function MasteryStarPip({
  filled,
  fillColor,
  emptyColor,
}: {
  filled: boolean;
  fillColor: string;
  emptyColor: string;
}) {
  return (
    <Svg width={13} height={13} viewBox="0 0 16 16">
      <Path
        d="M8 1.2 L9.9 6.1 L14.8 8 L9.9 9.9 L8 14.8 L6.1 9.9 L1.2 8 L6.1 6.1 Z"
        fill={filled ? fillColor : emptyColor}
      />
      {filled ? (
        <Path
          d="M8 4.4 L8.9 7.1 L11.6 8 L8.9 8.9 L8 11.6 L7.1 8.9 L4.4 8 L7.1 7.1 Z"
          fill="rgba(255, 255, 255, 0.58)"
        />
      ) : null}
    </Svg>
  );
}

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
        world.realmTitle,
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
  const allRealmsSelected = selectedCategory === null;

  return (
    <BrioScreen scene="world" tintColor={selectedWorld?.accent}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.contentColumn}>
          {/* 1. Worlds Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleCol}>
              <Text
                style={[
                  styles.headerTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Worlds
              </Text>
              <Text
                style={[
                  styles.headerSubtitle,
                  { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
                ]}>
                {BRIO_WORLDS.length} realms · {allGames.length} games
              </Text>
            </View>
            <ThemeSwitchPill />
          </View>

          {/* 2. Frosted Search Bar + Playful 3D "Surprise Me" Compass */}
          <View style={styles.controlsRow}>
            <View
              style={[
                styles.searchBar,
                {
                  backgroundColor: t.cardGlassStrong,
                  borderColor: searchFocused
                    ? (selectedWorld?.accent ?? t.primary)
                    : t.border,
                  borderBottomColor: searchFocused
                    ? (selectedWorld?.lip ?? t.primaryLip)
                    : t.cardLip,
                  boxShadow: t.dark
                    ? '0 6px 16px rgba(4, 7, 22, 0.34)'
                    : '0 4px 14px rgba(56, 40, 24, 0.08)',
                },
              ]}>
              <Search
                size={16}
                color={
                  searchFocused
                    ? (selectedWorld?.accent ?? t.primary)
                    : t.inkMuted
                }
                strokeWidth={2.2}
              />
              <TextInput
                ref={searchInputRef}
                testID="games-search-input"
                value={query}
                onChangeText={setQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                placeholder="Search games or realms…"
                placeholderTextColor={t.inkMuted}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                clearButtonMode="never"
                accessibilityLabel="Search games or realms"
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
                  <X size={13} color={t.inkSecondary} strokeWidth={2.3} />
                </Pressable>
              ) : null}
            </View>

            <TactileButton
              testID="games-surprise-me-btn"
              compact
              tone={selectedWorld ? 'custom' : 'primary'}
              fillColor={selectedWorld?.accent}
              lipColor={selectedWorld?.lip}
              inkColor="#FFFFFF"
              label="Surprise Me"
              leftIcon={<Compass size={15} color="#FFFFFF" strokeWidth={2.3} />}
              accessibilityLabel={
                selectedWorld
                  ? `Surprise me with a random ${selectedWorld.realmTitle} game`
                  : 'Surprise me with a random game'
              }
              onPress={handleRandomInDomain}
              style={styles.surpriseBtn}
            />
          </View>

          {/* 3. 8 Illustrated Realm Portal Cards + "All Realms" Tactile Portal Pill */}
          <View style={styles.sectionHeaderRow}>
            <Text
              style={[
                styles.sectionLabel,
                { color: t.inkSecondary, fontFamily: BrioFonts.display },
              ]}>
              REALM PORTALS
            </Text>

            <BrioPressable
              testID="games-world-reset-all"
              accessibilityLabel="All Realms"
              onPress={() => setSelectedCategory(null)}
              style={[
                styles.allRealmsPill,
                allRealmsSelected
                  ? {
                      backgroundColor: t.primary,
                      borderColor: 'rgba(255, 255, 255, 0.28)',
                      borderBottomColor: t.primaryLip,
                      boxShadow: t.dark
                        ? '0 4px 14px rgba(230, 94, 71, 0.34)'
                        : '0 4px 12px rgba(222, 84, 62, 0.26)',
                    }
                  : {
                      backgroundColor: t.cardGlassStrong,
                      borderColor: t.border,
                      borderBottomColor: t.cardLip,
                    },
              ]}>
              <Sparkles
                size={12}
                color={allRealmsSelected ? '#FFFFFF' : t.inkSecondary}
                strokeWidth={2.3}
              />
              <Text
                style={[
                  styles.allRealmsText,
                  {
                    color: allRealmsSelected ? '#FFFFFF' : t.ink,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                All Realms
              </Text>
            </BrioPressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={REALM_SNAP_INTERVAL}
            decelerationRate="fast"
            snapToAlignment="start"
            contentContainerStyle={styles.worldsCarousel}>
            {BRIO_WORLDS.map((world) => {
              const isSelected = selectedCategory === world.category;
              const gameCount = countByCategory.get(world.category) ?? 0;
              const rating = ratingByCategory.get(world.category);
              const activeBorderColor = t.dark ? world.glowHex : world.accent;

              return (
                <View
                  key={world.key}
                  style={isSelected ? styles.realmCardElevated : undefined}>
                  <BrioPressable
                    testID={`world-card-${world.key}`}
                    accessibilityLabel={`${world.realmTitle}, ${world.name}, ${gameCount} ${gameCount === 1 ? 'game' : 'games'}${rating !== undefined ? `, rating ${rating.toLocaleString()}` : ''}`}
                    onPress={() =>
                      setSelectedCategory((prev) =>
                        prev === world.category ? null : world.category,
                      )
                    }
                    style={[
                      styles.realmPortalCard,
                      isSelected
                        ? {
                            borderWidth: 2.5,
                            borderColor: activeBorderColor,
                            boxShadow: `0 12px 24px ${hexAlpha(world.accent, t.dark ? 0.5 : 0.34)}, 0 0 0 2px ${hexAlpha(world.glowHex, t.dark ? 0.36 : 0.24)}`,
                          }
                        : {
                            borderWidth: 1.5,
                            borderColor: t.dark
                              ? 'rgba(205, 226, 255, 0.24)'
                              : 'rgba(255, 255, 255, 0.78)',
                            borderBottomWidth: 3,
                            borderBottomColor: t.dark
                              ? 'rgba(6, 10, 26, 0.92)'
                              : hexAlpha(world.lip, 0.48),
                            boxShadow: t.dark
                              ? '0 8px 20px rgba(4, 7, 22, 0.46)'
                              : '0 6px 16px rgba(45, 32, 18, 0.14)',
                          },
                    ]}>
                    {/* Full-bleed Monument Valley Realm Painting */}
                    <Image
                      source={world.art}
                      style={styles.realmFullBleedImg}
                      resizeMode="cover"
                    />

                    {/* Top floating realm count badge + active beacon */}
                    <View style={styles.realmTopRow}>
                      {isSelected ? (
                        <View
                          style={[
                            styles.realmActiveBeacon,
                            {
                              backgroundColor: world.glowHex,
                              boxShadow: `0 0 10px ${world.glowHex}`,
                            },
                          ]}
                        />
                      ) : (
                        <View />
                      )}
                      <View
                        style={[
                          styles.realmCountBadge,
                          {
                            backgroundColor: isSelected
                              ? hexAlpha(world.accent, 0.92)
                              : 'rgba(13, 18, 38, 0.72)',
                            borderColor: isSelected
                              ? 'rgba(255, 255, 255, 0.45)'
                              : hexAlpha(world.glowHex, 0.42),
                          },
                        ]}>
                        <Text
                          style={[
                            styles.realmCountText,
                            { fontFamily: BrioFonts.monoBold },
                          ]}>
                          {gameCount} {gameCount === 1 ? 'game' : 'games'}
                        </Text>
                      </View>
                    </View>

                    {/* Sculpted Bottom Label Scrim */}
                    <View style={styles.realmScrimWrap}>
                      <View
                        style={[
                          styles.realmScrimMist,
                          { backgroundColor: hexAlpha(world.darkBg, 0.34) },
                        ]}
                      />
                      <View
                        style={[
                          styles.realmScrimBody,
                          {
                            backgroundColor: hexAlpha(world.darkBg, 0.88),
                            borderTopColor: hexAlpha(
                              world.glowHex,
                              isSelected ? 0.56 : 0.24,
                            ),
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.realmCategoryTag,
                            {
                              color: world.glowHex,
                              fontFamily: BrioFonts.display,
                            },
                          ]}>
                          {world.name.toUpperCase()}
                        </Text>
                        <Text
                          numberOfLines={2}
                          style={[
                            styles.realmTitleText,
                            { fontFamily: BrioFonts.display },
                          ]}>
                          {world.realmTitle}
                        </Text>
                      </View>
                    </View>
                  </BrioPressable>
                </View>
              );
            })}
          </ScrollView>

          {/* 4. Selected Realm Spotlight OR Curated Quest Packs */}
          {selectedWorld && selectedSwatch ? (
            <View style={styles.spotlightSection}>
              <TactileCard
                testID={`world-spotlight-${selectedWorld.key}`}
                padding={14}
                radius={20}
                backgroundColor={t.cardGlassStrong}
                borderColor={
                  t.dark
                    ? hexAlpha(selectedWorld.glowHex, 0.42)
                    : hexAlpha(selectedWorld.accent, 0.36)
                }
                lipColor={
                  t.dark
                    ? 'rgba(6, 10, 26, 0.92)'
                    : hexAlpha(selectedWorld.lip, 0.45)
                }>
                <View style={styles.spotlightRow}>
                  <View
                    style={[
                      styles.spotlightArtFrame,
                      {
                        borderColor: t.dark
                          ? hexAlpha(selectedWorld.glowHex, 0.65)
                          : hexAlpha(selectedWorld.accent, 0.55),
                        boxShadow: `0 4px 12px ${hexAlpha(selectedWorld.accent, 0.26)}`,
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
                        {selectedWorld.realmTitle}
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
                                fontFamily: BrioFonts.monoBold,
                              },
                            ]}>
                            {selectedRating.toLocaleString()}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.spotlightCategory,
                        {
                          color: selectedSwatch.softText,
                          fontFamily: BrioFonts.semibold,
                        },
                      ]}>
                      {selectedWorld.name} · {filteredGames.length}{' '}
                      {filteredGames.length === 1 ? 'game' : 'games'}
                    </Text>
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
                    { color: t.inkSecondary, fontFamily: BrioFonts.display },
                  ]}>
                  CURATED QUEST PACKS
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                snapToInterval={QUEST_TICKET_WIDTH + QUEST_TICKET_GAP}
                snapToAlignment="start"
                contentContainerStyle={styles.collectionsScroll}>
                {BRIO_COLLECTIONS.map((collection) => {
                  const firstGame =
                    collection.gameIds
                      .map((id) => getGameDefinition(id))
                      .find((g): g is GameDefinition => Boolean(g)) ??
                    allGames[0];
                  const startsWithLabel = firstGame
                    ? `Starts with ${firstGame.name}`
                    : collection.subtitle;

                  return (
                    <TactileCard
                      key={collection.id}
                      testID={`collection-card-${collection.id}`}
                      accessibilityLabel={`${collection.title}, ${collection.duration}, ${startsWithLabel}`}
                      padding={0}
                      radius={20}
                      backgroundColor={t.cardGlassStrong}
                      borderColor={
                        t.dark
                          ? hexAlpha(collection.accent, 0.44)
                          : hexAlpha(collection.accent, 0.34)
                      }
                      lipColor={
                        t.dark
                          ? 'rgba(6, 10, 26, 0.92)'
                          : hexAlpha(collection.lip, 0.46)
                      }
                      onPress={() => handleLaunchCollection(collection)}
                      style={styles.questTicket}>
                      {/* Owen Davey Travel-Poster Painted Banner */}
                      <View style={styles.questBannerWrap}>
                        <Image
                          source={collection.art}
                          style={styles.realmFullBleedImg}
                          resizeMode="cover"
                        />
                        <View
                          style={[
                            styles.questBannerScrim,
                            {
                              backgroundColor: hexAlpha(collection.darkBg, 0.24),
                            },
                          ]}
                        />
                        <View style={styles.questBannerTopRow}>
                          <View
                            style={[
                              styles.questCountStamp,
                              {
                                backgroundColor: 'rgba(13, 18, 38, 0.72)',
                                borderColor: 'rgba(255, 255, 255, 0.26)',
                              },
                            ]}>
                            <Text
                              style={[
                                styles.questStampText,
                                { fontFamily: BrioFonts.monoBold },
                              ]}>
                              {collection.gameIds.length} GAMES
                            </Text>
                          </View>

                          {/* Duration Gem */}
                          <View
                            style={[
                              styles.questDurationGem,
                              {
                                backgroundColor: collection.accent,
                                borderColor: 'rgba(255, 255, 255, 0.36)',
                                borderBottomColor: collection.lip,
                              },
                            ]}>
                            <Clock
                              size={11}
                              color="#FFFFFF"
                              strokeWidth={2.4}
                            />
                            <Text
                              style={[
                                styles.questDurationText,
                                { fontFamily: BrioFonts.monoBold },
                              ]}>
                              {collection.duration}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {/* Sculpted Ticket Stub Divider */}
                      <View
                        style={[
                          styles.questPerforation,
                          {
                            borderBottomColor: t.dark
                              ? hexAlpha(collection.accent, 0.32)
                              : hexAlpha(collection.accent, 0.24),
                          },
                        ]}
                      />

                      {/* Ticket Footer with Honest Non-Truncated "Starts with <Game>" */}
                      <View style={styles.questTicketBody}>
                        <View style={styles.questTextCol}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.questTitle,
                              { color: t.ink, fontFamily: BrioFonts.display },
                            ]}>
                            {collection.title}
                          </Text>
                          <Text
                            style={[
                              styles.questStartsWith,
                              {
                                color: t.inkSecondary,
                                fontFamily: BrioFonts.semibold,
                              },
                            ]}>
                            {startsWithLabel}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.questArrowMedallion,
                            {
                              backgroundColor: hexAlpha(
                                collection.accent,
                                t.dark ? 0.24 : 0.14,
                              ),
                              borderColor: hexAlpha(
                                collection.accent,
                                t.dark ? 0.45 : 0.32,
                              ),
                            },
                          ]}>
                          <ChevronRight
                            size={15}
                            color={t.dark ? '#FFFFFF' : collection.accent}
                            strokeWidth={2.5}
                          />
                        </View>
                      </View>
                    </TactileCard>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {/* 5. Sculpted Game Cartridges (All 35 Games) */}
          <View style={[styles.sectionHeaderRow, styles.gamesListHeader]}>
            <Text
              style={[
                styles.sectionLabel,
                { color: t.inkSecondary, fontFamily: BrioFonts.display },
              ]}>
              {selectedWorld
                ? `${selectedWorld.realmTitle.toUpperCase()} GAMES`
                : hasQuery
                  ? 'MATCHING GAMES'
                  : 'GAME CARTRIDGES'}
            </Text>
            <View
              style={[
                styles.listCountPill,
                {
                  backgroundColor: t.cardGlassStrong,
                  borderColor: t.border,
                },
              ]}>
              <Text
                style={[
                  styles.listCountLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.monoBold },
                ]}>
                {filteredGames.length}
              </Text>
            </View>
          </View>

          <View style={styles.gamesList}>
            {filteredGames.length === 0 ? (
              /* 6. Clean Empty State */
              <TactileCard
                testID="games-empty-state"
                padding={28}
                radius={20}
                backgroundColor={t.cardGlassStrong}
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
                  No matching games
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
                const filledPips = Math.min(MASTERY_PIP_COUNT, playedSessions);

                return (
                  <View
                    key={game.id}
                    testID={`game-card-${game.id}`}
                    style={[
                      styles.gameCartridge,
                      {
                        backgroundColor: t.cardGlass,
                        borderColor: t.border,
                        borderBottomColor: t.cardLip,
                        boxShadow: t.dark
                          ? '0 8px 22px rgba(4, 7, 22, 0.34)'
                          : '0 6px 18px rgba(56, 40, 24, 0.08)',
                      },
                    ]}>
                    {/* Sibling Pressable 1: Opens /game-detail/[id] */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${game.name}, ${world.realmTitle} (${world.name}) · ${identity.verb}`}
                      onPress={() => openGameDetail(game.id)}
                      style={({ pressed }) => [
                        styles.gameDetailPressable,
                        pressed && styles.pressedFade,
                      ]}>
                      {/* 58×58 Rounded Painted Realm Biome Diorama Emblem */}
                      <View
                        style={[
                          styles.gameDioramaFrame,
                          {
                            backgroundColor: swatch.soft,
                            borderColor: t.dark
                              ? hexAlpha(world.glowHex, 0.68)
                              : hexAlpha(world.accent, 0.58),
                            boxShadow: `0 4px 12px ${hexAlpha(world.accent, t.dark ? 0.34 : 0.2)}`,
                          },
                        ]}>
                        <Image
                          source={world.art}
                          style={styles.coverImg}
                          resizeMode="cover"
                        />
                        <View style={styles.dioramaGleam} />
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

                        {/* Realm Tag Pill */}
                        <View
                          style={[
                            styles.realmTagPill,
                            {
                              backgroundColor: swatch.soft,
                              borderColor: swatch.softBorder,
                            },
                          ]}>
                          <View
                            style={[
                              styles.realmTagDot,
                              {
                                backgroundColor: t.dark
                                  ? world.glowHex
                                  : world.accent,
                              },
                            ]}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.realmTagText,
                              {
                                color: swatch.softText,
                                fontFamily: BrioFonts.semibold,
                              },
                            ]}>
                            {world.realmTitle}
                          </Text>
                        </View>

                        {/* Gleaming Mastery Star/Gem Pips */}
                        <View style={styles.masteryRow}>
                          {Array.from(
                            { length: MASTERY_PIP_COUNT },
                            (_, idx) => (
                              <MasteryStarPip
                                key={idx}
                                filled={idx < filledPips}
                                fillColor={
                                  t.dark ? world.glowHex : world.accent
                                }
                                emptyColor={t.track}
                              />
                            ),
                          )}
                        </View>
                      </View>
                    </Pressable>

                    {/* Sibling Pressable 2: Physical 3D Play Key -> /game/[id] */}
                    <TactileButton
                      testID={`game-play-${game.id}`}
                      compact
                      tone="custom"
                      fillColor={world.accent}
                      lipColor={world.lip}
                      inkColor="#FFFFFF"
                      label="Play"
                      accessibilityLabel={`Play ${game.name}`}
                      onPress={() => launchGame(game.id)}
                      style={styles.gamePlayBtn}
                    />
                  </View>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 118,
    alignItems: 'center',
  },
  contentColumn: {
    width: '100%',
    maxWidth: 560,
  },
  coverImg: {
    width: '100%',
    height: '100%',
  },
  pressedFade: {
    opacity: 0.74,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
  },
  headerTitleCol: {
    gap: 2,
  },
  headerTitle: {
    fontSize: 30,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.7,
    lineHeight: 34,
  },
  headerSubtitle: {
    fontSize: 13.5,
    fontWeight: SEMIBOLD_WEIGHT,
    letterSpacing: -0.1,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  searchBar: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 43,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderBottomWidth: 3,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 8,
  },
  clearSearchBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  surpriseBtn: {
    flexShrink: 0,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: 1.0,
  },
  allRealmsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 3,
  },
  allRealmsText: {
    fontSize: 12,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.1,
  },
  worldsCarousel: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 12,
    gap: REALM_CARD_GAP,
  },
  realmCardElevated: {
    transform: [{ translateY: -4 }],
  },
  realmPortalCard: {
    width: REALM_CARD_WIDTH,
    height: REALM_CARD_HEIGHT,
    borderRadius: 20,
    overflow: 'hidden',
    justifyContent: 'space-between',
  },
  realmFullBleedImg: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  realmTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 9,
    paddingTop: 9,
  },
  realmActiveBeacon: {
    width: 9,
    height: 9,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  realmCountBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  realmCountText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.1,
  },
  realmScrimWrap: {
    width: '100%',
  },
  realmScrimMist: {
    height: 16,
    width: '100%',
  },
  realmScrimBody: {
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 10,
    borderTopWidth: 1,
    gap: 2,
  },
  realmCategoryTag: {
    fontSize: 9.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: 0.9,
  },
  realmTitleText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: DISPLAY_WEIGHT,
    lineHeight: 16,
    letterSpacing: -0.15,
  },
  spotlightSection: {
    paddingHorizontal: 20,
    marginTop: 8,
  },
  spotlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  spotlightArtFrame: {
    width: 54,
    height: 54,
    borderRadius: 14,
    borderWidth: 2,
    overflow: 'hidden',
  },
  spotlightBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  spotlightTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  spotlightTitle: {
    fontSize: 17,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  spotlightRatingBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  spotlightRatingText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  spotlightCategory: {
    fontSize: 13,
    fontWeight: SEMIBOLD_WEIGHT,
  },
  collectionsSection: {
    marginTop: 12,
  },
  collectionsScroll: {
    paddingHorizontal: 20,
    paddingBottom: 8,
    gap: QUEST_TICKET_GAP,
  },
  questTicket: {
    width: QUEST_TICKET_WIDTH,
    overflow: 'hidden',
  },
  questBannerWrap: {
    width: '100%',
    height: 92,
    overflow: 'hidden',
  },
  questBannerScrim: {
    ...StyleSheet.absoluteFillObject,
    pointerEvents: 'none',
  },
  questBannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingTop: 10,
  },
  questCountStamp: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  questStampText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
  },
  questDurationGem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2,
  },
  questDurationText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  questPerforation: {
    width: '100%',
    borderBottomWidth: 1.5,
    borderStyle: 'dashed',
  },
  questTicketBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  questTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  questTitle: {
    fontSize: 15.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.25,
  },
  questStartsWith: {
    fontSize: 12.5,
    fontWeight: SEMIBOLD_WEIGHT,
    lineHeight: 17,
  },
  questArrowMedallion: {
    width: 28,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gamesListHeader: {
    marginTop: 18,
  },
  listCountPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  listCountLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  gamesList: {
    paddingHorizontal: 20,
    gap: 11,
  },
  gameCartridge: {
    borderWidth: 1,
    borderBottomWidth: 3,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingLeft: 11,
    paddingRight: 12,
    gap: 12,
  },
  gameDetailPressable: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  gameDioramaFrame: {
    width: 58,
    height: 58,
    borderRadius: 15,
    borderWidth: 2,
    overflow: 'hidden',
  },
  dioramaGleam: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    pointerEvents: 'none',
  },
  gameTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  gameName: {
    fontSize: 15.5,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.25,
  },
  realmTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  realmTagDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  realmTagText: {
    fontSize: 11,
    fontWeight: SEMIBOLD_WEIGHT,
    flexShrink: 1,
  },
  masteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 1,
  },
  gamePlayBtn: {
    minWidth: 68,
    flexShrink: 0,
  },
  emptyCard: {
    alignItems: 'center',
  },
  emptyArtFrame: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.25,
    marginTop: 14,
  },
  emptyBtnWrap: {
    marginTop: 16,
  },
});
