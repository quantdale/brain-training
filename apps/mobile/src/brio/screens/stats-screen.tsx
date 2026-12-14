/**
 * BRIO — Stats & Mind Map Screen.
 *
 * Peak's iconic 8-axis octagonal Mind Map, Elevate's crisp skill spotlight,
 * and Drops' colorful weekly bar strip + 12-week streak heatmap — all backed
 * by the canonical local SQLite journal.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ArrowUpRight,
  Award,
  Compass,
  Flame,
  Play,
  Sparkles,
  TrendingUp,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';

import {
  levelForXp,
  levelProgress,
  xpForNextLevel,
  xpIntoLevel,
} from '@/rating';
import { getPlayableGames, resolveGameMetadata } from '@/registry/registry';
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
  PipCompanion,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import {
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from '../theme';

const RADAR_SIZE = 304;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_MAX_R = 96;
const RADAR_LABEL_R = 123;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1] as const;
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const BAR_TRACK_HEIGHT = 72;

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

function polarPoint(index: number, total: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: RADAR_CENTER + Math.cos(angle) * radius,
    y: RADAR_CENTER + Math.sin(angle) * radius,
  };
}

function octagonPoints(radius: number): string {
  return Array.from({ length: 8 }, (_, idx) => {
    const pt = polarPoint(idx, 8, radius);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');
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
  const hapticsEnabled = useBrioHapticsEnabled();
  const { data: d } = useBrioJournal();

  const [selectedDomainKey, setSelectedDomainKey] = useState<DomainName>('memory');
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);

  const nowMs = useMemo(() => {
    const latest = d.recent[0]?.completedAt ?? 0;
    return Math.max(Date.now(), latest, d.dates.length >= 0 ? 0 : 0);
  }, [d.recent, d.dates.length]);
  const todayKey = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);

  const level = levelForXp(d.xp);
  const rank = playerRankForLevel(level);
  const progress = levelProgress(d.xp);
  const xpCurrent = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);

  const currentStreak = useMemo(() => {
    const state = reconstructStreak(d.dates, todayKey, d.covered);
    return effectiveCurrent(state, todayKey);
  }, [d.dates, d.covered, todayKey]);

  const ratingByCategory = useMemo(() => {
    const map = new Map<string, { rating: number; sessions: number }>();
    for (const row of d.ratings) {
      if (Number.isFinite(row.rating)) {
        map.set(row.domain, { rating: row.rating, sessions: row.sessions });
      }
    }
    return map;
  }, [d.ratings]);

  const { brioIndex, ratedCount, maxRatedScore, minRatedScore } = useMemo(() => {
    let sum = 0;
    let count = 0;
    let highest = -Infinity;
    let lowest = Infinity;

    for (const world of BRIO_WORLDS) {
      const entry = ratingByCategory.get(world.category);
      if (entry && entry.sessions > 0) {
        const rounded = Math.round(entry.rating);
        sum += entry.rating;
        count += 1;
        if (rounded > highest) highest = rounded;
        if (rounded < lowest) lowest = rounded;
      }
    }

    return {
      brioIndex: count > 0 ? Math.round(sum / count) : null,
      ratedCount: count,
      maxRatedScore: count > 0 ? highest : null,
      minRatedScore: count > 0 ? lowest : null,
    };
  }, [ratingByCategory]);

  const radarVertices = useMemo(
    () =>
      BRIO_WORLDS.map((world, index) => {
        const entry = ratingByCategory.get(world.category);
        const rated = entry !== undefined && entry.sessions > 0;
        const ratingValue = rated ? Math.round(entry.rating) : null;
        const ratio = normalizeRatingRadius(ratingValue);
        const point = polarPoint(index, BRIO_WORLDS.length, ratio * RADAR_MAX_R);
        const outer = polarPoint(index, BRIO_WORLDS.length, RADAR_MAX_R);
        const labelPos = polarPoint(index, BRIO_WORLDS.length, RADAR_LABEL_R);
        return {
          world,
          rating: ratingValue,
          sessions: entry?.sessions ?? 0,
          point,
          outer,
          labelPos,
        };
      }),
    [ratingByCategory],
  );

  const polygonPoints = useMemo(
    () => radarVertices.map((v) => `${v.point.x.toFixed(1)},${v.point.y.toFixed(1)}`).join(' '),
    [radarVertices],
  );

  const ringPolygons = useMemo(
    () => RADAR_RINGS.map((ring) => ({ ring, points: octagonPoints(RADAR_MAX_R * ring) })),
    [],
  );

  const selectedVertex = useMemo(
    () => radarVertices.find((v) => v.world.key === selectedDomainKey) ?? radarVertices[0],
    [radarVertices, selectedDomainKey],
  );

  const selectedSwatch = t.domains[selectedVertex.world.key];

  const spotlightBadge = useMemo(() => {
    if (selectedVertex.rating === null || brioIndex === null) return null;
    if (ratedCount === 1) {
      return selectedVertex.rating >= 1000
        ? { label: 'Top Strength', kind: 'strength' as const }
        : { label: 'Room to Grow', kind: 'grow' as const };
    }
    if (maxRatedScore !== null && selectedVertex.rating >= maxRatedScore) {
      return { label: 'Top Strength', kind: 'strength' as const };
    }
    if (
      (minRatedScore !== null && selectedVertex.rating <= minRatedScore) ||
      selectedVertex.rating < brioIndex
    ) {
      return { label: 'Room to Grow', kind: 'grow' as const };
    }
    return null;
  }, [brioIndex, maxRatedScore, minRatedScore, ratedCount, selectedVertex.rating]);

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
    const countsByDate = new Map<string, number>();

    for (const item of d.recent) {
      const key = localDateString(new Date(item.completedAt));
      countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
    }

    // Last 7 days rolling bar strip ending on today
    const bars: WeekDayBar[] = [];
    let totalThisWeek = 0;
    const weekCursor = new Date(nowMs);
    weekCursor.setHours(12, 0, 0, 0);
    for (let offset = 0; offset < 7; offset += 1) {
      const key = localDateString(weekCursor);
      const fromRecent = countsByDate.get(key) ?? 0;
      const count = fromRecent > 0 ? fromRecent : activeSet.has(key) ? 1 : 0;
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

    // 12-week (84-day) vibrant heatmap matrix
    const cells: HeatmapCell[] = [];
    const mapCursor = new Date(nowMs);
    mapCursor.setHours(12, 0, 0, 0);
    for (let i = 0; i < 84; i += 1) {
      const key = localDateString(mapCursor);
      const practiced = activeSet.has(key);
      const covered = !practiced && coveredSet.has(key);
      const count = countsByDate.get(key) ?? (practiced ? 1 : 0);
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
  }, [d.dates, d.covered, d.recent, nowMs]);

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

  const handleTrainSelectedDomain = () => {
    const games = playableByCategory.get(selectedVertex.world.category);
    if (games && games.length > 0) {
      const lastPlayed = d.recentGameIds[0];
      const chosen = games.find((id) => id !== lastPlayed) ?? games[0];
      router.push(`/game/${encodeURIComponent(chosen)}`);
      return;
    }
    router.push('/games');
  };

  const activeCellStatus = activeCell
    ? activeCell.practiced
      ? activeCell.sessions > 1
        ? `${activeCell.sessions} sessions`
        : 'Practiced'
      : activeCell.covered
        ? 'Streak shielded'
        : activeCell.isToday
          ? 'Ready to train'
          : 'Rest day'
    : '';

  const activeCellDotColor = activeCell
    ? activeCell.practiced
      ? t.mint
      : activeCell.covered
        ? t.sky
        : activeCell.isToday
          ? t.primary
          : t.inkMuted
    : t.inkMuted;

  return (
    <BrioScreen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.column}>
          {/* 1. Clean Header */}
          <View style={styles.headerRow}>
            <Text
              style={[
                styles.headerTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}
              testID="brio-stats-title">
              Stats
            </Text>

            <View style={styles.headerActions}>
              <BrioPressable
                onPress={() => router.push('/progress-detail')}
                accessibilityLabel="Open detailed training stats"
                testID="brio-stats-details-pill"
                style={[
                  styles.detailsPill,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <Text
                  style={[
                    styles.detailsPillText,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  Details
                </Text>
                <ArrowUpRight size={14} color={t.primary} strokeWidth={2.5} />
              </BrioPressable>
              <ThemeSwitchPill />
            </View>
          </View>

          {/* 2. Hero Brio Index & Level Card */}
          <TactileCard padding={18} radius={24} testID="brio-hero-index-card">
            <View style={styles.heroTopRow}>
              <View style={styles.heroScoreCol}>
                <Text
                  style={[
                    styles.heroEyebrow,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  BRIO INDEX
                </Text>
                <View style={styles.heroScoreLine} testID="brio-index-value">
                  {brioIndex !== null ? (
                    <AnimatedScore
                      value={brioIndex}
                      style={[styles.heroScoreNum, { color: t.ink }]}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.heroScoreNum,
                        { color: t.ink, fontFamily: BrioFonts.mono },
                      ]}>
                      —
                    </Text>
                  )}
                </View>
                {brioIndex === null ? (
                  <Text
                    style={[
                      styles.calibratePrompt,
                      { color: t.primary, fontFamily: BrioFonts.sans },
                    ]}>
                    Play to calibrate
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.rankBadge,
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, t.dark ? 0.45 : 0.22),
                  },
                ]}
                testID="brio-level-badge">
                <Award size={14} color={t.primary} strokeWidth={2.4} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rankBadgeText,
                    { color: t.primarySoftText, fontFamily: BrioFonts.display },
                  ]}>
                  Lv {level} · {rank}
                </Text>
              </View>
            </View>

            {/* XP Progress Bar */}
            <View style={styles.xpBlock}>
              <View style={styles.xpLabelRow}>
                <Text
                  style={[
                    styles.xpLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Next level
                </Text>
                <Text
                  style={[
                    styles.xpNumbers,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {xpCurrent.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                </Text>
              </View>
              <ShinyProgressBar progress={progress} color={t.primary} height={11} />
            </View>

            {/* 3 Crisp Inline Stat Tiles */}
            <View style={styles.statTileRow}>
              <View
                style={[
                  styles.statTile,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, t.dark ? 0.35 : 0.24),
                  },
                ]}
                testID="brio-stat-streak">
                <Flame size={16} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.statTileValue,
                    { color: t.amberText, fontFamily: BrioFonts.mono },
                  ]}>
                  {currentStreak}d
                </Text>
                <Text
                  style={[
                    styles.statTileLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Streak
                </Text>
              </View>

              <View
                style={[
                  styles.statTile,
                  {
                    backgroundColor: t.mintSoft,
                    borderColor: hexAlpha(t.mint, t.dark ? 0.35 : 0.24),
                  },
                ]}
                testID="brio-stat-sessions">
                <Sparkles size={16} color={t.mint} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.statTileValue,
                    { color: t.mintText, fontFamily: BrioFonts.mono },
                  ]}>
                  {d.totalSessions}
                </Text>
                <Text
                  style={[
                    styles.statTileLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Sessions
                </Text>
              </View>

              <View
                style={[
                  styles.statTile,
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, t.dark ? 0.38 : 0.22),
                  },
                ]}
                testID="brio-stat-worlds">
                <Compass size={16} color={t.primary} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.statTileValue,
                    { color: t.primarySoftText, fontFamily: BrioFonts.mono },
                  ]}>
                  {ratedCount}/8
                </Text>
                <Text
                  style={[
                    styles.statTileLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Worlds
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* 3. Interactive 8-Axis "Mind Map" Radar Card */}
          <TactileCard padding={18} radius={24} testID="brio-mind-map-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Mind Map
              </Text>
              <View
                style={[
                  styles.softPill,
                  { backgroundColor: t.surfaceAlt },
                ]}>
                <Text
                  style={[
                    styles.softPillText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  {ratedCount}/8 rated
                </Text>
              </View>
            </View>

            {/* 304×304 Octagonal SVG Radar */}
            <View style={styles.radarHost} testID="brio-mind-map-radar">
              <View style={styles.radarStage}>
                <Svg
                  width={RADAR_SIZE}
                  height={RADAR_SIZE}
                  viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}>
                  {/* 4 Concentric Octagonal Guide Rings */}
                  {ringPolygons.map(({ ring, points }) => (
                    <Polygon
                      key={`ring-${ring}`}
                      points={points}
                      fill={
                        ring === 1
                          ? hexAlpha(t.primary, t.dark ? 0.06 : 0.03)
                          : 'none'
                      }
                      stroke={ring === 1 ? t.border : hexAlpha(t.inkMuted, t.dark ? 0.26 : 0.22)}
                      strokeWidth={ring === 1 ? 1.5 : 1}
                    />
                  ))}

                  {/* 8 Axis Spokes */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const swatch = t.domains[v.world.key];
                    return (
                      <Line
                        key={`spoke-${v.world.key}`}
                        x1={RADAR_CENTER}
                        y1={RADAR_CENTER}
                        x2={v.outer.x}
                        y2={v.outer.y}
                        stroke={
                          isSelected
                            ? hexAlpha(swatch.accent, 0.85)
                            : hexAlpha(t.inkMuted, t.dark ? 0.25 : 0.22)
                        }
                        strokeWidth={isSelected ? 1.8 : 1}
                      />
                    );
                  })}

                  {/* Filled Mind Map Polygon */}
                  <Polygon
                    points={polygonPoints}
                    fill={hexAlpha(t.primary, 0.22)}
                    stroke={t.primary}
                    strokeWidth={2.8}
                    strokeLinejoin="round"
                  />

                  {/* Glowing Domain-Colored Vertex Halos */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const swatch = t.domains[v.world.key];
                    return (
                      <Circle
                        key={`glow-${v.world.key}`}
                        cx={v.point.x}
                        cy={v.point.y}
                        r={isSelected ? 12 : 8}
                        fill={swatch.accent}
                        opacity={isSelected ? 0.34 : 0.2}
                      />
                    );
                  })}

                  {/* Domain-Colored Vertex Dots */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const swatch = t.domains[v.world.key];
                    return (
                      <Circle
                        key={`dot-${v.world.key}`}
                        cx={v.point.x}
                        cy={v.point.y}
                        r={isSelected ? 6 : 4.5}
                        fill={swatch.accent}
                        stroke={t.surface}
                        strokeWidth={isSelected ? 2.5 : 1.8}
                      />
                    );
                  })}
                </Svg>

                {/* Perimeter Domain Labels */}
                {radarVertices.map((v) => {
                  const isSelected = v.world.key === selectedVertex.world.key;
                  const swatch = t.domains[v.world.key];
                  return (
                    <View
                      key={`lbl-${v.world.key}`}
                      pointerEvents="none"
                      style={[
                        styles.radarLabelBox,
                        {
                          left: v.labelPos.x - 28,
                          top: v.labelPos.y - 9,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.radarLabelText,
                          {
                            color: isSelected ? swatch.softText : t.inkMuted,
                            fontWeight: isSelected ? '800' : '600',
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {v.world.shortName}
                      </Text>
                    </View>
                  );
                })}

                {/* Tappable Hit Zones on Vertices & Perimeter Labels */}
                {radarVertices.map((v) => (
                  <Pressable
                    key={`hit-v-${v.world.key}`}
                    onPress={() => handleSelectDomain(v.world)}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${v.world.name}`}
                    accessibilityState={{ selected: v.world.key === selectedVertex.world.key }}
                    testID={`brio-radar-vertex-${v.world.key}`}
                    style={[
                      styles.radarHitZone,
                      { left: v.point.x - 22, top: v.point.y - 22 },
                    ]}
                  />
                ))}
                {radarVertices.map((v) => (
                  <Pressable
                    key={`hit-l-${v.world.key}`}
                    onPress={() => handleSelectDomain(v.world)}
                    accessibilityRole="button"
                    accessibilityLabel={`Focus ${v.world.name}`}
                    style={[
                      styles.radarHitZone,
                      { left: v.labelPos.x - 24, top: v.labelPos.y - 18 },
                    ]}
                  />
                ))}
              </View>
            </View>

            {/* Interactive 8-World Domain Chips */}
            <View style={styles.domainChipGrid} testID="brio-domain-chips">
              {BRIO_WORLDS.map((world) => {
                const active = world.key === selectedVertex.world.key;
                const swatch = t.domains[world.key];
                return (
                  <BrioPressable
                    key={world.key}
                    onPress={() => handleSelectDomain(world)}
                    haptic="none"
                    accessibilityLabel={`${world.name} domain`}
                    testID={`brio-domain-chip-${world.key}`}
                    style={[
                      styles.domainChip,
                      {
                        backgroundColor: active ? swatch.soft : t.surfaceAlt,
                        borderColor: active ? swatch.accent : 'transparent',
                      },
                    ]}>
                    <View
                      style={[
                        styles.domainChipDot,
                        { backgroundColor: swatch.accent },
                      ]}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.domainChipText,
                        {
                          color: active ? swatch.softText : t.inkSecondary,
                          fontWeight: active ? '800' : '600',
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {world.shortName}
                    </Text>
                  </BrioPressable>
                );
              })}
            </View>

            {/* Selected Domain Spotlight */}
            <View
              style={[
                styles.spotlightBox,
                {
                  backgroundColor: selectedSwatch.soft,
                  borderColor: selectedSwatch.softBorder,
                },
              ]}
              testID="brio-domain-spotlight">
              <View
                style={[
                  styles.spotlightArtWrap,
                  {
                    backgroundColor: t.dark
                      ? selectedVertex.world.darkBg
                      : selectedVertex.world.pastelBg,
                    borderColor: selectedSwatch.softBorder,
                  },
                ]}>
                <Image
                  source={selectedVertex.world.art}
                  style={styles.spotlightArt}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              </View>

              <View style={styles.spotlightInfo}>
                <View style={styles.spotlightTitleRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.spotlightName,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {selectedVertex.world.name}
                  </Text>
                  {spotlightBadge ? (
                    <View
                      style={[
                        styles.spotlightBadge,
                        {
                          backgroundColor:
                            spotlightBadge.kind === 'strength'
                              ? t.mintSoft
                              : t.amberSoft,
                        },
                      ]}>
                      <TrendingUp
                        size={11}
                        color={
                          spotlightBadge.kind === 'strength'
                            ? t.mintText
                            : t.amberText
                        }
                        strokeWidth={2.5}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.spotlightBadgeText,
                          {
                            color:
                              spotlightBadge.kind === 'strength'
                                ? t.mintText
                                : t.amberText,
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {spotlightBadge.label}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.spotlightMetaRow}>
                  <Text
                    style={[
                      styles.spotlightRating,
                      { color: selectedSwatch.softText, fontFamily: BrioFonts.mono },
                    ]}
                    testID="brio-spotlight-rating">
                    {selectedVertex.rating !== null
                      ? selectedVertex.rating.toLocaleString()
                      : 'Unrated'}
                  </Text>
                  <Text
                    style={[
                      styles.spotlightSessions,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    · {selectedVertex.sessions}{' '}
                    {selectedVertex.sessions === 1 ? 'session' : 'sessions'}
                  </Text>
                </View>
              </View>

              <TactileButton
                label="Train"
                compact
                tone="custom"
                fillColor={selectedSwatch.accent}
                lipColor={selectedSwatch.lip}
                inkColor={selectedSwatch.onAccent}
                style={styles.spotlightTrainBtn}
                leftIcon={
                  <Play
                    size={13}
                    color={selectedSwatch.onAccent}
                    fill={selectedSwatch.onAccent}
                    strokeWidth={2.2}
                  />
                }
                onPress={handleTrainSelectedDomain}
                testID={`brio-train-domain-${selectedVertex.world.key}`}
                accessibilityLabel={`Train ${selectedVertex.world.name}`}
              />
            </View>
          </TactileCard>

          {/* 4. Weekly Activity Bar Chart + 12-Week Vibrant Heatmap Card */}
          <TactileCard padding={18} radius={24} testID="brio-activity-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Activity
              </Text>
              <View
                style={[
                  styles.softPill,
                  { backgroundColor: t.mintSoft },
                ]}>
                <Text
                  style={[
                    styles.softPillText,
                    { color: t.mintText, fontFamily: BrioFonts.mono },
                  ]}>
                  {weekTotal} {weekTotal === 1 ? 'session' : 'sessions'} · 7d
                </Text>
              </View>
            </View>

            {/* Last 7 Days Bar Strip */}
            <View style={styles.weekBarStrip} testID="brio-week-bars">
              {weekBars.map((day) => {
                const fillHeight =
                  day.count > 0
                    ? Math.max(16, Math.round((day.count / weekMax) * BAR_TRACK_HEIGHT))
                    : 0;
                const barColor = day.isToday
                  ? day.count > 0
                    ? t.amber
                    : t.primary
                  : t.primary;

                return (
                  <View key={day.key} style={styles.weekBarCol}>
                    <Text
                      style={[
                        styles.weekBarCount,
                        {
                          color:
                            day.count > 0
                              ? day.isToday
                                ? t.amberText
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
                          backgroundColor: day.isToday
                            ? day.count > 0
                              ? t.amberSoft
                              : t.primarySoft
                            : t.track,
                          borderColor: day.isToday
                            ? day.count > 0
                              ? t.amber
                              : t.primary
                            : 'transparent',
                          borderWidth: day.isToday ? 1.5 : 0,
                        },
                      ]}>
                      {fillHeight > 0 ? (
                        <View
                          style={[
                            styles.weekBarFill,
                            {
                              height: fillHeight,
                              backgroundColor: barColor,
                            },
                          ]}>
                          <View style={styles.weekBarShine} />
                        </View>
                      ) : null}
                    </View>

                    <View
                      style={[
                        styles.weekDayPill,
                        day.isToday
                          ? {
                              backgroundColor: day.count > 0 ? t.amberSoft : t.primarySoft,
                            }
                          : null,
                      ]}>
                      <Text
                        style={[
                          styles.weekDayLetter,
                          {
                            color: day.isToday
                              ? day.count > 0
                                ? t.amberText
                                : t.primarySoftText
                              : t.inkMuted,
                            fontWeight: day.isToday ? '800' : '700',
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {day.letter}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={[styles.cardDivider, { backgroundColor: t.border }]} />

            {/* 12-Week Activity Grid Header + 1-Line Selected Day Pill */}
            <View style={styles.heatmapHeaderRow}>
              <Text
                style={[
                  styles.heatmapLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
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

            {/* 12 Columns × 7 Rows Vibrant Heatmap */}
            <View style={styles.heatmapMatrix} testID="brio-heatmap-grid">
              {heatmapWeeks.map((week, weekIdx) => (
                <View key={`wk-${weekIdx}`} style={styles.heatmapColumn}>
                  {week.map((cell) => {
                    const isSelected = activeCell?.key === cell.key;
                    const isTodayPending = cell.isToday && !cell.practiced && !cell.covered;
                    const fillColor = cell.practiced
                      ? t.mint
                      : cell.covered
                        ? t.sky
                        : isTodayPending
                          ? t.primarySoft
                          : t.track;

                    return (
                      <Pressable
                        key={cell.key}
                        onPress={() => handleSelectCell(cell.key)}
                        hitSlop={3}
                        accessibilityRole="button"
                        accessibilityLabel={`${cell.dateLabel}, ${
                          cell.practiced
                            ? 'practiced'
                            : cell.covered
                              ? 'streak shielded'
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
                            borderWidth: isSelected ? 2 : isTodayPending ? 1.5 : 0,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          </TactileCard>

          {/* 5. Recent Sessions Feed */}
          <View style={styles.feedHeaderRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Recent Sessions
            </Text>
            {recentSessions.length > 0 ? (
              <BrioPressable
                onPress={() => router.push('/progress-detail')}
                accessibilityLabel="See all sessions"
                style={styles.seeAllBtn}>
                <Text
                  style={[
                    styles.seeAllText,
                    { color: t.primary, fontFamily: BrioFonts.display },
                  ]}>
                  See all
                </Text>
              </BrioPressable>
            ) : null}
          </View>

          {recentSessions.length === 0 ? (
            <TactileCard padding={18} radius={24} testID="brio-stats-empty">
              <View style={styles.emptyWrap}>
                <PipCompanion
                  mood="happy"
                  size={62}
                  message="Complete a game and your Mind Map lights up right here!"
                />
                <TactileButton
                  label="Start Training"
                  tone="primary"
                  onPress={() => router.push('/games')}
                  testID="brio-stats-empty-cta"
                />
              </View>
            </TactileCard>
          ) : (
            <View style={styles.sessionList} testID="brio-recent-sessions">
              {recentSessions.map((item) => {
                const meta = resolveGameMetadata(item.gameId);
                const world = getBrioWorldByCategory(meta?.primaryCategory);
                const swatch = t.domains[world.key];
                const rawNorm = Number.isFinite(item.normalizedResult)
                  ? item.normalizedResult
                  : 0;
                const scorePct = Math.max(0, Math.min(100, Math.round(rawNorm * 100)));

                const scoreColors =
                  scorePct >= 80
                    ? { bg: t.mintSoft, ink: t.mintText }
                    : scorePct >= 55
                      ? { bg: t.primarySoft, ink: t.primarySoftText }
                      : { bg: t.amberSoft, ink: t.amberText };

                return (
                  <TactileCard
                    key={item.id}
                    padding={13}
                    radius={18}
                    onPress={() => router.push(`/game-detail/${encodeURIComponent(item.gameId)}`)}
                    testID={`brio-session-row-${item.id}`}
                    accessibilityLabel={`${meta?.name ?? item.gameId}, ${scorePct} percent`}>
                    <View style={styles.sessionRow}>
                      <View
                        style={[
                          styles.sessionArtWrap,
                          {
                            backgroundColor: t.dark ? world.darkBg : world.pastelBg,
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
                          {world.shortName} · {formatRelativeDate(item.completedAt, nowMs)}
                        </Text>
                      </View>

                      <View style={styles.sessionPills}>
                        <View
                          style={[
                            styles.scorePill,
                            { backgroundColor: scoreColors.bg },
                          ]}>
                          <Text
                            style={[
                              styles.scorePillText,
                              { color: scoreColors.ink, fontFamily: BrioFonts.mono },
                            ]}>
                            {scorePct}%
                          </Text>
                        </View>
                        {typeof item.xp === 'number' && item.xp > 0 ? (
                          <View
                            style={[
                              styles.xpPill,
                              { backgroundColor: t.violetSoft },
                            ]}>
                            <Text
                              style={[
                                styles.xpPillText,
                                { color: t.violetText, fontFamily: BrioFonts.mono },
                              ]}>
                              +{item.xp} XP
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </TactileCard>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 36,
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
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.7,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsPill: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 19,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  detailsPillText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.1,
  },

  /* Hero Brio Index & Level Card */
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroScoreCol: {
    flex: 1,
    gap: 2,
  },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  heroScoreLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  heroScoreNum: {
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '900',
    letterSpacing: -1.4,
    fontVariant: ['tabular-nums'],
  },
  calibratePrompt: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  rankBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    maxWidth: '58%',
  },
  rankBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  xpBlock: {
    marginTop: 14,
    gap: 7,
  },
  xpLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  xpLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  xpNumbers: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statTileRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  statTile: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
  },
  statTileValue: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  statTileLabel: {
    fontSize: 11,
    fontWeight: '700',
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
    fontWeight: '900',
    letterSpacing: -0.35,
  },
  softPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  softPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },

  /* Mind Map Radar */
  radarHost: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  radarStage: {
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    position: 'relative',
  },
  radarLabelBox: {
    position: 'absolute',
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarLabelText: {
    fontSize: 11,
    letterSpacing: -0.1,
    textAlign: 'center',
  },
  radarHitZone: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  domainChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 7,
    marginTop: 6,
  },
  domainChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  domainChipDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  domainChipText: {
    fontSize: 12,
    letterSpacing: -0.1,
  },

  /* Domain Spotlight */
  spotlightBox: {
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  spotlightArtWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  spotlightArt: {
    width: '100%',
    height: '100%',
  },
  spotlightInfo: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  spotlightTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  spotlightName: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  spotlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  spotlightBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  spotlightMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  spotlightRating: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  spotlightSessions: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  spotlightTrainBtn: {
    flexShrink: 0,
  },

  /* Weekly Bar Strip + 12-Week Heatmap */
  weekBarStrip: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
  },
  weekBarCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  weekBarCount: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  weekBarTrack: {
    width: '100%',
    maxWidth: 32,
    height: BAR_TRACK_HEIGHT,
    borderRadius: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  weekBarFill: {
    width: '100%',
    borderRadius: 9,
    overflow: 'hidden',
  },
  weekBarShine: {
    position: 'absolute',
    top: 3,
    left: 4,
    right: 4,
    height: 3,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  weekDayPill: {
    minWidth: 24,
    height: 22,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  weekDayLetter: {
    fontSize: 11.5,
  },
  cardDivider: {
    height: 1.5,
    marginVertical: 16,
    borderRadius: 99,
  },
  heatmapHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  heatmapLabel: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  cellStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  cellStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  cellStatusText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  heatmapMatrix: {
    flexDirection: 'row',
    gap: 4,
  },
  heatmapColumn: {
    flex: 1,
    gap: 4,
  },
  heatmapCell: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 5,
  },

  /* Recent Sessions Feed */
  feedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  seeAllBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  seeAllText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  emptyWrap: {
    gap: 16,
  },
  sessionList: {
    gap: 10,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sessionArtWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1.5,
    overflow: 'hidden',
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
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sessionDate: {
    fontSize: 12,
    fontWeight: '600',
  },
  sessionPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scorePill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
  },
  scorePillText: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  xpPill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
  },
  xpPillText: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
