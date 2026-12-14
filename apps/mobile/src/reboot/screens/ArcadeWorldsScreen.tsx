import { useRouter } from 'expo-router';
import { Gamepad2, Play, Search, Sparkles, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
} from 'react-native';

import { registry } from '@/registry/registry.generated';

import { REBOOT_ASSETS } from '../assets';
import { useSparkFX } from '../fx';
import { ClaySurface, SparkChip } from '../primitives';
import { getDomainPalette, useWonderTheme } from '../theme';

type WorldPortalId = 'all' | 'memory' | 'logic' | 'speed';

interface WorldPortal {
  id: Exclude<WorldPortalId, 'all'>;
  title: string;
  subtitle: string;
  image: ImageSourcePropType;
  categories: string[];
  accent: string;
}

const WORLD_PORTALS: WorldPortal[] = [
  {
    id: 'memory',
    title: 'Memory Meadow',
    subtitle: 'Memory & Language',
    image: REBOOT_ASSETS.portalMemory,
    categories: ['Memory', 'Language'],
    accent: '#8B5CF6',
  },
  {
    id: 'logic',
    title: 'Logic Labyrinth',
    subtitle: 'Logic, Math & Spatial',
    image: REBOOT_ASSETS.portalLogic,
    categories: ['Logic & Problem Solving', 'Math', 'Spatial'],
    accent: '#3B82F6',
  },
  {
    id: 'speed',
    title: 'Speed Speedway',
    subtitle: 'Speed, Attention & Flex',
    image: REBOOT_ASSETS.portalSpeed,
    categories: ['Speed', 'Attention', 'Flexibility'],
    accent: '#F97316',
  },
];

const ALL_DOMAINS = [
  'All',
  'Memory',
  'Logic & Problem Solving',
  'Speed',
  'Attention',
  'Math',
  'Spatial',
  'Flexibility',
  'Language',
];

