/**
 * Brain Training — Celestial Observatory & Mind Atlas Screen.
 *
 * Monument Valley × Alto's Odyssey inspired celestial observatory combining
 * the Skill Rating hero medallion, an 8-axis glowing Celestial Astrolabe radar
 * with interactive realm spotlighting, 7-day luminous energy towers, a 12-week
 * jewel consistency mosaic, and recent expeditions — backed by the canonical
 * local SQLite journal.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ArrowUpRight,
  Calendar,
  Compass,
  Flame,
  Info,
  Layers,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Stop,
} from 'react-native-svg';

import {
  computeComposite,
  levelForXp,
  levelProgress,
  xpForNextLevel,
  xpIntoLevel,
} from '@/rating';
import {
  getGameDefinition,
  getPlayableGames,
  resolveGameMetadata,
} from '@/registry/registry';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import type { DomainName } from '@/theme/tokens';
import { localDateString } from '@/workout/today';
import {
  BRIO_WORLDS,
  getBrioWorldByCategory,
  playerRankForLevel,
  type BrioWorldMeta,
} from '../artwork';
import {
  AnimatedScore,
  BrioPressable,
  BrioScreen,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import { BrioJournalReadState } from '../journal-read-state';
import {
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from '../theme';

const RADAR_BASE_SIZE = 296;
const RADAR_MIN_SIZE = 220;
const RADAR_BASE_MAX_R = 86;
const RADAR_BASE_LABEL_R = 114;
const RADAR_PILL_HEIGHT = 32;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1] as const;
const ASTROLABE_TICKS = 16;
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const BAR_TRACK_HEIGHT = 76;
const ATLAS_DOMAINS: readonly string[] = BRIO_WORLDS.map((world) => world.category);

interface HeatmapCell {
  readonly key: string;
  readonly dateLabel: string;
  readonly practiced: boolean;
  readonly covered: boolean;
  readonly isToday: boolean;
  readonly sessions: number;
}

interface WeekDayBar {
  readonly key: string;
  readonly letter: string;
  readonly dateLabel: string;
  readonly count: number;
  readonly isToday: boolean;
}

function normalizeRatingRadius(rating: number | null): number {
  if (rating === null) return 0.18;
  const ratio = (rating - 400) / 1200;
  return Math.max(0.24, Math.min(1, 0.24 + ratio * 0.76));
}

function polarPoint(
  index: number,
  total: number,
  radius: number,
  center: number,
): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: center + Math.cos(angle) * radius,
    y: center + Math.sin(angle) * radius,
  };
}

function octagonPoints(radius: number, center: number): string {
  return Array.from({ length: 8 }, (_, idx) => {
    const pt = polarPoint(idx, 8, radius, center);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');
}

function starSparklePath(cx: number, cy: number, outerR: number, innerR: number): string {
  return [
    `M ${cx.toFixed(1)} ${(cy - outerR).toFixed(1)}`,
    `L ${(cx + innerR).toFixed(1)} ${(cy - innerR).toFixed(1)}`,
    `L ${(cx + outerR).toFixed(1)} ${cy.toFixed(1)}`,
    `L ${(cx + innerR).toFixed(1)} ${(cy + innerR).toFixed(1)}`,
    `L ${cx.toFixed(1)} ${(cy + outerR).toFixed(1)}`,
    `L ${(cx - innerR).toFixed(1)} ${(cy + innerR).toFixed(1)}`,
    `L ${(cx - outerR).toFixed(1)} ${cy.toFixed(1)}`,
    `L ${(cx - innerR).toFixed(1)} ${(cy - innerR).toFixed(1)}`,
    'Z',
  ].join(' ');
}

function formatShortCalendarDate(date: Date): string {
  try {
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return localDateString(date);
  }
}

function formatRelativeDate(timestamp: number, nowMs: number): string {
  const target = new Date(timestamp);
  const now = new Date(nowMs);
  const todayKey = localDateString(now);
  const targetKey = localDateString(target);
  if (targetKey === todayKey) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (targetKey === localDateString(yesterday)) return 'Yesterday';

  const diffDays = Math.max(1, Math.floor((nowMs - timestamp) / 86_400_000));
  if (diffDays < 7) return `${diffDays}d ago`;

  try {
    return target.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return targetKey;
  }
}

export default function BrioStatsScreen() {
  const t = useBrioTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const hapticsEnabled = useBrioHapticsEnabled();
  const journal = useBrioJournal();
  const d = journal.data;
  const [mountedAt] = useState(Date.now);

  const [selectedDomainKey, setSelectedDomainKey] = useState<DomainName>('memory');
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);
  const [ratingInfoVisible, setRatingInfoVisible] = useState(false);

  const radarSize = Math.max(
    RADAR_MIN_SIZE,
    Math.min(RADAR_BASE_SIZE, Math.floor(windowWidth - 76)),
  );
  const radarCenter = radarSize / 2;
  const radarScale = radarSize / RADAR_BASE_SIZE;
  const radarMaxR = Math.round(RADAR_BASE_MAX_R * radarScale);
  const radarLabelR = Math.round(RADAR_BASE_LABEL_R * radarScale);
  const radarPillWidth = Math.max(56, Math.round(68 * radarScale));

  const nowMs = useMemo(() => {
    const latest = d.recent[0]?.completedAt ?? 0;
    const base = d.loadedAt && d.loadedAt > 0 ? d.loadedAt : mountedAt;
    return Math.max(base, latest);
  }, [d.loadedAt, d.recent, mountedAt]);
  const todayKey = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);

  const level = levelForXp(d.xp);
  const rank = playerRankForLevel(level);
  const progress = levelProgress(d.xp);
  const xpCurrent = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);

  const { bestStreak, activeDays } = useMemo(() => {
    const state = reconstructStreak(d.dates, todayKey, d.covered);
    const liveStreak = effectiveCurrent(state, todayKey);
    const dailyPositiveDays = Object.values(d.dailyCounts ?? {}).filter(
      (count) => typeof count === 'number' && count > 0,
    ).length;
    return {
      bestStreak: Math.max(state.longest, liveStreak),
      activeDays: Math.max(d.dates.length, dailyPositiveDays),
    };
  }, [d.dates, d.covered, d.dailyCounts, todayKey]);

  const ratingByCategory = useMemo(() => {
    const map = new Map<string, { rating: number; sessions: number }>();
    for (const row of d.ratings) {
      if (Number.isFinite(row.rating)) {
        map.set(row.domain, { rating: row.rating, sessions: row.sessions });
      }
    }
    return map;
  }, [d.ratings]);

  const { skillRating, ratedCount } = useMemo(() => {
    let count = 0;

    for (const world of BRIO_WORLDS) {
      const entry = ratingByCategory.get(world.category);
      if (entry && entry.sessions > 0) {
        count += 1;
      }
    }

    if (count === 0) {
      return {
        skillRating: null,
        ratedCount: 0,
      };
    }

    const canonical = computeComposite(d.ratings, ATLAS_DOMAINS, nowMs);
    return {
      skillRating: canonical.composite,
      ratedCount: count,
    };
  }, [d.ratings, nowMs, ratingByCategory]);

  const radarVertices = useMemo(
    () =>
      BRIO_WORLDS.map((world, index) => {
        const entry = ratingByCategory.get(world.category);
        const rated = entry !== undefined && entry.sessions > 0;
        const ratingValue = rated ? Math.round(entry.rating) : null;
        const ratio = normalizeRatingRadius(ratingValue);
        const point = polarPoint(index, BRIO_WORLDS.length, ratio * radarMaxR, radarCenter);
        const outer = polarPoint(index, BRIO_WORLDS.length, radarMaxR, radarCenter);
        const labelPos = polarPoint(index, BRIO_WORLDS.length, radarLabelR, radarCenter);
        return {
          world,
          rating: ratingValue,
          sessions: entry?.sessions ?? 0,
          point,
          outer,
          labelPos,
        };
      }),
    [radarCenter, radarLabelR, radarMaxR, ratingByCategory],
  );

  const polygonPoints = useMemo(
    () => radarVertices.map((v) => `${v.point.x.toFixed(1)},${v.point.y.toFixed(1)}`).join(' '),
    [radarVertices],
  );

  const ringPolygons = useMemo(
    () => RADAR_RINGS.map((ring) => ({ ring, points: octagonPoints(radarMaxR * ring, radarCenter) })),
    [radarCenter, radarMaxR],
  );

  const astrolabeTicks = useMemo(
    () =>
      Array.from({ length: ASTROLABE_TICKS }, (_, idx) => {
        const major = idx % 2 === 0;
        const inner = polarPoint(idx, ASTROLABE_TICKS, radarMaxR + 3.5, radarCenter);
        const outer = polarPoint(idx, ASTROLABE_TICKS, radarMaxR + (major ? 8.5 : 6), radarCenter);
        return { idx, major, inner, outer };
      }),
    [radarCenter, radarMaxR],
  );

  const selectedVertex = useMemo(
    () => radarVertices.find((v) => v.world.key === selectedDomainKey) ?? radarVertices[0],
    [radarVertices, selectedDomainKey],
  );
  const selectedSwatch = t.domains[selectedVertex.world.key];

  const playableByCategory = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const game of getPlayableGames()) {
      const cat = String(game.primaryCategory);
      const list = map.get(cat);
      if (list) {
        list.push(game.id);
      } else {
        map.set(cat, [game.id]);
      }
    }
    return map;
  }, []);

  const { weekBars, weekTotal, weekMax, heatmapWeeks, heatmapCells, practiced12w } = useMemo(() => {
    const activeSet = new Set(d.dates);
    const coveredSet = new Set(d.covered);
    const dailyCounts = d.dailyCounts ?? {};
    const countsByDate = new Map<string, number>();

    for (const item of d.recent) {
      const key = localDateString(new Date(item.completedAt));
      countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
    }

    const bars: WeekDayBar[] = [];
    let totalThisWeek = 0;
    const weekCursor = new Date(nowMs);
    weekCursor.setHours(12, 0, 0, 0);
    for (let offset = 0; offset < 7; offset += 1) {
      const key = localDateString(weekCursor);
      const fromDaily = dailyCounts[key];
      const fromRecent = countsByDate.get(key) ?? 0;
      const count =
        typeof fromDaily === 'number' && fromDaily > 0
          ? fromDaily
          : fromRecent > 0
            ? fromRecent
            : activeSet.has(key)
              ? 1
              : 0;
      totalThisWeek += count;
      bars.unshift({
        key,
        letter: WEEKDAY_LETTERS[weekCursor.getDay()],
        dateLabel: offset === 0 ? 'Today' : formatShortCalendarDate(weekCursor),
        count,
        isToday: offset === 0,
      });
      weekCursor.setDate(weekCursor.getDate() - 1);
    }
    const maxCount = Math.max(1, ...bars.map((b) => b.count));

    const cells: HeatmapCell[] = [];
    const mapCursor = new Date(nowMs);
    mapCursor.setHours(12, 0, 0, 0);
    for (let i = 0; i < 84; i += 1) {
      const key = localDateString(mapCursor);
      const fromDaily = dailyCounts[key];
      const hasDaily = typeof fromDaily === 'number' && fromDaily > 0;
      const practiced = activeSet.has(key) || hasDaily;
      const covered = !practiced && coveredSet.has(key);
      const count = hasDaily
        ? fromDaily
        : (countsByDate.get(key) ?? (practiced ? 1 : 0));
      cells.unshift({
        key,
        dateLabel: i === 0 ? 'Today' : formatShortCalendarDate(mapCursor),
        practiced,
        covered,
        isToday: i === 0,
        sessions: count,
      });
      mapCursor.setDate(mapCursor.getDate() - 1);
    }

    const weeks: HeatmapCell[][] = [];
    for (let w = 0; w < 12; w += 1) {
      weeks.push(cells.slice(w * 7, w * 7 + 7));
    }
    const practicedDays = cells.filter((c) => c.practiced).length;

    return {
      weekBars: bars,
      weekTotal: totalThisWeek,
      weekMax: maxCount,
      heatmapWeeks: weeks,
      heatmapCells: cells,
      practiced12w: practicedDays,
    };
  }, [d.dates, d.covered, d.dailyCounts, d.recent, nowMs]);

  const activeCell = useMemo(() => {
    if (!selectedCellKey) {
      return heatmapCells[heatmapCells.length - 1] ?? null;
    }
    return (
      heatmapCells.find((cell) => cell.key === selectedCellKey) ??
      heatmapCells[heatmapCells.length - 1] ??
      null
    );
  }, [heatmapCells, selectedCellKey]);

  const recentSessions = useMemo(() => d.recent.slice(0, 8), [d.recent]);

  const fireSelectionHaptic = () => {
    if (hapticsEnabled && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const handleSelectDomain = (world: BrioWorldMeta) => {
    fireSelectionHaptic();
    setSelectedDomainKey(world.key);
  };

  const handleSelectCell = (cellKey: string) => {
    fireSelectionHaptic();
    setSelectedCellKey(cellKey);
  };

  const handleExploreSelectedRealm = () => {
    const games = playableByCategory.get(selectedVertex.world.category);
    if (games && games.length > 0) {
      const lastPlayed = d.recentGameIds[0];
      const chosen = games.find((id) => id !== lastPlayed) ?? games[0];
      router.push(`/game/${encodeURIComponent(chosen)}`);
      return;
    }
    router.replace('/games');
  };

  const activeCellStatus = activeCell
    ? activeCell.practiced
      ? activeCell.sessions > 1
        ? `${activeCell.sessions} sessions`
        : 'Practiced'
      : activeCell.covered
        ? 'Streak protected'
        : activeCell.isToday
          ? 'Not yet trained'
          : 'Rest day'
    : '';

  const activeCellDotColor = activeCell
    ? activeCell.practiced
      ? activeCell.sessions >= 3
        ? t.dark
          ? '#FFD166'
          : t.amber
        : t.mint
      : activeCell.covered
        ? t.sky
        : activeCell.isToday
          ? t.primary
          : t.inkMuted
    : t.inkMuted;

  const goldRing = t.dark ? 'rgba(255, 214, 130, 0.28)' : 'rgba(182, 126, 46, 0.28)';
  const goldRingOuter = t.dark ? 'rgba(255, 214, 130, 0.48)' : 'rgba(182, 126, 46, 0.46)';
  const starRay = t.dark ? 'rgba(176, 208, 255, 0.20)' : 'rgba(122, 110, 148, 0.22)';
  const polyHaloColor = t.dark ? '#3FE0EE' : t.primary;
  const heroScoreColor = t.dark ? '#FFF5DC' : t.ink;

  return (
    <BrioScreen scene="observatory">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 118, 118) },
        ]}>
        <View style={styles.column}>
          <BrioJournalReadState state={journal} testIDPrefix="progress">
          {/* 1. Observatory Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleGroup}>
              <View
                style={[
                  styles.observatoryCrest,
                  {
                    backgroundColor: t.cardGlassStrong,
                    borderColor: t.dark ? 'rgba(255, 214, 130, 0.34)' : t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <Compass
                  size={17}
                  color={t.dark ? '#FFD166' : t.primary}
                  strokeWidth={2.2}
                />
              </View>
              <Text
                style={[
                  styles.headerTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}
                testID="brio-stats-title">
                Mind Atlas
              </Text>
            </View>

            <ThemeSwitchPill />
          </View>

          {/* 2. Hero Skill Rating Card */}
          <TactileCard
            padding={20}
            radius={24}
            backgroundColor={t.cardGlass}
            borderColor={t.dark ? 'rgba(255, 214, 130, 0.24)' : t.border}
            testID="brio-hero-index-card">
            <View style={styles.heroTopRow}>
              <View style={styles.heroScoreCol}>
                <View style={styles.eyebrowRow}>
                  <Sparkles
                    size={12}
                    color={t.dark ? '#FFD166' : t.amber}
                    strokeWidth={2.4}
                  />
                  <Text
                    style={[
                      styles.heroEyebrow,
                      {
                        color: t.dark ? '#FFD682' : t.amberText,
                        fontFamily: BrioFonts.sans,
                      },
                    ]}>
                    Skill Rating
                  </Text>
                  <Pressable
                    onPress={() => {
                      fireSelectionHaptic();
                      setRatingInfoVisible(true);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="How Practice and Ratings Work"
                    testID="brio-rating-info-btn"
                    style={({ pressed }) => [
                      styles.ratingInfoPill,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                      pressed && styles.pressedFade,
                    ]}>
                    <Info size={12} color={t.inkSecondary} strokeWidth={2.2} />
                  </Pressable>
                </View>

                <View style={styles.heroScoreLine} testID="brio-index-value">
                  {skillRating !== null ? (
                    <AnimatedScore
                      value={skillRating}
                      style={[
                        styles.heroScoreNum,
                        { color: heroScoreColor, fontFamily: BrioFonts.monoBold },
                      ]}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.heroScoreNum,
                        { color: heroScoreColor, fontFamily: BrioFonts.monoBold },
                      ]}>
                      —
                    </Text>
                  )}
                </View>

                <View
                  style={[
                    styles.levelBadge,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: t.dark
                        ? 'rgba(255, 214, 130, 0.34)'
                        : hexAlpha(t.amber, 0.28),
                    },
                  ]}
                  testID="brio-level-badge">
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.levelBadgeText,
                      { color: t.amberText, fontFamily: BrioFonts.semibold },
                    ]}>
                    Level {level} · {rank}
                  </Text>
                </View>
              </View>

              <BrioPressable
                onPress={() => router.push('/progress-detail')}
                accessibilityLabel="Open detailed training stats"
                testID="brio-stats-details-pill"
                style={[
                  styles.detailsTactileBtn,
                  {
                    backgroundColor: t.cardGlassStrong,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <Text
                  style={[
                    styles.detailsTactileText,
                    { color: t.ink, fontFamily: BrioFonts.semibold },
                  ]}>
                  Details
                </Text>
                <ArrowUpRight
                  size={14}
                  color={t.primarySoftText}
                  strokeWidth={2.4}
                />
              </BrioPressable>
            </View>

            {/* Gleaming XP Progress Strip */}
            <View style={styles.xpBlock}>
              <View style={styles.xpLabelRow}>
                <Text
                  style={[
                    styles.xpLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Next Rank
                </Text>
                <Text
                  style={[
                    styles.xpNumbers,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {xpCurrent.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                </Text>
              </View>
              <ShinyProgressBar
                progress={progress}
                color={t.dark ? '#FFD166' : t.primary}
                height={8}
              />
            </View>

            {/* 3 Jewel-Toned Mini Stat Pills */}
            <View style={styles.metricRow}>
              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.skySoft,
                    borderColor: t.dark
                      ? 'rgba(79, 224, 238, 0.28)'
                      : hexAlpha(t.sky, 0.24),
                  },
                ]}
                testID="brio-stat-sessions">
                <Layers size={13} color={t.skyText} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.skyText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {d.totalSessions.toLocaleString()}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.metricLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {d.totalSessions === 1 ? 'Session' : 'Sessions'}
                </Text>
              </View>

              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.mintSoft,
                    borderColor: t.dark
                      ? 'rgba(124, 242, 202, 0.28)'
                      : hexAlpha(t.mint, 0.24),
                  },
                ]}
                testID="brio-stat-worlds">
                <Calendar size={13} color={t.mintText} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.mintText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {activeDays.toLocaleString()}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.metricLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {activeDays === 1 ? 'Active Day' : 'Active Days'}
                </Text>
              </View>

              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: t.dark
                      ? 'rgba(255, 214, 130, 0.30)'
                      : hexAlpha(t.amber, 0.26),
                  },
                ]}
                testID="brio-stat-streak">
                <Flame size={13} color={t.amberText} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.amberText, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {bestStreak}d
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.metricLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Best Streak
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* 3. The Star Constellation Mind Map (8-Axis Celestial Astrolabe) */}
          <TactileCard
            padding={18}
            radius={24}
            backgroundColor={t.cardGlass}
            borderColor={t.dark ? 'rgba(168, 200, 255, 0.24)' : t.border}
            testID="brio-mind-map-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Star Constellation
              </Text>
              <View
                style={[
                  styles.realmCountPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.cardMeta,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  {ratedCount}/8 realms
                </Text>
              </View>
            </View>

            {/* Responsive Glowing Celestial Astrolabe */}
            <View style={styles.radarHost} testID="brio-mind-map-radar">
              <View
                style={[styles.radarStage, { width: radarSize, height: radarSize }]}
                testID="brio-mind-map-stage">
                <Svg
                  width={radarSize}
                  height={radarSize}
                  viewBox={`0 0 ${radarSize} ${radarSize}`}>
                  <Defs>
                    <RadialGradient
                      id="astrolabeCoreGlow"
                      cx="50%"
                      cy="50%"
                      r="50%">
                      <Stop
                        offset="0%"
                        stopColor={t.dark ? '#FFD166' : '#E07A2F'}
                        stopOpacity={t.dark ? 0.22 : 0.14}
                      />
                      <Stop
                        offset="55%"
                        stopColor={t.dark ? '#3FE0EE' : '#0E97A8'}
                        stopOpacity={t.dark ? 0.12 : 0.08}
                      />
                      <Stop offset="100%" stopColor={t.primary} stopOpacity={0} />
                    </RadialGradient>

                    <LinearGradient
                      id="constellationFillGrad"
                      x1="0%"
                      y1="0%"
                      x2="100%"
                      y2="100%">
                      <Stop
                        offset="0%"
                        stopColor="#FFD166"
                        stopOpacity={t.dark ? 0.34 : 0.24}
                      />
                      <Stop
                        offset="52%"
                        stopColor="#3FE0EE"
                        stopOpacity={t.dark ? 0.28 : 0.22}
                      />
                      <Stop
                        offset="100%"
                        stopColor={t.primary}
                        stopOpacity={t.dark ? 0.32 : 0.24}
                      />
                    </LinearGradient>

                    <LinearGradient
                      id="constellationStrokeGrad"
                      x1="0%"
                      y1="0%"
                      x2="100%"
                      y2="100%">
                      <Stop offset="0%" stopColor={t.dark ? '#FFD166' : '#D47E1E'} />
                      <Stop offset="50%" stopColor={t.dark ? '#3FE0EE' : '#0E97A8'} />
                      <Stop offset="100%" stopColor={t.primary} />
                    </LinearGradient>
                  </Defs>

                  {/* Soft Celestial Nebula Halo */}
                  <Circle
                    cx={radarCenter}
                    cy={radarCenter}
                    r={radarMaxR + 6}
                    fill="url(#astrolabeCoreGlow)"
                  />

                  {/* Outer Engraved Golden Astrolabe Bezel + Calibration Ticks */}
                  <Circle
                    cx={radarCenter}
                    cy={radarCenter}
                    r={radarMaxR + 3.5}
                    fill="none"
                    stroke={goldRingOuter}
                    strokeWidth={1.1}
                  />
                  <Circle
                    cx={radarCenter}
                    cy={radarCenter}
                    r={radarMaxR * 0.62}
                    fill="none"
                    stroke={goldRing}
                    strokeWidth={0.9}
                    strokeDasharray="3 4"
                  />

                  {astrolabeTicks.map((tick) => (
                    <Line
                      key={`tick-${tick.idx}`}
                      x1={tick.inner.x}
                      y1={tick.inner.y}
                      x2={tick.outer.x}
                      y2={tick.outer.y}
                      stroke={tick.major ? goldRingOuter : goldRing}
                      strokeWidth={tick.major ? 1.2 : 0.85}
                      strokeLinecap="round"
                    />
                  ))}

                  {/* Concentric Astrolabe Circles & Fine Octagonal Webs */}
                  {RADAR_RINGS.map((ring) => (
                    <Circle
                      key={`c-ring-${ring}`}
                      cx={radarCenter}
                      cy={radarCenter}
                      r={radarMaxR * ring}
                      fill="none"
                      stroke={ring === 1 ? goldRingOuter : goldRing}
                      strokeWidth={ring === 1 ? 1.15 : 0.85}
                    />
                  ))}

                  {ringPolygons.map(({ ring, points }) =>
                    ring === 0.5 || ring === 1 ? (
                      <Polygon
                        key={`oct-${ring}`}
                        points={points}
                        fill="none"
                        stroke={starRay}
                        strokeWidth={0.75}
                      />
                    ) : null,
                  )}

                  {/* 8 Radial Compass Rays */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const rayAccent = t.dark ? v.world.glowHex : t.domains[v.world.key].accent;
                    return (
                      <Line
                        key={`spoke-${v.world.key}`}
                        x1={radarCenter}
                        y1={radarCenter}
                        x2={v.outer.x}
                        y2={v.outer.y}
                        stroke={isSelected ? rayAccent : starRay}
                        strokeWidth={isSelected ? 1.8 : 0.95}
                        strokeOpacity={isSelected ? 0.92 : 1}
                      />
                    );
                  })}

                  {/* Central Astrolabe Pivot Star */}
                  <Circle
                    cx={radarCenter}
                    cy={radarCenter}
                    r={3.2}
                    fill={t.dark ? '#FFD166' : t.amber}
                    opacity={0.7}
                  />

                  {/* Soft Outer Glow Halo of the Constellation Polygon */}
                  <Polygon
                    points={polygonPoints}
                    fill="none"
                    stroke={polyHaloColor}
                    strokeWidth={6}
                    strokeOpacity={t.dark ? 0.22 : 0.14}
                    strokeLinejoin="round"
                  />

                  {/* Luminous Harmonic Constellation Polygon */}
                  <Polygon
                    points={polygonPoints}
                    fill="url(#constellationFillGrad)"
                    stroke="url(#constellationStrokeGrad)"
                    strokeWidth={2.2}
                    strokeLinejoin="round"
                  />

                  {/* Illuminated Star-Sparkle Vertex Dots */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const swatch = t.domains[v.world.key];
                    const starColor = t.dark ? v.world.glowHex : swatch.accent;
                    return (
                      <G key={`star-${v.world.key}`}>
                        {isSelected ? (
                          <>
                            <Circle
                              cx={v.point.x}
                              cy={v.point.y}
                              r={13}
                              fill={starColor}
                              opacity={t.dark ? 0.26 : 0.18}
                            />
                            <Path
                              d={starSparklePath(v.point.x, v.point.y, 10.5, 2.8)}
                              fill={t.dark ? '#FFF6D6' : starColor}
                              opacity={0.95}
                            />
                          </>
                        ) : v.rating !== null ? (
                          <Path
                            d={starSparklePath(v.point.x, v.point.y, 6.2, 1.8)}
                            fill={starColor}
                            opacity={0.75}
                          />
                        ) : null}

                        <Circle
                          cx={v.point.x}
                          cy={v.point.y}
                          r={isSelected ? 4.4 : 3.3}
                          fill={starColor}
                          stroke={t.dark ? '#FFF9EA' : '#FFFFFF'}
                          strokeWidth={isSelected ? 1.8 : 1.3}
                        />
                      </G>
                    );
                  })}
                </Svg>

                {/* Non-Overlapping Perimeter Interactive Domain Buttons */}
                {radarVertices.map((v) => {
                  const isSelected = v.world.key === selectedVertex.world.key;
                  const swatch = t.domains[v.world.key];
                  return (
                    <Pressable
                      key={`hit-l-${v.world.key}`}
                      onPress={() => handleSelectDomain(v.world)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${v.world.name}`}
                      accessibilityState={{ selected: isSelected }}
                      testID={`brio-radar-vertex-${v.world.key}`}
                      style={({ pressed }) => [
                        styles.radarPerimeterBtn,
                        {
                          width: radarPillWidth,
                          height: RADAR_PILL_HEIGHT,
                          left: v.labelPos.x - radarPillWidth / 2,
                          top: v.labelPos.y - RADAR_PILL_HEIGHT / 2,
                          backgroundColor: isSelected ? swatch.soft : t.surfaceAlt,
                          borderColor: isSelected ? swatch.accent : t.border,
                        },
                        pressed && styles.pressedFade,
                      ]}>
                      <View
                        style={[
                          styles.radarPerimeterDot,
                          {
                            backgroundColor: t.dark ? v.world.glowHex : swatch.accent,
                          },
                        ]}
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.82}
                        style={[
                          styles.radarLabelText,
                          {
                            color: isSelected ? swatch.softText : t.inkSecondary,
                            fontWeight: isSelected ? '700' : '600',
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {v.world.shortName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Realm Inspector Card */}
            <View
              style={[
                styles.inspectorCard,
                {
                  backgroundColor: t.dark
                    ? hexAlpha(selectedVertex.world.darkBg, 0.84)
                    : selectedSwatch.soft,
                  borderColor: selectedSwatch.softBorder,
                },
              ]}
              testID="brio-domain-spotlight">
              <View style={styles.inspectorTopRow}>
                <View
                  style={[
                    styles.inspectorArtWrap,
                    {
                      borderColor: selectedSwatch.accent,
                      backgroundColor: t.surface,
                    },
                  ]}>
                  <Image
                    source={selectedVertex.world.art}
                    style={styles.inspectorArt}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>

                <View style={styles.inspectorInfo}>
                  <View style={styles.inspectorTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.inspectorRealmTitle,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {selectedVertex.world.realmTitle}
                    </Text>
                    <View
                      style={[
                        styles.inspectorDomainPill,
                        {
                          backgroundColor: t.dark
                            ? 'rgba(255, 255, 255, 0.10)'
                            : 'rgba(255, 255, 255, 0.78)',
                          borderColor: selectedSwatch.softBorder,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.inspectorDomainText,
                          { color: selectedSwatch.softText, fontFamily: BrioFonts.semibold },
                        ]}>
                        {selectedVertex.world.name}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.inspectorMetaRow}>
                    <Text
                      style={[
                        styles.inspectorRating,
                        { color: t.ink, fontFamily: BrioFonts.monoBold },
                      ]}
                      testID="brio-spotlight-rating">
                      {selectedVertex.rating !== null
                        ? selectedVertex.rating.toLocaleString()
                        : 'Unrated'}
                    </Text>
                    <Text
                      style={[
                        styles.inspectorSessions,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      · {selectedVertex.sessions}{' '}
                      {selectedVertex.sessions === 1 ? 'session' : 'sessions'}
                    </Text>
                  </View>
                </View>
              </View>

              <TactileButton
                label="Explore Realm"
                compact
                tone="custom"
                fillColor={selectedSwatch.accent}
                lipColor={selectedSwatch.lip}
                inkColor={selectedSwatch.onAccent}
                rightIcon={<ArrowUpRight size={15} color={selectedSwatch.onAccent} strokeWidth={2.4} />}
                onPress={handleExploreSelectedRealm}
                testID={`brio-train-domain-${selectedVertex.world.key}`}
                accessibilityLabel={`Explore ${selectedVertex.world.realmTitle}`}
              />
            </View>
          </TactileCard>

          {/* 4. 7-Day Energy Towers + 12-Week Jewel Mosaic */}
          <TactileCard
            padding={20}
            radius={24}
            backgroundColor={t.cardGlass}
            testID="brio-activity-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Energy & Rhythm
              </Text>
              <Text
                style={[
                  styles.cardMeta,
                  { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                ]}>
                {weekTotal} {weekTotal === 1 ? 'session' : 'sessions'} · 7d
              </Text>
            </View>

            {/* Glowing 7-Day Energy Towers */}
            <View style={styles.weekBarStrip} testID="brio-week-bars">
              {weekBars.map((day) => {
                const fillHeight =
                  day.count > 0
                    ? Math.max(12, Math.round((day.count / weekMax) * BAR_TRACK_HEIGHT))
                    : 0;
                const towerFill = day.isToday
                  ? t.primary
                  : t.dark
                    ? '#23B8C9'
                    : t.sky;

                return (
                  <View key={day.key} style={styles.weekBarCol}>
                    <Text
                      style={[
                        styles.weekBarCount,
                        {
                          color:
                            day.count > 0
                              ? day.isToday
                                ? t.primarySoftText
                                : t.inkSecondary
                              : 'transparent',
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      {day.count > 0 ? day.count : '0'}
                    </Text>

                    <View
                      style={[
                        styles.weekBarTrack,
                        {
                          backgroundColor: t.track,
                          borderColor: day.isToday
                            ? hexAlpha(t.primary, t.dark ? 0.65 : 0.45)
                            : 'transparent',
                          borderWidth: day.isToday ? 1.2 : 0,
                        },
                      ]}>
                      {fillHeight > 0 ? (
                        <View
                          style={[
                            styles.weekBarFill,
                            {
                              height: fillHeight,
                              backgroundColor: towerFill,
                            },
                          ]}>
                          <View
                            style={[
                              styles.weekBarCapGleam,
                              {
                                backgroundColor: day.isToday
                                  ? 'rgba(255, 232, 180, 0.72)'
                                  : 'rgba(255, 255, 255, 0.42)',
                              },
                            ]}
                          />
                        </View>
                      ) : null}
                    </View>

                    <Text
                      style={[
                        styles.weekDayLetter,
                        {
                          color: day.isToday ? t.primarySoftText : t.inkMuted,
                          fontWeight: day.isToday ? '700' : '600',
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {day.letter}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={[styles.cardDivider, { backgroundColor: t.border }]} />

            {/* 12-Week Jewel Mosaic Header + Interactive Day Readout */}
            <View style={styles.heatmapHeaderRow}>
              <Text
                style={[
                  styles.heatmapLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.semibold },
                ]}>
                12 weeks · {practiced12w}d active
              </Text>

              {activeCell ? (
                <View
                  style={[
                    styles.cellStatusPill,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}
                  testID="brio-heatmap-status-pill">
                  <View
                    style={[
                      styles.cellStatusDot,
                      { backgroundColor: activeCellDotColor },
                    ]}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.cellStatusText,
                      { color: t.ink, fontFamily: BrioFonts.sans },
                    ]}>
                    {activeCell.dateLabel} · {activeCellStatus}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* 12×7 Vibrant Jewel Consistency Mosaic */}
            <View style={styles.heatmapMatrix} testID="brio-heatmap-grid">
              {heatmapWeeks.map((week, weekIdx) => (
                <View key={`wk-${weekIdx}`} style={styles.heatmapColumn}>
                  {week.map((cell) => {
                    const isSelected = activeCell?.key === cell.key;
                    const isTodayPending = cell.isToday && !cell.practiced && !cell.covered;
                    const fillColor = cell.practiced
                      ? cell.sessions >= 3
                        ? t.dark
                          ? '#FFD166'
                          : '#E08620'
                        : cell.sessions === 2
                          ? t.dark
                            ? '#29CFA8'
                            : '#15A87E'
                          : t.mint
                      : cell.covered
                        ? t.sky
                        : t.track;

                    return (
                      <Pressable
                        key={cell.key}
                        onPress={() => handleSelectCell(cell.key)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`${cell.dateLabel}, ${
                          cell.practiced
                            ? 'practiced'
                            : cell.covered
                              ? 'streak protected'
                              : isTodayPending
                                ? 'today pending'
                                : 'rest day'
                        }`}
                        accessibilityState={{ selected: isSelected }}
                        testID={`brio-heatmap-cell-${cell.key}`}
                        style={[
                          styles.heatmapCell,
                          {
                            backgroundColor: fillColor,
                            borderColor: isSelected
                              ? t.ink
                              : isTodayPending
                                ? t.primary
                                : 'transparent',
                            borderWidth: isSelected ? 1.5 : isTodayPending ? 1.2 : 0,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          </TactileCard>

          {/* 5. Recent Expeditions */}
          <View style={styles.feedHeaderRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Recent Expeditions
            </Text>
            {recentSessions.length > 0 ? (
              <BrioPressable
                onPress={() => router.push('/progress-detail')}
                accessibilityLabel="See all sessions"
                style={styles.seeAllBtn}>
                <Text
                  style={[
                    styles.seeAllText,
                    { color: t.primarySoftText, fontFamily: BrioFonts.semibold },
                  ]}>
                  See all
                </Text>
              </BrioPressable>
            ) : null}
          </View>

          {recentSessions.length === 0 ? (
            <TactileCard
              padding={22}
              radius={24}
              backgroundColor={t.cardGlass}
              testID="brio-stats-empty">
              <View style={styles.emptyWrap}>
                <Text
                  style={[
                    styles.emptyTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  No expeditions yet
                </Text>
                <Text
                  style={[
                    styles.emptyCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Complete a stage to illuminate your Star Constellation.
                </Text>
                <TactileButton
                  label="Start Training"
                  tone="primary"
                  compact
                  onPress={() => router.replace('/games')}
                  testID="brio-stats-empty-cta"
                />
              </View>
            </TactileCard>
          ) : (
            <TactileCard
              padding={0}
              radius={24}
              backgroundColor={t.cardGlass}
              style={styles.sessionListCard}
              testID="brio-recent-sessions">
              {recentSessions.map((item, idx) => {
                const meta = resolveGameMetadata(item.gameId);
                const world = getBrioWorldByCategory(meta?.primaryCategory);
                const swatch = t.domains[world.key];
                const rawNorm = Number.isFinite(item.normalizedResult)
                  ? item.normalizedResult
                  : 0;
                const scorePct = Math.max(0, Math.min(100, Math.round(rawNorm * 100)));
                const isLast = idx === recentSessions.length - 1;
                const scorePillBg =
                  scorePct >= 80
                    ? t.mintSoft
                    : scorePct >= 55
                      ? t.skySoft
                      : t.surfaceAlt;
                const scorePillText =
                  scorePct >= 80
                    ? t.mintText
                    : scorePct >= 55
                      ? t.skyText
                      : t.inkSecondary;

                const isPlayable = Boolean(getGameDefinition(item.gameId));
                const destination = isPlayable
                  ? (`/game-detail/${encodeURIComponent(item.gameId)}` as const)
                  : (`/progress-game?gameId=${encodeURIComponent(item.gameId)}` as const);

                return (
                  <Pressable
                    key={item.id}
                    onPress={() => router.push(destination)}
                    accessibilityRole="button"
                    accessibilityLabel={`${meta?.name ?? item.gameId}, ${scorePct} percent`}
                    testID={`brio-session-row-${item.id}`}
                    style={({ pressed }) => [
                      styles.sessionRow,
                      !isLast && {
                        borderBottomWidth: 1,
                        borderBottomColor: t.border,
                      },
                      pressed && { backgroundColor: t.surfaceAlt },
                    ]}>
                    <View
                      style={[
                        styles.sessionArtWrap,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: swatch.softBorder,
                        },
                      ]}>
                      <Image
                        source={world.art}
                        style={styles.sessionArt}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>

                    <View style={styles.sessionInfo}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.sessionTitle,
                          { color: t.ink, fontFamily: BrioFonts.display },
                        ]}>
                        {meta?.name ?? item.gameId}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.sessionDate,
                          { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        {world.realmTitle} · {formatRelativeDate(item.completedAt, nowMs)}
                      </Text>
                    </View>

                    <View style={styles.sessionScoreCol}>
                      <View
                        style={[
                          styles.sessionScorePill,
                          {
                            backgroundColor: scorePillBg,
                            borderColor: t.border,
                          },
                        ]}>
                        <Text
                          style={[
                            styles.sessionScorePct,
                            { color: scorePillText, fontFamily: BrioFonts.monoBold },
                          ]}>
                          {scorePct}%
                        </Text>
                      </View>
                      {typeof item.xp === 'number' && item.xp > 0 ? (
                        <Text
                          style={[
                            styles.sessionXp,
                            { color: t.inkMuted, fontFamily: BrioFonts.mono },
                          ]}>
                          +{item.xp} XP
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </TactileCard>
          )}
          </BrioJournalReadState>
        </View>
      </ScrollView>

      <Modal
        transparent
        animationType="fade"
        visible={ratingInfoVisible}
        onRequestClose={() => setRatingInfoVisible(false)}>
        <View style={styles.infoModalOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close rating info"
            onPress={() => setRatingInfoVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.infoModalCard,
              {
                backgroundColor: t.surface,
                borderColor: t.border,
              },
            ]}
            testID="brio-rating-info-modal">
            <View style={styles.infoModalHeader}>
              <Text
                style={[
                  styles.infoModalTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}
                testID="brio-rating-info-title">
                How Practice &amp; Ratings Work
              </Text>
              <Pressable
                onPress={() => setRatingInfoVisible(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
                testID="brio-rating-info-x"
                style={[
                  styles.infoModalCloseIcon,
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <X size={16} color={t.inkSecondary} strokeWidth={2.2} />
              </Pressable>
            </View>

            <View style={styles.infoModalBody}>
              <View style={styles.infoPoint}>
                <Text
                  style={[
                    styles.infoPointHeading,
                    { color: t.ink, fontFamily: BrioFonts.semibold },
                  ]}>
                  Task proficiency, not IQ
                </Text>
                <Text
                  style={[
                    styles.infoPointCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Ratings track your skill on these specific exercises across 8 domains (starting from 1,000). They are not medical, diagnostic, or general IQ scores.
                </Text>
              </View>

              <View style={styles.infoPoint}>
                <Text
                  style={[
                    styles.infoPointHeading,
                    { color: t.ink, fontFamily: BrioFonts.semibold },
                  ]}>
                  Adaptive challenge zone
                </Text>
                <Text
                  style={[
                    styles.infoPointCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Adaptive mode adjusts difficulty step by step to keep runs rewarding and well-matched. Fixed easier modes cap rating upside so higher ratings reflect harder play.
                </Text>
              </View>

              <View style={styles.infoPoint}>
                <Text
                  style={[
                    styles.infoPointHeading,
                    { color: t.ink, fontFamily: BrioFonts.semibold },
                  ]}>
                  Balanced across all 8 realms
                </Text>
                <Text
                  style={[
                    styles.infoPointCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Your Skill Rating averages all 8 realms (unplayed realms count at 1,000), so exploring a new realm never penalizes your score, and breaks never decay your ratings.
                </Text>
              </View>
            </View>

            <TactileButton
              label="Got it"
              tone="primary"
              compact
              onPress={() => setRatingInfoVisible(false)}
              testID="brio-rating-info-close"
            />
          </View>
        </View>
      </Modal>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  column: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 16,
  },

  /* Header */
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 2,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  observatoryCrest: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.6,
  },

  /* Hero Celestial Index Card */
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroScoreCol: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.3,
    textTransform: 'uppercase',
  },
  ratingInfoPill: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  heroScoreLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 1,
  },
  heroScoreNum: {
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '800',
    letterSpacing: -1.4,
    fontVariant: ['tabular-nums'],
  },
  levelBadge: {
    marginTop: 4,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  levelBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  detailsTactileBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  detailsTactileText: {
    fontSize: 13,
    fontWeight: '700',
  },
  xpBlock: {
    marginTop: 16,
    gap: 7,
  },
  xpLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  xpLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  xpNumbers: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metricRow: {
    flexDirection: 'row',
    gap: 9,
    marginTop: 16,
  },
  metricCell: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
  },
  metricValue: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
  },

  /* Shared Card Header */
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  realmCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  cardMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  /* Star Constellation Astrolabe */
  radarHost: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  radarStage: {
    position: 'relative',
  },
  radarPerimeterBtn: {
    position: 'absolute',
    width: 68,
    height: RADAR_PILL_HEIGHT,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  radarPerimeterDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    flexShrink: 0,
  },
  radarLabelText: {
    fontSize: 10,
    letterSpacing: -0.15,
    flexShrink: 1,
  },
  pressedFade: {
    opacity: 0.78,
  },

  /* Realm Inspector Card */
  inspectorCard: {
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  inspectorTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  inspectorArtWrap: {
    width: 60,
    height: 60,
    borderRadius: 15,
    borderWidth: 1.5,
    overflow: 'hidden',
    flexShrink: 0,
  },
  inspectorArt: {
    width: '100%',
    height: '100%',
  },
  inspectorInfo: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  inspectorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inspectorRealmTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.25,
    flexShrink: 1,
  },
  inspectorDomainPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  inspectorDomainText: {
    fontSize: 11,
    fontWeight: '700',
  },
  inspectorMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  inspectorRating: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  inspectorSessions: {
    fontSize: 12.5,
    fontWeight: '400',
  },

  /* 7-Day Energy Towers + 12-Week Jewel Mosaic */
  weekBarStrip: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 16,
  },
  weekBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  weekBarCount: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  weekBarTrack: {
    width: 26,
    height: BAR_TRACK_HEIGHT,
    borderRadius: 10,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  weekBarFill: {
    width: '100%',
    borderRadius: 9,
    overflow: 'hidden',
  },
  weekBarCapGleam: {
    height: 3,
    marginTop: 2,
    marginHorizontal: 4,
    borderRadius: 999,
  },
  weekDayLetter: {
    fontSize: 12,
  },
  cardDivider: {
    height: 1,
    width: '100%',
    marginVertical: 16,
  },
  heatmapHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  heatmapLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 0,
  },
  cellStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 1,
  },
  cellStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  cellStatusText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  heatmapMatrix: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  heatmapColumn: {
    flex: 1,
    gap: 4,
    alignItems: 'center',
  },
  heatmapCell: {
    width: '100%',
    aspectRatio: 1,
    maxWidth: 22,
    borderRadius: 5,
  },

  /* Recent Expeditions */
  feedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  seeAllBtn: {
    minHeight: 40,
    paddingVertical: 4,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  seeAllText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  emptyWrap: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyCopy: {
    fontSize: 13,
    fontWeight: '400',
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 280,
    marginBottom: 6,
  },
  sessionListCard: {
    overflow: 'hidden',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  sessionArtWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.2,
    overflow: 'hidden',
    flexShrink: 0,
  },
  sessionArt: {
    width: '100%',
    height: '100%',
  },
  sessionInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sessionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  sessionDate: {
    fontSize: 12,
    fontWeight: '400',
  },
  sessionScoreCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 3,
    flexShrink: 0,
  },
  sessionScorePill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  sessionScorePct: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sessionXp: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  /* How Practice & Ratings Work Modal */
  infoModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(10, 14, 24, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  infoModalCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 16,
  },
  infoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoModalTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  infoModalCloseIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoModalBody: {
    gap: 12,
  },
  infoPoint: {
    gap: 3,
  },
  infoPointHeading: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  infoPointCopy: {
    fontSize: 13,
    lineHeight: 19,
  },
});
