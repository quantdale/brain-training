/**
 * PRISM WORLDS — Museum-grade discovery gallery for all 8 Cognitive Worlds
 * and all 35 playable cognitive instruments.
 *
 * Pure OLED #000000 Obsidian Studio (and #F7F6F3 Alabaster Gallery) aesthetic:
 *  - Minimal editorial header + floating glass instant-search pill
 *  - Full-bleed horizontal snapping 3D optical sculpture vitrine gallery
 *  - Curated ritual playlists strip with zero-friction launch
 *  - Atmospheric World Spotlight with levitating 3D sculpture & Play Random
 *  - Hairline-separated editorial game list (row -> details, luminous orb -> instant play)
 *  - Sculptural Enter PRISM Flow atmospheric banner
 */
import { router, type Href } from 'expo-router';
import {
  ArrowRight,
  Check,
  Play,
  Search,
  Shuffle,
  X,
} from 'lucide-react-native';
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
import { useCortexJournal } from '@/reboot/data';
import {
  getGameDefinition,
  getPlayableGames,
  type GameDefinition,
} from '@/registry/registry';
import {
  CURATED_PLAYLISTS,
  PRISM_HERO_ART,
  PRISM_WORLDS,
  getPrismWorldByCategory,
  type CuratedPlaylist,
  type PrismWorldMeta,
} from '../artwork';
import { AuraHalo, SpringPressable } from '../juice';
import {
  FloatingArtifact,
  PrismScreen,
  SerifHeading,
  ThemeOrb,
} from '../primitives';
import {
  PrismFonts,
  domainKeyForCategory,
  hexAlpha,
  usePrismTheme,
} from '../theme';

const VITRINE_WIDTH = 210;
const VITRINE_GAP = 14;
const VITRINE_SNAP = VITRINE_WIDTH + VITRINE_GAP;

