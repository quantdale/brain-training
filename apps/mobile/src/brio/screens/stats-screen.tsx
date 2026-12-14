/**
 * BRIO — Stats & Mind Map Screen.
 *
 * Calm, mature, neutral-first analytics combining Elevate Performance metrics,
 * Peak's 8-axis octagonal Mind Map, and Apple Health weekly & 12-week consistency
 * — backed by the canonical local SQLite journal.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { ArrowUpRight } from 'lucide-react-native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

const RADAR_SIZE = 292;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_MAX_R = 92;
const RADAR_LABEL_R = 118;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1] as const;
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const BAR_TRACK_HEIGHT = 68;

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
  const insets = useSafeAreaInsets();
  const hapticsEnabled = useBrioHapticsEnabled();
  const { data: d } = useBrioJournal();

  const [selectedDomainKey, setSelectedDomainKey] = useState<DomainName>('memory');
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);

  const nowMs = useMemo(() => {
    const latest = d.recent[0]?.completedAt ?? 0;
    const base = d.loadedAt && d.loadedAt > 0 ? d.loadedAt : Date.now();
    return Math.max(base, latest);
  }, [d.loadedAt, d.recent]);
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

  const { brioIndex, ratedCount } = useMemo(() => {
    let sum = 0;
    let count = 0;

    for (const world of BRIO_WORLDS) {
      const entry = ratingByCategory.get(world.category);
      if (entry && entry.sessions > 0) {
        sum += entry.rating;
        count += 1;
      }
    }

    return {
      brioIndex: count > 0 ? Math.round(sum / count) : null,
      ratedCount: count,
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

  const handlePracticeSelectedDomain = () => {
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
        ? 'Streak protected'
        : activeCell.isToday
          ? 'Not yet trained'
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
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 96, 112) },
        ]}>
        <View style={styles.column}>
          {/* 1. Clean Editorial Header */}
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
                  styles.detailsOutlineBtn,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.detailsOutlineText,
                    { color: t.ink, fontFamily: BrioFonts.sans },
                  ]}>
                  Details
                </Text>
                <ArrowUpRight size={14} color={t.inkSecondary} strokeWidth={2} />
              </BrioPressable>
              <ThemeSwitchPill />
            </View>
          </View>

          {/* 2. Overall Score Card (Elevate Performance DNA) */}
          <TactileCard padding={18} radius={16} testID="brio-hero-index-card">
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
                      styles.baselineNote,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    Complete a session to establish your baseline
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.levelBadge,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}
                testID="brio-level-badge">
                <Text
                  numberOfLines={1}
                  style={[
                    styles.levelBadgeText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Level {level} · {rank}
                </Text>
              </View>
            </View>

            {/* Thin XP Progress Strip */}
            <View style={styles.xpBlock}>
              <View style={styles.xpLabelRow}>
                <Text
                  style={[
                    styles.xpLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Level progress
                </Text>
                <Text
                  style={[
                    styles.xpNumbers,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  {xpCurrent.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                </Text>
              </View>
              <ShinyProgressBar progress={progress} color={t.primary} height={6} />
            </View>

            {/* 3 Clean Neutral Metric Cells */}
            <View style={styles.metricRow}>
              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}
                testID="brio-stat-streak">
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {currentStreak}d
                </Text>
                <Text
                  style={[
                    styles.metricLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Streak
                </Text>
              </View>

              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}
                testID="brio-stat-sessions">
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {d.totalSessions.toLocaleString()}
                </Text>
                <Text
                  style={[
                    styles.metricLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Sessions
                </Text>
              </View>

              <View
                style={[
                  styles.metricCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}
                testID="brio-stat-worlds">
                <Text
                  style={[
                    styles.metricValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {ratedCount}/8
                </Text>
                <Text
                  style={[
                    styles.metricLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Domains
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* 3. Interactive 8-Axis Mind Map Card (Peak Brain Map DNA) */}
          <TactileCard padding={18} radius={16} testID="brio-mind-map-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Mind Map
              </Text>
              <Text
                style={[
                  styles.cardMeta,
                  { color: t.inkMuted, fontFamily: BrioFonts.mono },
                ]}>
                {ratedCount}/8 rated
              </Text>
            </View>

            {/* 292×292 Octagonal SVG Radar */}
            <View style={styles.radarHost} testID="brio-mind-map-radar">
              <View style={styles.radarStage}>
                <Svg
                  width={RADAR_SIZE}
                  height={RADAR_SIZE}
                  viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}>
                  {/* Quiet Neutral Concentric Octagon Guide Webs */}
                  {ringPolygons.map(({ ring, points }) => (
                    <Polygon
                      key={`ring-${ring}`}
                      points={points}
                      fill="none"
                      stroke={
                        ring === 1
                          ? t.border
                          : hexAlpha(t.inkMuted, t.dark ? 0.22 : 0.18)
                      }
                      strokeWidth={1}
                    />
                  ))}

                  {/* 8 Axis Spokes */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    return (
                      <Line
                        key={`spoke-${v.world.key}`}
                        x1={RADAR_CENTER}
                        y1={RADAR_CENTER}
                        x2={v.outer.x}
                        y2={v.outer.y}
                        stroke={
                          isSelected
                            ? hexAlpha(t.primary, 0.55)
                            : hexAlpha(t.inkMuted, t.dark ? 0.2 : 0.16)
                        }
                        strokeWidth={isSelected ? 1.5 : 1}
                      />
                    );
                  })}

                  {/* Calm Slate-Cobalt Mind Map Polygon */}
                  <Polygon
                    points={polygonPoints}
                    fill={hexAlpha(t.primary, 0.14)}
                    stroke={t.primary}
                    strokeWidth={2}
                    strokeLinejoin="round"
                  />

                  {/* Subtle Selection Ring on Active Vertex */}
                  <Circle
                    cx={selectedVertex.point.x}
                    cy={selectedVertex.point.y}
                    r={9}
                    fill={t.domains[selectedVertex.world.key].accent}
                    opacity={0.18}
                  />

                  {/* Muted Editorial Vertex Dots */}
                  {radarVertices.map((v) => {
                    const isSelected = v.world.key === selectedVertex.world.key;
                    const swatch = t.domains[v.world.key];
                    return (
                      <Circle
                        key={`dot-${v.world.key}`}
                        cx={v.point.x}
                        cy={v.point.y}
                        r={isSelected ? 5 : 3.8}
                        fill={swatch.accent}
                        stroke={t.surface}
                        strokeWidth={isSelected ? 2 : 1.5}
                      />
                    );
                  })}
                </Svg>

                {/* Perimeter Domain Labels */}
                {radarVertices.map((v) => {
                  const isSelected = v.world.key === selectedVertex.world.key;
                  return (
                    <View
                      key={`lbl-${v.world.key}`}
                      style={[
                        styles.radarLabelBox,
                        {
                          pointerEvents: 'none',
                          left: v.labelPos.x - 34,
                          top: v.labelPos.y - 9,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.radarLabelText,
                          {
                            color: isSelected ? t.ink : t.inkMuted,
                            fontWeight: isSelected ? '700' : '500',
                            fontFamily: BrioFonts.sans,
                          },
                        ]}>
                        {v.world.shortName}
                      </Text>
                    </View>
                  );
                })}

                {/* Tappable Hit Zones on Spacious Perimeter Labels Only */}
                {radarVertices.map((v) => (
                  <Pressable
                    key={`hit-l-${v.world.key}`}
                    onPress={() => handleSelectDomain(v.world)}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${v.world.name}`}
                    accessibilityState={{ selected: v.world.key === selectedVertex.world.key }}
                    testID={`brio-radar-vertex-${v.world.key}`}
                    style={[
                      styles.radarHitZone,
                      { left: v.labelPos.x - 34, top: v.labelPos.y - 22 },
                    ]}
                  />
                ))}
              </View>
            </View>

            {/* Clean Domain Selector Chips */}
            <View style={styles.domainChipGrid} testID="brio-domain-chips">
              {BRIO_WORLDS.map((world) => {
                const active = world.key === selectedVertex.world.key;
                const swatch = t.domains[world.key];
                return (
                  <Pressable
                    key={world.key}
                    onPress={() => handleSelectDomain(world)}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${world.name} domain`}
                    testID={`brio-domain-chip-${world.key}`}
                    style={({ pressed }) => [
                      styles.domainChip,
                      {
                        backgroundColor: active ? t.primarySoft : t.surfaceAlt,
                        borderColor: active ? t.primary : t.border,
                      },
                      pressed && styles.pressedFade,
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
                          color: active ? t.primarySoftText : t.inkSecondary,
                          fontWeight: active ? '700' : '500',
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {world.shortName}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Calm Selected Domain Spotlight Strip */}
            <View
              style={[
                styles.spotlightStrip,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}
              testID="brio-domain-spotlight">
              <View
                style={[
                  styles.spotlightArtWrap,
                  {
                    backgroundColor: t.surface,
                    borderColor: t.border,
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
                <Text
                  numberOfLines={1}
                  style={[
                    styles.spotlightName,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {selectedVertex.world.name}
                </Text>

                <View style={styles.spotlightMetaRow}>
                  <Text
                    style={[
                      styles.spotlightRating,
                      { color: t.ink, fontFamily: BrioFonts.mono },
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
                label="Practice"
                compact
                tone="primary"
                style={styles.spotlightPracticeBtn}
                onPress={handlePracticeSelectedDomain}
                testID={`brio-train-domain-${selectedVertex.world.key}`}
                accessibilityLabel={`Practice ${selectedVertex.world.name}`}
              />
            </View>
          </TactileCard>

          {/* 4. Weekly Activity & 12-Week Consistency Card (Apple Health DNA) */}
          <TactileCard padding={18} radius={16} testID="brio-activity-card">
            <View style={styles.cardHeaderRow}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Activity
              </Text>
              <Text
                style={[
                  styles.cardMeta,
                  { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                ]}>
                {weekTotal} {weekTotal === 1 ? 'session' : 'sessions'} · 7d
              </Text>
            </View>

            {/* Clean 7-Day Vertical Bar Strip */}
            <View style={styles.weekBarStrip} testID="brio-week-bars">
              {weekBars.map((day) => {
                const fillHeight =
                  day.count > 0
                    ? Math.max(10, Math.round((day.count / weekMax) * BAR_TRACK_HEIGHT))
                    : 0;

                return (
                  <View key={day.key} style={styles.weekBarCol}>
                    <Text
                      style={[
                        styles.weekBarCount,
                        {
                          color: day.count > 0 ? t.inkSecondary : 'transparent',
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
                          borderColor: day.isToday ? hexAlpha(t.primary, 0.45) : 'transparent',
                          borderWidth: day.isToday ? 1 : 0,
                        },
                      ]}>
                      {fillHeight > 0 ? (
                        <View
                          style={[
                            styles.weekBarFill,
                            {
                              height: fillHeight,
                              backgroundColor: t.primary,
                            },
                          ]}
                        />
                      ) : null}
                    </View>

                    <Text
                      style={[
                        styles.weekDayLetter,
                        {
                          color: day.isToday ? t.primarySoftText : t.inkMuted,
                          fontWeight: day.isToday ? '700' : '500',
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

            {/* 12-Week Consistency Header + Active Day Readout */}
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

            {/* Compact 12×7 Rounded Activity Grid */}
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
                            borderWidth: isSelected ? 1.5 : isTodayPending ? 1 : 0,
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          </TactileCard>

          {/* 5. Recent Sessions */}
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
                    { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                  ]}>
                  See all
                </Text>
              </BrioPressable>
            ) : null}
          </View>

          {recentSessions.length === 0 ? (
            <TactileCard padding={20} radius={16} testID="brio-stats-empty">
              <View style={styles.emptyWrap}>
                <Text
                  style={[
                    styles.emptyTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  No sessions recorded yet
                </Text>
                <Text
                  style={[
                    styles.emptyCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Complete an exercise to populate your Mind Map and history.
                </Text>
                <TactileButton
                  label="Start Training"
                  tone="primary"
                  compact
                  onPress={() => router.push('/games')}
                  testID="brio-stats-empty-cta"
                />
              </View>
            </TactileCard>
          ) : (
            <TactileCard
              padding={0}
              radius={16}
              style={styles.sessionListCard}
              testID="brio-recent-sessions">
              {recentSessions.map((item, idx) => {
                const meta = resolveGameMetadata(item.gameId);
                const world = getBrioWorldByCategory(meta?.primaryCategory);
                const rawNorm = Number.isFinite(item.normalizedResult)
                  ? item.normalizedResult
                  : 0;
                const scorePct = Math.max(0, Math.min(100, Math.round(rawNorm * 100)));
                const isLast = idx === recentSessions.length - 1;

                return (
                  <Pressable
                    key={item.id}
                    onPress={() => router.push(`/game-detail/${encodeURIComponent(item.gameId)}`)}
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
                          borderColor: t.border,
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

                    <View style={styles.sessionScoreCol}>
                      <Text
                        style={[
                          styles.sessionScorePct,
                          { color: t.ink, fontFamily: BrioFonts.mono },
                        ]}>
                        {scorePct}%
                      </Text>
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
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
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
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsOutlineBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  detailsOutlineText: {
    fontSize: 13,
    fontWeight: '600',
  },

  /* Overall Score Card */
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
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  heroScoreLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
  },
  heroScoreNum: {
    fontSize: 40,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  baselineNote: {
    fontSize: 12.5,
    fontWeight: '500',
    lineHeight: 18,
    marginTop: 4,
  },
  levelBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '55%',
  },
  levelBadgeText: {
    fontSize: 12,
    fontWeight: '600',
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
    fontWeight: '500',
  },
  xpNumbers: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metricRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  metricCell: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
  },
  metricValue: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },

  /* Shared Card Header */
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.25,
  },
  cardMeta: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  /* Mind Map Radar */
  radarHost: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  radarStage: {
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    position: 'relative',
  },
  radarLabelBox: {
    position: 'absolute',
    width: 68,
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
    width: 68,
    height: 44,
    borderRadius: 22,
  },
  domainChipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  domainChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
  },
  pressedFade: {
    opacity: 0.76,
  },
  domainChipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  domainChipText: {
    fontSize: 12,
    letterSpacing: -0.1,
  },

  /* Calm Domain Spotlight Strip */
  spotlightStrip: {
    marginTop: 14,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  spotlightArtWrap: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  spotlightArt: {
    width: '100%',
    height: '100%',
  },
  spotlightInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  spotlightName: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  spotlightMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  spotlightRating: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  spotlightSessions: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  spotlightPracticeBtn: {
    flexShrink: 0,
  },

  /* Weekly Bar Strip + 12-Week Consistency Grid */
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
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  weekBarTrack: {
    width: 24,
    height: BAR_TRACK_HEIGHT,
    borderRadius: 8,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  weekBarFill: {
    width: '100%',
    borderRadius: 7,
  },
  weekDayLetter: {
    fontSize: 11.5,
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
    paddingHorizontal: 9,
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
    maxWidth: 20,
    borderRadius: 4,
  },

  /* Recent Sessions */
  feedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  seeAllBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  seeAllText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  emptyWrap: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyCopy: {
    fontSize: 13,
    fontWeight: '500',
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
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sessionArtWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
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
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  sessionDate: {
    fontSize: 12,
    fontWeight: '500',
  },
  sessionScoreCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 1,
    flexShrink: 0,
  },
  sessionScorePct: {
    fontSize: 14.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sessionXp: {
    fontSize: 11.5,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
});
