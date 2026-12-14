/**
 * CORTEX 02 / EXPLORE — Eight Worlds of Thought.
 *
 * Architectural catalog featuring:
 *  - Handcrafted Flagships horizontal poster carousel (Signal Lab + 6 flagships)
 *  - 2-column illustrated gallery of all 8 Cognitive Worlds with live ratings
 *  - Transformative Active Room Spotlight Banner when a world is selected
 *  - Clean instant search input + filtered architectural game list rows
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Search,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
} from 'react-native';

import { useSettings } from '@/components/settings/settings-provider';
import { getGameDefinition, getPlayableGames } from '@/registry/registry';
import { Fonts } from '@/theme/tokens';
import {
  CORTEX_DOMAINS,
  CORTEX_DOMAIN_BY_KEY,
  CORTEX_HERO_ART,
  FLAGSHIP_REBOOT_GAMES,
  getCortexDomainByCategory,
  type CortexDomainMeta,
} from '../artwork';
import { useCortexJournal } from '../data';
import {
  CortexFrame,
  CortexMasthead,
  EditorialRule,
  MonoLabel,
  TactileKey,
  ThemeQuickToggle,
} from '../primitives';
import { domainKeyForCategory, useCortexTheme } from '../theme';

interface FlagshipCardItem {
  readonly id: string;
  readonly tag: string;
  readonly title: string;
  readonly blurb: string;
  readonly artwork: ImageSourcePropType;
  readonly accent: string;
  readonly href: Href;
  readonly isLab?: boolean;
}

export default function CortexExploreScreen() {
  const p = useCortexTheme();
  const { settings } = useSettings();
  const j = useCortexJournal();

  const allGames = useMemo(() => getPlayableGames(), []);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Live domain ratings lookup by exact category string.
  const ratingByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of j.data.ratings) {
      map.set(r.domain, Math.round(r.rating));
    }
    return map;
  }, [j.data.ratings]);

  // Game counts per domain category.
  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of allGames) {
      map.set(g.primaryCategory, (map.get(g.primaryCategory) ?? 0) + 1);
    }
    return map;
  }, [allGames]);

  // Handcrafted Flagships carousel items (Signal Lab + 6 Flagship Reboot games).
  const flagshipItems = useMemo<readonly FlagshipCardItem[]>(() => {
    const lab: FlagshipCardItem = {
      id: 'cortex-signal-lab',
      tag: 'SIGNAL LAB',
      title: 'Daily Signal Lab',
      blurb: 'Interactive chromatic, arithmetic & sequence warm-up studio',
      artwork: CORTEX_HERO_ART.signalLab,
      accent: p.phosphor,
      href: '/cortex-lab' as Href,
      isLab: true,
    };

    const games: FlagshipCardItem[] = FLAGSHIP_REBOOT_GAMES.map((item) => {
      const def = getGameDefinition(item.id);
      const dom = CORTEX_DOMAIN_BY_KEY[item.domain];
      return {
        id: item.id,
        tag: item.tag,
        title: def?.name ?? item.id,
        blurb: item.blurb,
        artwork: dom.artwork,
        accent: p.domains[item.domain].base,
        href: ('/game-detail/' + item.id) as Href,
      };
    });

    return [lab, ...games];
  }, [p.domains, p.phosphor]);

  // Pair the 8 domains into 4 rows of 2 for the illustrated gallery.
  const domainRows = useMemo(() => {
    const rows: [CortexDomainMeta, CortexDomainMeta][] = [];
    for (let i = 0; i < CORTEX_DOMAINS.length; i += 2) {
      rows.push([CORTEX_DOMAINS[i], CORTEX_DOMAINS[i + 1]]);
    }
    return rows;
  }, []);

  const activeDomain = useMemo(
    () =>
      selectedCategory
        ? (CORTEX_DOMAINS.find((d) => d.category === selectedCategory) ?? null)
        : null,
    [selectedCategory],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredGames = useMemo(() => {
    return allGames.filter((g) => {
      if (selectedCategory && g.primaryCategory !== selectedCategory) {
        return false;
      }
      if (!normalizedQuery) return true;
      const dom = getCortexDomainByCategory(g.primaryCategory);
      return (
        g.name.toLowerCase().includes(normalizedQuery) ||
        (g.description ?? '').toLowerCase().includes(normalizedQuery) ||
        g.primaryCategory.toLowerCase().includes(normalizedQuery) ||
        dom.roomTitle.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [allGames, normalizedQuery, selectedCategory]);

  const handleToggleDomain = useCallback(
    (category: string) => {
      if (settings.haptics && Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => {});
      }
      setSelectedCategory((prev) => (prev === category ? null : category));
    },
    [settings.haptics],
  );

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setSelectedCategory(null);
  }, []);

  return (
    <CortexFrame>
      <CortexMasthead
        chapter="02 / EXPLORE"
        title={'Eight worlds\nof thought.'}
        right={<ThemeQuickToggle />}
      />

      {/* ── Handcrafted Flagships Carousel ──────────────────────────────── */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel color={p.ink} size={11}>
          HANDCRAFTED FLAGSHIPS
        </MonoLabel>
        <MonoLabel color={p.muted} size={10}>
          {`${flagshipItems.length} INSTRUMENTS`}
        </MonoLabel>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.carouselRow}
        style={styles.carouselBleed}
        testID="cortex-flagships-carousel">
        {flagshipItems.map((card) => (
          <Pressable
            key={card.id}
            testID={`cortex-flagship-${card.id}`}
            accessibilityRole="button"
            onPress={() => router.push(card.href)}
            style={({ pressed }) => [
              styles.posterCard,
              {
                backgroundColor: p.vellum,
                borderColor: card.isLab ? p.stageBorder : p.rule,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}>
            <View style={styles.posterArtWrap}>
              <Image
                source={card.artwork}
                style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]}
                resizeMode="cover"
              />
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFillObject,
                  { backgroundColor: 'rgba(11, 18, 16, 0.34)' },
                ]}
              />
              <View style={styles.posterTopOverlay}>
                <View
                  style={[
                    styles.posterTagPill,
                    {
                      backgroundColor: 'rgba(12, 20, 18, 0.82)',
                      borderColor: card.accent + '88',
                    },
                  ]}>
                  {card.isLab ? (
                    <Sparkles size={10} color={card.accent} strokeWidth={2.5} />
                  ) : (
                    <View
                      style={[
                        styles.posterDot,
                        { backgroundColor: card.accent },
                      ]}
                    />
                  )}
                  <MonoLabel color="#F4EDE0" size={9}>
                    {card.tag}
                  </MonoLabel>
                </View>

                <View style={styles.posterArrowBadge}>
                  <ArrowUpRight size={14} color="#F4EDE0" strokeWidth={2.5} />
                </View>
              </View>
            </View>

            <View style={styles.posterBody}>
              <Text
                numberOfLines={1}
                style={[styles.posterTitle, { color: p.ink }]}>
                {card.title}
              </Text>
              <Text
                numberOfLines={2}
                style={[styles.posterBlurb, { color: p.inkSecondary }]}>
                {card.blurb}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>

      <EditorialRule marginVertical={20} />

      {/* ── The Eight Cognitive Worlds (2-Column Illustrated Gallery) ─────── */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel color={p.ink} size={11}>
          THE EIGHT COGNITIVE WORLDS
        </MonoLabel>
        <MonoLabel color={p.muted} size={10}>
          {selectedCategory ? '1 SELECTED' : 'TAP TO FILTER'}
        </MonoLabel>
      </View>

      <View style={styles.worldsGrid} testID="cortex-worlds-grid">
        {domainRows.map((row) => (
          <View key={row[0].key} style={styles.worldsRow}>
            {row.map((domain) => {
              const selected = selectedCategory === domain.category;
              const pigment = p.domains[domain.key].base;
              const rating = ratingByCategory.get(domain.category);
              const count = countByCategory.get(domain.category) ?? 0;

              return (
                <Pressable
                  key={domain.key}
                  testID={`cortex-world-${domain.key}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => handleToggleDomain(domain.category)}
                  style={({ pressed }) => [
                    styles.worldTile,
                    {
                      borderColor: selected ? pigment : p.rule,
                      borderWidth: selected ? 2.5 : 1,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    },
                  ]}>
                  <Image
                    source={domain.artwork}
                    style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]}
                    resizeMode="cover"
                  />
                  {/* Dual-layer atmospheric scrim for crisp contrast */}
                  <View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFillObject,
                      {
                        backgroundColor: selected
                          ? 'rgba(10, 18, 16, 0.44)'
                          : 'rgba(10, 18, 16, 0.54)',
                      },
                    ]}
                  />
                  <View
                    pointerEvents="none"
                    style={styles.worldBottomScrim}
                  />

                  <View style={styles.worldTopBar}>
                    <View style={styles.worldChapterCluster}>
                      <View
                        style={[
                          styles.worldDot,
                          { backgroundColor: pigment },
                        ]}
                      />
                      <MonoLabel color="#F4EDE0" size={10}>
                        {domain.chapter}
                      </MonoLabel>
                    </View>

                    <View
                      style={[
                        styles.ratingPill,
                        {
                          backgroundColor: selected
                            ? pigment
                            : 'rgba(12, 20, 18, 0.78)',
                          borderColor: selected ? pigment : 'rgba(244,237,224,0.22)',
                        },
                      ]}>
                      {selected ? (
                        <Check size={10} color="#0D1713" strokeWidth={3} />
                      ) : null}
                      <Text
                        style={[
                          styles.ratingText,
                          { color: selected ? '#0D1713' : '#F4EDE0' },
                        ]}>
                        {rating !== undefined ? String(rating) : '1000'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.worldFooter}>
                    <Text numberOfLines={2} style={styles.worldTitle}>
                      {domain.roomTitle}
                    </Text>
                    <MonoLabel color="rgba(244, 237, 224, 0.78)" size={9}>
                      {`${domain.shortName} · ${count} ${count === 1 ? 'GAME' : 'GAMES'}`}
                    </MonoLabel>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {/* ── Active Room Spotlight Banner ────────────────────────────────── */}
      {activeDomain ? (
        <View
          testID="cortex-room-spotlight"
          style={[
            styles.spotlightCard,
            {
              backgroundColor: p.stage,
              borderColor: p.domains[activeDomain.key].base + '99',
            },
          ]}>
          <View style={styles.spotlightArtHeader}>
            <Image
              source={activeDomain.artwork}
              style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]}
              resizeMode="cover"
            />
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFillObject,
                { backgroundColor: 'rgba(10, 18, 16, 0.45)' },
              ]}
            />
            <View style={styles.spotlightOverlayBar}>
              <View
                style={[
                  styles.spotlightChip,
                  {
                    backgroundColor: p.domains[activeDomain.key].base,
                  },
                ]}>
                <MonoLabel color="#0E1714" size={9}>
                  {`WORLD ${activeDomain.chapter} · ${activeDomain.category}`}
                </MonoLabel>
              </View>

              <Pressable
                testID="cortex-spotlight-clear"
                accessibilityRole="button"
                accessibilityLabel="Clear world filter"
                onPress={() => setSelectedCategory(null)}
                style={styles.spotlightCloseBtn}>
                <X size={14} color="#F4EDE0" strokeWidth={2.5} />
              </Pressable>
            </View>
          </View>

          <View style={styles.spotlightBody}>
            <View
              style={[
                styles.spotlightAccentRule,
                { backgroundColor: p.domains[activeDomain.key].base },
              ]}
            />
            <View style={styles.spotlightHeaderRow}>
              <Text style={[styles.spotlightTitle, { color: p.stageInk }]}>
                {activeDomain.roomTitle}
              </Text>
              <MonoLabel color={p.domains[activeDomain.key].base} size={11}>
                {`RTG ${ratingByCategory.get(activeDomain.category) ?? 1000}`}
              </MonoLabel>
            </View>
            <Text style={[styles.spotlightPoetic, { color: p.stageMuted }]}>
              {activeDomain.poeticLine}
            </Text>

            <View style={{ marginTop: 12 }}>
              <TactileKey
                testID="cortex-spotlight-play"
                variant="phosphor"
                label={`Play ${getGameDefinition(activeDomain.flagshipGameId)?.name ?? 'Flagship'}`}
                sublabel={`Flagship instrument of ${activeDomain.roomTitle}`}
                onPress={() =>
                  router.push(
                    ('/game-detail/' + activeDomain.flagshipGameId) as Href,
                  )
                }
              />
            </View>
          </View>
        </View>
      ) : null}

      <EditorialRule marginVertical={20} />

      {/* ── Instant Search & Architectural Game Catalog ─────────────────── */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel color={p.ink} size={11}>
          {activeDomain ? `${activeDomain.roomTitle} CATALOG` : 'COMPLETE ARCHIVE'}
        </MonoLabel>
        <MonoLabel color={p.muted} size={10}>
          {`${filteredGames.length} OF ${allGames.length}`}
        </MonoLabel>
      </View>

      <View
        style={[
          styles.searchBar,
          { backgroundColor: p.vellum, borderColor: p.ruleStrong },
        ]}>
        <Search size={17} color={p.muted} strokeWidth={2.2} />
        <TextInput
          testID="games-search"
          accessibilityLabel="Search all cognitive games"
          placeholder={`Search ${allGames.length} games or worlds…`}
          placeholderTextColor={p.muted}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          style={[styles.searchInput, { color: p.ink }]}
        />
        {query.length > 0 ? (
          <Pressable
            testID="games-search-clear"
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setQuery('')}
            style={styles.clearBtn}>
            <X size={16} color={p.muted} strokeWidth={2.3} />
          </Pressable>
        ) : null}
      </View>

      {filteredGames.length === 0 ? (
        <View
          testID="games-no-results"
          style={[
            styles.emptyBox,
            { backgroundColor: p.vellum, borderColor: p.rule },
          ]}>
          <MonoLabel color={p.muted} size={11}>
            NO MATCHING INSTRUMENTS
          </MonoLabel>
          <Text style={[styles.emptyCopy, { color: p.inkSecondary }]}>
            No games matched your current filter.
          </Text>
          <TactileKey
            variant="secondary"
            label="Show All Worlds"
            onPress={handleResetFilters}
            style={{ marginTop: 12, alignSelf: 'stretch' }}
          />
        </View>
      ) : (
        <View
          testID="games-grid"
          style={[
            styles.catalogCard,
            { backgroundColor: p.vellum, borderColor: p.rule },
          ]}>
          {filteredGames.map((game, idx) => {
            const domain = getCortexDomainByCategory(game.primaryCategory);
            const pigment = p.domains[domainKeyForCategory(game.primaryCategory)].base;

            return (
              <Pressable
                key={game.id}
                testID={`cortex-game-row-${game.id}`}
                accessibilityRole="button"
                onPress={() =>
                  router.push(('/game-detail/' + game.id) as Href)
                }
                style={({ pressed }) => [
                  styles.catalogRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: p.rule,
                  },
                  pressed && { backgroundColor: p.field },
                ]}>
                <Image
                  source={domain.artwork}
                  style={[styles.catalogThumb, { borderColor: pigment + '66' }]}
                  resizeMode="cover"
                />
                <View style={styles.catalogCopy}>
                  <View style={styles.catalogTopLine}>
                    <Text
                      numberOfLines={1}
                      style={[styles.catalogTitle, { color: p.ink }]}>
                      {game.name}
                    </Text>
                  </View>
                  <View style={styles.catalogDomainRow}>
                    <View
                      style={[styles.catalogDot, { backgroundColor: pigment }]}
                    />
                    <MonoLabel color={p.muted} size={9}>
                      {domain.shortName}
                    </MonoLabel>
                    {game.description ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.catalogDesc, { color: p.inkSecondary }]}>
                        · {game.description}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <ChevronRight size={18} color={p.muted} />
              </Pressable>
            );
          })}
        </View>
      )}
    </CortexFrame>
  );
}

const styles = StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  carouselBleed: {
    marginHorizontal: -20,
  },
  carouselRow: {
    paddingHorizontal: 20,
    gap: 12,
  },
  posterCard: {
    width: 248,
    borderRadius: 20,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  posterArtWrap: {
    height: 128,
    width: '100%',
    position: 'relative',
    justifyContent: 'space-between',
    padding: 10,
  },
  posterTopOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  posterTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  posterDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  posterArrowBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(12, 20, 18, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterBody: {
    padding: 13,
    gap: 4,
  },
  posterTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  posterBlurb: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  worldsGrid: {
    gap: 12,
  },
  worldsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  worldTile: {
    flex: 1,
    height: 142,
    borderRadius: 18,
    overflow: 'hidden',
    padding: 12,
    justifyContent: 'space-between',
  },
  worldBottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 78,
    backgroundColor: 'rgba(8, 15, 13, 0.56)',
  },
  worldTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  worldChapterCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12, 20, 18, 0.68)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  worldDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  ratingText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '800',
  },
  worldFooter: {
    gap: 4,
  },
  worldTitle: {
    color: '#F4EDE0',
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
    letterSpacing: -0.2,
  },
  spotlightCard: {
    marginTop: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  spotlightArtHeader: {
    height: 124,
    width: '100%',
    padding: 12,
    justifyContent: 'flex-start',
  },
  spotlightOverlayBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  spotlightChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  spotlightCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(12, 20, 18, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spotlightBody: {
    padding: 16,
  },
  spotlightAccentRule: {
    width: 32,
    height: 3,
    borderRadius: 2,
    marginBottom: 10,
  },
  spotlightHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  spotlightTitle: {
    fontFamily: Fonts.sans,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    flex: 1,
  },
  spotlightPoetic: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 10,
  },
  clearBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
  },
  emptyCopy: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    marginTop: 6,
  },
  catalogCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  catalogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  catalogThumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  catalogCopy: {
    flex: 1,
    gap: 4,
  },
  catalogTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  catalogTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  catalogDomainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  catalogDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  catalogDesc: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    flex: 1,
  },
});