export default function PrismWorldsScreen() {
  const p = usePrismTheme();
  const journal = useCortexJournal();
  const searchInputRef = useRef<TextInput>(null);

  const allGames = useMemo(() => getPlayableGames(), []);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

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

  const activeWorld = useMemo<PrismWorldMeta | null>(
    () =>
      selectedCategory
        ? (PRISM_WORLDS.find((w) => w.category === selectedCategory) ?? null)
        : null,
    [selectedCategory],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredGames = useMemo(() => {
    return allGames.filter((game) => {
      if (selectedCategory && game.primaryCategory !== selectedCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      const world = getPrismWorldByCategory(game.primaryCategory);
      const identity = getGameIdentity(game);
      return (
        game.name.toLowerCase().includes(normalizedQuery) ||
        game.primaryCategory.toLowerCase().includes(normalizedQuery) ||
        world.name.toLowerCase().includes(normalizedQuery) ||
        world.epithet.toLowerCase().includes(normalizedQuery) ||
        identity.verb.toLowerCase().includes(normalizedQuery) ||
        identity.interaction.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [allGames, normalizedQuery, selectedCategory]);

  const handleToggleWorld = useCallback((category: string) => {
    setSelectedCategory((prev) => (prev === category ? null : category));
  }, []);

  const handleClearWorld = useCallback(() => {
    setSelectedCategory(null);
  }, []);

  const handleResetAll = useCallback(() => {
    setQuery('');
    setSelectedCategory(null);
  }, []);

  const handleLaunchGame = useCallback((gameId: string) => {
    router.push(`/game/${gameId}?difficulty=normal&skipIntro=1` as Href);
  }, []);

  const handleOpenDetail = useCallback((gameId: string) => {
    router.push(`/game-detail/${gameId}` as Href);
  }, []);

  const handlePlayPlaylist = useCallback(
    (playlist: CuratedPlaylist) => {
      const firstValid =
        playlist.gameIds.find((id) => Boolean(getGameDefinition(id))) ??
        playlist.gameIds[0];
      if (firstValid) {
        handleLaunchGame(firstValid);
      }
    },
    [handleLaunchGame],
  );

  const handlePlayRandomInWorld = useCallback(() => {
    const pool = activeWorld
      ? allGames.filter((g) => g.primaryCategory === activeWorld.category)
      : filteredGames;
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    handleLaunchGame(pick.id);
  }, [activeWorld, allGames, filteredGames, handleLaunchGame]);

  const handleEnterFlow = useCallback(() => {
    router.push('/(tabs)/flow' as Href);
  }, []);

  return (
    <PrismScreen horizontalPadding={22}>
      {/* ── 1. Minimal Editorial Header ──────────────────────────────────── */}
      <View style={styles.headerRow}>
        <SerifHeading size={42} style={styles.headerTitle}>
          Worlds
        </SerifHeading>
        <ThemeOrb />
      </View>

      {/* ── Floating Glass Search Pill ───────────────────────────────────── */}
      <View
        style={[
          styles.searchPill,
          {
            backgroundColor: p.dark
              ? 'rgba(255, 255, 255, 0.065)'
              : 'rgba(12, 13, 17, 0.048)',
            borderColor: searchFocused ? p.rim : p.hairline,
          },
        ]}>
        <Search
          size={16}
          color={searchFocused ? p.ink : p.inkMuted}
          strokeWidth={2}
        />
        <TextInput
          ref={searchInputRef}
          testID="prism-worlds-search"
          accessibilityLabel={`Search all ${allGames.length} games`}
          placeholder={`Search ${allGames.length} games…`}
          placeholderTextColor={p.inkMuted}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          style={[styles.searchInput, { color: p.ink }]}
        />
        {query.length > 0 ? (
          <SpringPressable
            testID="prism-worlds-search-clear"
            haptic="selection"
            scaleTo={0.88}
            accessibilityLabel="Clear search"
            onPress={() => setQuery('')}
            contentStyle={[
              styles.searchClearOrb,
              {
                backgroundColor: p.dark
                  ? 'rgba(255, 255, 255, 0.12)'
                  : 'rgba(12, 13, 17, 0.09)',
              },
            ]}>
            <X size={13} color={p.ink} strokeWidth={2.4} />
          </SpringPressable>
        ) : null}
      </View>

      {/* ── 2. Full-Bleed Horizontal 3D Sculpture Gallery (8 Worlds) ─────── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={VITRINE_SNAP}
        snapToAlignment="start"
        decelerationRate="fast"
        style={styles.fullBleed}
        contentContainerStyle={styles.worldsTrack}
        testID="prism-worlds-gallery">
        {PRISM_WORLDS.map((world) => {
          const selected = selectedCategory === world.category;
          const rating = ratingByCategory.get(world.category);
          const count = countByCategory.get(world.category) ?? 0;

          return (
            <SpringPressable
              key={world.key}
              testID={`prism-world-card-${world.key}`}
              haptic="selection"
              scaleTo={0.96}
              accessibilityLabel={`${world.name}, ${world.epithet}, ${count} games`}
              onPress={() => handleToggleWorld(world.category)}
              contentStyle={[
                styles.vitrineCard,
                {
                  borderColor: selected
                    ? hexAlpha(world.glow, 0.88)
                    : p.dark
                      ? 'rgba(255, 255, 255, 0.09)'
                      : 'rgba(12, 13, 17, 0.12)',
                  borderWidth: selected ? 1.5 : 1,
                },
              ]}>
              {/* Optical aura + floating 3D sculpture on pure OLED #000000 */}
              <View style={styles.vitrineStage}>
                <AuraHalo
                  color={world.glow}
                  secondaryColor={world.secondaryGlow}
                  size={196}
                  intensity={selected ? 0.48 : 0.25}
                  style={styles.vitrineHalo}
                />
                <Image
                  source={world.artwork}
                  style={styles.vitrineImage}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />

                {selected ? (
                  <View
                    style={[
                      styles.vitrineSelectedOrb,
                      { backgroundColor: world.glow },
                    ]}>
                    <Check size={12} color="#050608" strokeWidth={3} />
                  </View>
                ) : null}
              </View>

              {/* Editorial museum placard at base */}
              <View style={styles.vitrineMeta}>
                <SerifHeading size={26} color="#F7F8FA" style={styles.vitrineName}>
                  {world.name}
                </SerifHeading>
                <Text numberOfLines={1} style={styles.vitrineEpithet}>
                  {world.epithet}
                </Text>

                <View style={styles.vitrineFooterRow}>
                  <View style={styles.vitrineCountCluster}>
                    <View
                      style={[
                        styles.spectralDotSm,
                        { backgroundColor: world.glow },
                      ]}
                    />
                    <Text style={styles.vitrineCountText}>
                      {`${count} ${count === 1 ? 'game' : 'games'}`}
                    </Text>
                  </View>

                  {rating !== undefined ? (
                    <Text
                      style={[
                        styles.vitrineRating,
                        {
                          color: selected
                            ? world.glow
                            : 'rgba(247, 248, 250, 0.78)',
                        },
                      ]}>
                      {rating}
                    </Text>
                  ) : null}
                </View>
              </View>
            </SpringPressable>
          );
        })}
      </ScrollView>

      {/* ── 3. Curated Ritual Playlists Strip (hidden while searching) ───── */}
      {!normalizedQuery ? (
        <View style={styles.sectionBlock}>
          <SerifHeading size={24} style={styles.sectionHeading}>
            Curated rituals
          </SerifHeading>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.fullBleed}
            contentContainerStyle={styles.ritualsTrack}
            testID="prism-curated-rituals">
            {CURATED_PLAYLISTS.map((playlist) => (
              <SpringPressable
                key={playlist.id}
                testID={`prism-ritual-${playlist.id}`}
                haptic="medium"
                scaleTo={0.965}
                accessibilityLabel={`${playlist.title}, ${playlist.duration}. ${playlist.mood}`}
                onPress={() => handlePlayPlaylist(playlist)}
                contentStyle={[
                  styles.ritualCard,
                  {
                    borderColor: p.dark
                      ? 'rgba(255, 255, 255, 0.085)'
                      : 'rgba(12, 13, 17, 0.1)',
                  },
                ]}>
                <AuraHalo
                  color={playlist.accent}
                  size={140}
                  intensity={0.26}
                  style={styles.ritualHalo}
                />

                <View style={styles.ritualTopRow}>
                  <View style={styles.ritualThumbFrame}>
                    <Image
                      source={playlist.artwork}
                      style={styles.ritualThumb}
                      resizeMode="contain"
                      accessibilityIgnoresInvertColors
                    />
                  </View>

                  <View style={styles.ritualTopRight}>
                    <View style={styles.ritualDurationPill}>
                      <View
                        style={[
                          styles.spectralDotXs,
                          { backgroundColor: playlist.accent },
                        ]}
                      />
                      <Text style={styles.ritualDurationText}>
                        {playlist.duration}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.ritualPlayOrb,
                        { backgroundColor: hexAlpha(playlist.accent, 0.16) },
                      ]}>
                      <Play
                        size={11}
                        color={playlist.accent}
                        fill={playlist.accent}
                        style={{ marginLeft: 1.5 }}
                      />
                    </View>
                  </View>
                </View>

                <View style={styles.ritualBody}>
                  <Text numberOfLines={1} style={styles.ritualTitle}>
                    {playlist.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.ritualMood}>
                    {playlist.mood}
                  </Text>
                </View>
              </SpringPressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* ── 4. Active Filter Indicator + World Spotlight + Editorial List ── */}
      <View style={styles.librarySection}>
        <View style={styles.filterChipRow}>
          <View style={styles.filterPillsLeft}>
            <SpringPressable
              testID="prism-worlds-filter-all"
              haptic="selection"
              scaleTo={0.95}
              onPress={handleClearWorld}
              contentStyle={[
                styles.filterPill,
                !activeWorld
                  ? {
                      backgroundColor: p.ctaFill,
                      borderColor: 'transparent',
                    }
                  : {
                      backgroundColor: p.dark
                        ? 'rgba(255, 255, 255, 0.065)'
                        : 'rgba(12, 13, 17, 0.055)',
                      borderColor: p.hairline,
                    },
              ]}>
              <Text
                style={[
                  styles.filterPillText,
                  { color: !activeWorld ? p.ctaInk : p.inkSecondary },
                ]}>
                {`All · ${allGames.length}`}
              </Text>
            </SpringPressable>

            {activeWorld ? (
              <SpringPressable
                testID="prism-worlds-active-chip"
                haptic="selection"
                scaleTo={0.95}
                accessibilityLabel={`Clear ${activeWorld.name} filter`}
                onPress={handleClearWorld}
                contentStyle={[
                  styles.filterPill,
                  {
                    backgroundColor: hexAlpha(
                      p.dark ? activeWorld.glow : p.domains[activeWorld.key].base,
                      p.dark ? 0.16 : 0.12,
                    ),
                    borderColor: hexAlpha(
                      p.dark ? activeWorld.glow : p.domains[activeWorld.key].base,
                      0.42,
                    ),
                  },
                ]}>
                <View
                  style={[
                    styles.spectralDotSm,
                    {
                      backgroundColor: p.dark
                        ? activeWorld.glow
                        : p.domains[activeWorld.key].base,
                    },
                  ]}
                />
                <Text
                  style={[
                    styles.filterPillText,
                    {
                      color: p.dark
                        ? activeWorld.glow
                        : p.domains[activeWorld.key].text,
                    },
                  ]}>
                  {activeWorld.name}
                </Text>
                <X
                  size={13}
                  color={
                    p.dark
                      ? activeWorld.glow
                      : p.domains[activeWorld.key].text
                  }
                  strokeWidth={2.4}
                />
              </SpringPressable>
            ) : null}
          </View>

          <Text style={[styles.countReadout, { color: p.inkMuted }]}>
            {filteredGames.length}
          </Text>
        </View>

        {/* Atmospheric World Spotlight (shown when a specific world is active) */}
        {activeWorld ? (
          <View
            testID="prism-world-spotlight"
            style={[
              styles.spotlightStage,
              {
                borderColor: hexAlpha(activeWorld.glow, 0.34),
              },
            ]}>
            <AuraHalo
              color={activeWorld.glow}
              secondaryColor={activeWorld.secondaryGlow}
              size={240}
              intensity={0.28}
              style={styles.spotlightHalo}
            />

            <View style={styles.spotlightTop}>
              <FloatingArtifact
                source={activeWorld.artwork}
                size={92}
                glowColor={activeWorld.glow}
                secondaryGlow={activeWorld.secondaryGlow}
                levitate
              />

              <View style={styles.spotlightCopy}>
                <SerifHeading size={32} color="#F7F8FA">
                  {activeWorld.name}
                </SerifHeading>
                <Text style={styles.spotlightMaterial}>
                  {activeWorld.material}
                </Text>

                <View style={styles.spotlightMetaRow}>
                  <Text style={styles.spotlightRatingLabel}>Rating</Text>
                  <Text
                    style={[
                      styles.spotlightRatingNum,
                      { color: activeWorld.glow },
                    ]}>
                    {ratingByCategory.get(activeWorld.category) !== undefined
                      ? String(ratingByCategory.get(activeWorld.category))
                      : '—'}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.spotlightActions}>
              <SpringPressable
                testID="prism-spotlight-play-random"
                haptic="medium"
                scaleTo={0.965}
                onPress={handlePlayRandomInWorld}
                contentStyle={[
                  styles.playRandomPill,
                  { backgroundColor: activeWorld.glow },
                ]}>
                <Shuffle size={14} color="#050608" strokeWidth={2.4} />
                <Text style={styles.playRandomText}>Play Random</Text>
              </SpringPressable>
            </View>
          </View>
        ) : null}

        {/* Clean Hairline-Separated Editorial Game List */}
        {filteredGames.length === 0 ? (
          <View testID="prism-worlds-empty" style={styles.emptyState}>
            <SerifHeading size={28} align="center">
              No instruments found
            </SerifHeading>
            <SpringPressable
              testID="prism-worlds-reset"
              haptic="selection"
              scaleTo={0.96}
              onPress={handleResetAll}
              contentStyle={[
                styles.resetPill,
                {
                  backgroundColor: p.dark
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(12, 13, 17, 0.06)',
                  borderColor: p.rim,
                },
              ]}>
              <Text style={[styles.resetPillText, { color: p.ink }]}>
                Show all {allGames.length}
              </Text>
            </SpringPressable>
          </View>
        ) : (
          <View testID="prism-worlds-list" style={styles.gameList}>
            {filteredGames.map((game, index) => (
              <GameEditorialRow
                key={game.id}
                game={game}
                showWorldThumb={!activeWorld}
                showDivider={index > 0}
                onOpenDetail={handleOpenDetail}
                onLaunchGame={handleLaunchGame}
              />
            ))}
          </View>
        )}
      </View>

      {/* ── 5. Sculptural Enter PRISM Flow Atmospheric Banner ────────────── */}
      {!normalizedQuery ? (
        <SpringPressable
          testID="prism-worlds-enter-flow"
          haptic="medium"
          scaleTo={0.975}
          accessibilityLabel="Enter PRISM Flow"
          onPress={handleEnterFlow}
          style={styles.flowBannerWrap}
          contentStyle={[
            styles.flowBanner,
            {
              borderColor: p.dark
                ? 'rgba(165, 180, 252, 0.24)'
                : 'rgba(12, 13, 17, 0.14)',
            },
          ]}>
          <AuraHalo
            color="#A5B4FC"
            secondaryColor="#C084FC"
            size={210}
            intensity={0.34}
            style={styles.flowHalo}
          />

          <View style={styles.flowOrbFrame}>
            <Image
              source={PRISM_HERO_ART.flowOrb}
              style={styles.flowOrbImage}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          </View>

          <View style={styles.flowCopy}>
            <SerifHeading size={26} color="#F7F8FA">
              Enter PRISM Flow
            </SerifHeading>
            <Text numberOfLines={1} style={styles.flowSubtitle}>
              Adaptive stream across all 8 worlds
            </Text>
          </View>

          <View style={styles.flowArrowOrb}>
            <ArrowRight size={16} color="#050608" strokeWidth={2.4} />
          </View>
        </SpringPressable>
      ) : null}
    </PrismScreen>
  );
}

function GameEditorialRow({
  game,
  showWorldThumb,
  showDivider,
  onOpenDetail,
  onLaunchGame,
}: {
  game: GameDefinition;
  showWorldThumb: boolean;
  showDivider: boolean;
  onOpenDetail: (id: string) => void;
  onLaunchGame: (id: string) => void;
}) {
  const p = usePrismTheme();
  const world = getPrismWorldByCategory(game.primaryCategory);
  const domainKey = domainKeyForCategory(game.primaryCategory);
  const identity = getGameIdentity(game);

  const dotColor = p.dark ? world.glow : p.domains[domainKey].base;
  const labelColor = p.dark ? world.glow : p.domains[domainKey].text;

  return (
    <View
      style={[
        styles.gameRowShell,
        showDivider && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: p.hairline,
        },
      ]}>
      {/* Main row surface -> opens game detail for records & difficulty */}
      <Pressable
        testID={`prism-game-row-${game.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${game.name}. ${identity.interaction}`}
        onPress={() => onOpenDetail(game.id)}
        style={({ pressed }) => [
          styles.gameRowMain,
          pressed && { opacity: 0.68 },
        ]}>
        {showWorldThumb ? (
          <View
            style={[
              styles.rowThumbFrame,
              { borderColor: hexAlpha(world.glow, p.dark ? 0.28 : 0.4) },
            ]}>
            <Image
              source={world.artwork}
              style={styles.rowThumbImage}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          </View>
        ) : (
          <View
            style={[
              styles.rowDotAura,
              { backgroundColor: hexAlpha(dotColor, 0.16) },
            ]}>
            <View style={[styles.rowDotCore, { backgroundColor: dotColor }]} />
          </View>
        )}

        <View style={styles.rowCopy}>
          <View style={styles.rowTitleLine}>
            <Text
              numberOfLines={1}
              style={[styles.rowTitle, { color: p.ink }]}>
              {game.name}
            </Text>
            {showWorldThumb ? (
              <Text
                numberOfLines={1}
                style={[styles.rowCategoryTag, { color: labelColor }]}>
                {world.name}
              </Text>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            style={[styles.rowInteraction, { color: p.inkSecondary }]}>
            {`${identity.verb} · ${identity.interaction}`}
          </Text>
        </View>
      </Pressable>

      {/* Instant zero-friction Play luminous circular trigger */}
      <SpringPressable
        testID={`prism-game-play-${game.id}`}
        haptic="medium"
        scaleTo={0.88}
        accessibilityLabel={`Play ${game.name} now`}
        onPress={() => onLaunchGame(game.id)}
        contentStyle={[
          styles.playOrb,
          {
            backgroundColor: p.dark
              ? hexAlpha(world.glow, 0.14)
              : p.domains[domainKey].soft,
            borderColor: hexAlpha(dotColor, p.dark ? 0.34 : 0.28),
          },
        ]}>
        <Play
          size={13}
          color={labelColor}
          fill={labelColor}
          style={{ marginLeft: 1.5 }}
        />
      </SpringPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 18,
  },
  headerTitle: {
    letterSpacing: -0.8,
  },

  /* Search pill */
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 46,
    borderRadius: 999,
    borderWidth: 1,
    paddingLeft: 16,
    paddingRight: 10,
    marginBottom: 24,
  },
  searchInput: {
    flex: 1,
    fontFamily: PrismFonts.sans,
    fontSize: 15,
    fontWeight: '500',
    paddingVertical: 8,
  },
  searchClearOrb: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Full-bleed horizontal galleries */
  fullBleed: {
    marginHorizontal: -22,
  },
  worldsTrack: {
    paddingHorizontal: 22,
    gap: VITRINE_GAP,
    paddingBottom: 6,
  },

  /* 3D Vitrine World Card */
  vitrineCard: {
    width: VITRINE_WIDTH,
    height: 268,
    borderRadius: 28,
    backgroundColor: '#000000',
    overflow: 'hidden',
    justifyContent: 'space-between',
    padding: 16,
  },
  vitrineStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  vitrineHalo: {
    position: 'absolute',
  },
  vitrineImage: {
    width: 144,
    height: 144,
  },
  vitrineSelectedOrb: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vitrineMeta: {
    gap: 2,
  },
  vitrineName: {
    lineHeight: 28,
  },
  vitrineEpithet: {
    fontFamily: PrismFonts.sans,
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(247, 248, 250, 0.56)',
    marginBottom: 8,
  },
  vitrineFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  vitrineCountCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vitrineCountText: {
    fontFamily: PrismFonts.sans,
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(247, 248, 250, 0.64)',
  },
  vitrineRating: {
    fontFamily: PrismFonts.mono,
    fontVariant: ['tabular-nums'],
    fontSize: 12,
    fontWeight: '700',
  },

  /* Curated rituals */
  sectionBlock: {
    marginTop: 30,
  },
  sectionHeading: {
    marginBottom: 14,
  },
  ritualsTrack: {
    paddingHorizontal: 22,
    gap: 12,
    paddingBottom: 4,
  },
  ritualCard: {
    width: 238,
    borderRadius: 24,
    backgroundColor: '#000000',
    borderWidth: 1,
    padding: 15,
    overflow: 'hidden',
    gap: 14,
  },
  ritualHalo: {
    position: 'absolute',
    top: -34,
    left: -26,
  },
  ritualTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  ritualThumbFrame: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ritualThumb: {
    width: 52,
    height: 52,
  },
  ritualTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ritualDurationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  ritualDurationText: {
    fontFamily: PrismFonts.mono,
    fontVariant: ['tabular-nums'],
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(247, 248, 250, 0.85)',
  },
  ritualPlayOrb: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ritualBody: {
    gap: 3,
  },
  ritualTitle: {
    fontFamily: PrismFonts.sans,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: '#F7F8FA',
  },
  ritualMood: {
    fontFamily: PrismFonts.sans,
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(247, 248, 250, 0.58)',
  },

  /* Filter strip & Library */
  librarySection: {
    marginTop: 30,
  },
  filterChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  filterPillsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  countReadout: {
    fontFamily: PrismFonts.mono,
    fontVariant: ['tabular-nums'],
    fontSize: 12,
    fontWeight: '600',
  },

  /* Atmospheric World Spotlight */
  spotlightStage: {
    borderRadius: 28,
    backgroundColor: '#000000',
    borderWidth: 1,
    padding: 20,
    marginBottom: 18,
    overflow: 'hidden',
    gap: 18,
  },
  spotlightHalo: {
    position: 'absolute',
    top: -60,
    left: -30,
  },
  spotlightTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  spotlightCopy: {
    flex: 1,
    gap: 4,
  },
  spotlightMaterial: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: 'rgba(247, 248, 250, 0.66)',
  },
  spotlightMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 6,
  },
  spotlightRatingLabel: {
    fontFamily: PrismFonts.sans,
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(247, 248, 250, 0.48)',
  },
  spotlightRatingNum: {
    fontFamily: PrismFonts.mono,
    fontVariant: ['tabular-nums'],
    fontSize: 15,
    fontWeight: '700',
  },
  spotlightActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playRandomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 999,
  },
  playRandomText: {
    fontFamily: PrismFonts.sans,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: '#050608',
  },

  /* Editorial Hairline Game List */
  gameList: {
    marginTop: 2,
  },
  gameRowShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  gameRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minWidth: 0,
  },
  rowThumbFrame: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#000000',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rowThumbImage: {
    width: 40,
    height: 40,
  },
  rowDotAura: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDotCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  rowTitle: {
    fontFamily: PrismFonts.sans,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
    flexShrink: 1,
  },
  rowCategoryTag: {
    fontFamily: PrismFonts.sans,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
  },
  rowInteraction: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  playOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Empty state */
  emptyState: {
    alignItems: 'center',
    paddingVertical: 44,
    gap: 16,
  },
  resetPill: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  resetPillText: {
    fontFamily: PrismFonts.sans,
    fontSize: 14,
    fontWeight: '700',
  },

  /* Enter PRISM Flow Atmospheric Banner */
  flowBannerWrap: {
    marginTop: 32,
  },
  flowBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 28,
    backgroundColor: '#000000',
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 18,
    overflow: 'hidden',
  },
  flowHalo: {
    position: 'absolute',
    left: -40,
    top: -55,
  },
  flowOrbFrame: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  flowOrbImage: {
    width: 56,
    height: 56,
  },
  flowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  flowSubtitle: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    fontWeight: '500',
    color: 'rgba(247, 248, 250, 0.62)',
  },
  flowArrowOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Shared spectral dots */
  spectralDotSm: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  spectralDotXs: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
});