export function ArcadeWorldsScreen({
  initialDomain = 'All',
}: {
  initialDomain?: string;
}) {
  const router = useRouter();
  const { theme } = useWonderTheme();
  const { playSound } = useSparkFX();

  const [selectedPortal, setSelectedPortal] = useState<WorldPortalId>('all');
  const [selectedDomain, setSelectedDomain] = useState<string>(initialDomain);
  const [query, setQuery] = useState('');

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    const portal = WORLD_PORTALS.find((p) => p.id === selectedPortal);

    return registry.filter((game) => {
      if (portal && !portal.categories.includes(game.primaryCategory)) {
        return false;
      }
      if (selectedDomain !== 'All' && game.primaryCategory !== selectedDomain) {
        return false;
      }
      if (q.length > 0) {
        const hay = `${game.name} ${game.primaryCategory} ${game.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [query, selectedDomain, selectedPortal]);

  const handlePortalPress = (id: Exclude<WorldPortalId, 'all'>) => {
    playSound('chime');
    if (selectedPortal === id) {
      setSelectedPortal('all');
    } else {
      setSelectedPortal(id);
      setSelectedDomain('All');
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
    >
      {/* Header */}
      <View style={styles.headerBlock}>
        <View style={styles.titleRow}>
          <Gamepad2 size={22} color={theme.primary} />
          <Text style={[styles.pageTitle, { color: theme.text }]}>
            Arcade Worlds
          </Text>
        </View>
        <Text style={[styles.pageSubtitle, { color: theme.textSecondary }]}>
          Jump through a 3D clay portal or pick any cartridge from all{' '}
          {registry.length} real brain games!
        </Text>
      </View>

      {/* 3D World Portals */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.portalRow}
      >
        {WORLD_PORTALS.map((portal) => {
          const isSelected = selectedPortal === portal.id;
          const count = registry.filter((g) =>
            portal.categories.includes(g.primaryCategory),
          ).length;

          return (
            <Pressable
              key={portal.id}
              onPress={() => handlePortalPress(portal.id)}
              style={({ pressed }) => [
                styles.portalCard,
                {
                  borderColor: isSelected ? portal.accent : theme.bevelBorder,
                  borderBottomColor: isSelected
                    ? portal.accent
                    : theme.bevelShadow,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${portal.title}, ${count} games`}
            >
              <Image
                source={portal.image}
                style={styles.portalImage}
                resizeMode="cover"
              />
              <View style={styles.portalScrim} />
              <View style={styles.portalTop}>
                <View
                  style={[
                    styles.portalCountPill,
                    { backgroundColor: portal.accent },
                  ]}
                >
                  <Text style={styles.portalCountText}>{count} games</Text>
                </View>
                {isSelected ? (
                  <View style={styles.portalActivePill}>
                    <Sparkles size={11} color="#2B1E34" />
                    <Text style={styles.portalActiveText}>Active</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.portalBottom}>
                <Text style={styles.portalTitle}>{portal.title}</Text>
                <Text style={styles.portalSubtitle}>{portal.subtitle}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Search Bar */}
      <ClaySurface radius={20} padding={12}>
        <View style={styles.searchRow}>
          <Search size={18} color={theme.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search cartridges (e.g. Stroop, Memory, Math)..."
            placeholderTextColor={theme.textSecondary}
            style={[styles.searchInput, { color: theme.text }]}
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <X size={18} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </ClaySurface>

      {/* Domain Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {ALL_DOMAINS.map((domain) => {
          const palette =
            domain === 'All' ? null : getDomainPalette(domain);
          return (
            <SparkChip
              key={domain}
              label={
                domain === 'Logic & Problem Solving' ? 'Logic' : domain
              }
              active={selectedDomain === domain}
              color={palette?.solid ?? theme.primary}
              onPress={() => {
                setSelectedDomain(domain);
                if (domain !== 'All') {
                  setSelectedPortal('all');
                }
              }}
            />
          );
        })}
      </ScrollView>

      {/* Results Count */}
      <View style={styles.countRow}>
        <Text style={[styles.countText, { color: theme.textSecondary }]}>
          Showing {filteredGames.length} of {registry.length} cartridges
        </Text>
        {(selectedPortal !== 'all' || selectedDomain !== 'All' || query) ? (
          <Pressable
            onPress={() => {
              playSound('pop');
              setSelectedPortal('all');
              setSelectedDomain('All');
              setQuery('');
            }}
          >
            <Text style={[styles.resetText, { color: theme.primary }]}>
              Reset filters
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Playful Cartridge Cards */}
      <View style={styles.cartridgeList}>
        {filteredGames.map((game) => {
          const palette = getDomainPalette(game.primaryCategory);
          return (
            <Pressable
              key={game.id}
              onPress={() => {
                playSound('pop');
                router.push(`/game/${game.id}`);
              }}
              style={({ pressed }) => [
                styles.cartridge,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.bevelBorder,
                  borderBottomColor: palette.edge,
                  transform: [{ translateY: pressed ? 3 : 0 }],
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Play ${game.name}`}
            >
              {/* Colored Clay Cartridge Spine */}
              <View
                style={[
                  styles.cartridgeSpine,
                  { backgroundColor: palette.solid },
                ]}
              />
              <View style={styles.cartridgeBody}>
                <View style={styles.cartridgeTop}>
                  <View
                    style={[
                      styles.domainTag,
                      { backgroundColor: palette.bg },
                    ]}
                  >
                    <Text
                      style={[styles.domainTagText, { color: palette.text }]}
                    >
                      {game.primaryCategory === 'Logic & Problem Solving'
                        ? 'Logic'
                        : game.primaryCategory}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.playCircle,
                      {
                        backgroundColor: palette.solid,
                        borderColor: palette.edge,
                      },
                    ]}
                  >
                    <Play size={14} color="#FFFFFF" fill="#FFFFFF" />
                  </View>
                </View>

                <Text style={[styles.gameName, { color: theme.text }]}>
                  {game.name}
                </Text>
                <Text
                  style={[styles.gameDesc, { color: theme.textSecondary }]}
                  numberOfLines={2}
                >
                  {game.description}
                </Text>
              </View>
            </Pressable>
          );
        })}

        {filteredGames.length === 0 ? (
          <ClaySurface radius={22} padding={24} style={styles.emptyBox}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              No cartridges matched “{query}”
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Try clearing your search or tapping another World Portal above.
            </Text>
          </ClaySurface>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 120,
    gap: 14,
  },
  headerBlock: {
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  pageSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  portalRow: {
    gap: 12,
    paddingVertical: 4,
  },
  portalCard: {
    width: 205,
    height: 150,
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 6,
    overflow: 'hidden',
    justifyContent: 'space-between',
    padding: 12,
  },
  portalImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  portalScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 14, 34, 0.38)',
  },
  portalTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  portalCountPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  portalCountText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  portalActivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFE082',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  portalActiveText: {
    color: '#2B1E34',
    fontSize: 10,
    fontWeight: '900',
  },
  portalBottom: {
    gap: 2,
  },
  portalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  portalSubtitle: {
    color: '#F3EEFF',
    fontSize: 11,
    fontWeight: '800',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    paddingVertical: 2,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  countText: {
    fontSize: 12,
    fontWeight: '800',
  },
  resetText: {
    fontSize: 12,
    fontWeight: '900',
  },
  cartridgeList: {
    gap: 12,
  },
  cartridge: {
    flexDirection: 'row',
    borderRadius: 22,
    borderWidth: 2,
    borderBottomWidth: 5,
    overflow: 'hidden',
  },
  cartridgeSpine: {
    width: 12,
  },
  cartridgeBody: {
    flex: 1,
    padding: 14,
    gap: 6,
  },
  cartridgeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  domainTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  domainTagText: {
    fontSize: 11,
    fontWeight: '900',
  },
  playCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameName: {
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  gameDesc: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  emptyBox: {
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '900',
  },
  emptySub: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
});
