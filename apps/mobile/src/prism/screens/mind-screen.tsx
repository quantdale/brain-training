/**
 * PRISM — Mind Screen (Monumental Telemetry, 8-Axis Luminous Harmonic Spectrum,
 * 12-Week Rhythm Dot Matrix & Minimal Session Journal).
 *
 * Art direction: Open, Opal, Atoms., and Train Fitness — pure OLED Obsidian
 * void / warm Alabaster Gallery, zero boxy cards, whisper-quiet hairlines,
 * Instrument Serif headlines, and luminous spectral refraction.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { ArrowUpRight, ChevronRight, Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, Polygon, RadialGradient, Stop } from 'react-native-svg';

import { useSettings } from '@/components/settings/settings-provider';
import { levelForXp } from '@/rating';
import { getPlayableGames, resolveGameMetadata } from '@/registry/registry';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import type { DomainName } from '@/theme/tokens';
import { localDateString } from '@/workout/today';
import { useCortexJournal } from '@/reboot/data';
import {
  getPrismWorldByCategory,
  PRISM_WORLDS,
  type PrismWorldMeta,
} from '../artwork';
import { AuraHalo, OdometerNumber, SpringPressable } from '../juice';
import {
  FloatingArtifact,
  PrismRule,
  PrismScreen,
  SerifHeading,
  ThemeOrb,
} from '../primitives';
import { hexAlpha, PrismFonts, usePrismTheme } from '../theme';

const RADAR_SIZE = 312;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_MAX_R = 104;
const RADAR_LABEL_R = 132;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1] as const;

interface RhythmCell {
  readonly key: string;
  readonly label: string;
  readonly practiced: boolean;
  readonly covered: boolean;
  readonly isToday: boolean;
}

function normalizeRatingRadius(rating: number | null): number {
  if (rating === null) return 0.2;
  const t = (rating - 400) / 1200;
  return Math.max(0.24, Math.min(1, 0.24 + t * 0.76));
}

function polarPoint(index: number, total: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: RADAR_CENTER + Math.cos(angle) * radius,
    y: RADAR_CENTER + Math.sin(angle) * radius,
  };
}

function formatRhythmDate(date: Date): string {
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

  const diffDays = Math.floor((nowMs - timestamp) / 86_400_000);
  if (diffDays > 1 && diffDays < 7) return `${diffDays}d ago`;

  try {
    return target.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return targetKey;
  }
}

export default function PrismMindScreen() {
  const p = usePrismTheme();
  const { settings } = useSettings();
  const { data: d } = useCortexJournal();

  const [selectedDomainKey, setSelectedDomainKey] = useState<DomainName>('memory');
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);

  const nowMs = useMemo(() => Date.now(), [d.recent.length, d.dates.length]);
  const todayKey = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);
  const level = levelForXp(d.xp);

  const currentStreak = useMemo(() => {
    const state = reconstructStreak(d.dates, todayKey, d.covered);
    return effectiveCurrent(state, todayKey);
  }, [d.dates, d.covered, todayKey]);

  const ratingByCategory = useMemo(() => {
    const map = new Map<string, { rating: number; sessions: number }>();
    for (const row of d.ratings) {
      map.set(row.domain, { rating: row.rating, sessions: row.sessions });
    }
    return map;
  }, [d.ratings]);

  const { mindIndex, ratedCount } = useMemo(() => {
    let sum = 0;
    let count = 0;
    for (const world of PRISM_WORLDS) {
      const entry = ratingByCategory.get(world.category);
      if (entry && entry.sessions > 0) {
        sum += entry.rating;
        count += 1;
      }
    }
    return {
      mindIndex: count > 0 ? Math.round(sum / count) : null,
      ratedCount: count,
    };
  }, [ratingByCategory]);

  const radarVertices = useMemo(
    () =>
      PRISM_WORLDS.map((world, index) => {
        const entry = ratingByCategory.get(world.category);
        const rated = entry !== undefined && entry.sessions > 0;
        const ratingValue = rated ? Math.round(entry.rating) : null;
        const ratio = normalizeRatingRadius(ratingValue);
        const point = polarPoint(index, PRISM_WORLDS.length, ratio * RADAR_MAX_R);
        const outer = polarPoint(index, PRISM_WORLDS.length, RADAR_MAX_R);
        const labelPos = polarPoint(index, PRISM_WORLDS.length, RADAR_LABEL_R);
        return {
          world,
          rating: ratingValue,
          sessions: entry?.sessions ?? 0,
          ratio,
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

  const selectedVertex = useMemo(
    () => radarVertices.find((v) => v.world.key === selectedDomainKey) ?? radarVertices[0],
    [radarVertices, selectedDomainKey],
  );

  const playableByCategory = useMemo(() => {
    const map = new Map<string, string>();
    for (const game of getPlayableGames()) {
      const cat = String(game.primaryCategory);
      if (!map.has(cat)) {
        map.set(cat, game.id);
      }
    }
    return map;
  }, []);

  const rhythmData = useMemo(() => {
    const activeSet = new Set(d.dates);
    const coveredSet = new Set(d.covered);
    const cells: RhythmCell[] = [];
    const cursor = new Date(nowMs);
    cursor.setHours(12, 0, 0, 0);
    for (let i = 0; i < 84; i += 1) {
      const key = localDateString(cursor);
      cells.unshift({
        key,
        label: formatRhythmDate(cursor),
        practiced: activeSet.has(key),
        covered: !activeSet.has(key) && coveredSet.has(key),
        isToday: i === 0,
      });
      cursor.setDate(cursor.getDate() - 1);
    }
    const weeks: RhythmCell[][] = [];
    for (let w = 0; w < 12; w += 1) {
      weeks.push(cells.slice(w * 7, w * 7 + 7));
    }
    const practicedCount = cells.filter((c) => c.practiced).length;
    return { weeks, cells, practicedCount };
  }, [d.dates, d.covered, nowMs]);

  const activeRhythmCell = useMemo(() => {
    if (!selectedCellKey) {
      return rhythmData.cells[rhythmData.cells.length - 1] ?? null;
    }
    return rhythmData.cells.find((c) => c.key === selectedCellKey) ?? null;
  }, [rhythmData.cells, selectedCellKey]);

  const recentSessions = useMemo(() => d.recent.slice(0, 6), [d.recent]);

  const tickSelectionHaptic = () => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const selectWorld = (world: PrismWorldMeta) => {
    tickSelectionHaptic();
    setSelectedDomainKey(world.key);
  };

  const selectRhythmCell = (key: string) => {
    tickSelectionHaptic();
    setSelectedCellKey(key);
  };

  const handleTrainSelectedDomain = () => {
    const gameId = playableByCategory.get(selectedVertex.world.category);
    if (gameId) {
      router.push(`/game-detail/${gameId}`);
      return;
    }
    router.push(`/progress-domain?domain=${encodeURIComponent(selectedVertex.world.category)}`);
  };

  const handleOpenDomainInsights = () => {
    router.push(`/progress-domain?domain=${encodeURIComponent(selectedVertex.world.category)}`);
  };

  const focusGlow = selectedVertex.world.glow;

  return (
    <PrismScreen>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <SerifHeading size={42}>Mind</SerifHeading>
        <ThemeOrb />
      </View>

      {/* Monumental Open-Style Hero Telemetry */}
      <View style={styles.heroTelemetry} testID="prism-mind-telemetry">
        {p.dark ? (
          <AuraHalo
            color={focusGlow}
            secondaryColor={p.prismGlow}
            size={260}
            intensity={0.14}
            style={styles.heroAura}
          />
        ) : null}

        <View testID="prism-mind-index">
          {mindIndex !== null ? (
            <OdometerNumber
              value={mindIndex}
              style={[
                styles.mindIndexValue,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}
            />
          ) : (
            <Text
              style={[
                styles.mindIndexValue,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}>
              —
            </Text>
          )}
        </View>

        <Text
          style={[
            styles.mindIndexSub,
            { color: p.inkSecondary, fontFamily: PrismFonts.sans },
          ]}>
          Composite index · Level {level}
        </Text>

        {/* Borderless 3-Column Stat Row */}
        <View style={styles.statRow} testID="prism-mind-stats">
          <View style={styles.statCol}>
            <Text
              style={[
                styles.statValue,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}
              testID="prism-stat-streak">
              {currentStreak}
            </Text>
            <Text
              style={[
                styles.statLabel,
                { color: p.inkMuted, fontFamily: PrismFonts.sans },
              ]}>
              Day Streak
            </Text>
          </View>

          <View style={[styles.statDivider, { backgroundColor: p.hairline }]} />

          <View style={styles.statCol}>
            <Text
              style={[
                styles.statValue,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}
              testID="prism-stat-sessions">
              {d.totalSessions}
            </Text>
            <Text
              style={[
                styles.statLabel,
                { color: p.inkMuted, fontFamily: PrismFonts.sans },
              ]}>
              Sessions
            </Text>
          </View>

          <View style={[styles.statDivider, { backgroundColor: p.hairline }]} />

          <View style={styles.statCol}>
            <Text
              style={[
                styles.statValue,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}
              testID="prism-stat-xp">
              {d.xp.toLocaleString()}
            </Text>
            <Text
              style={[
                styles.statLabel,
                { color: p.inkMuted, fontFamily: PrismFonts.sans },
              ]}>
              Total XP
            </Text>
          </View>
        </View>
      </View>

      <PrismRule vertical={24} />

      {/* 8-Axis Luminous Harmonic Spectrum */}
      <View style={styles.sectionHeader}>
        <SerifHeading size={26}>Spectrum</SerifHeading>
        <Text
          style={[
            styles.sectionMeta,
            { color: p.inkMuted, fontFamily: PrismFonts.sans },
          ]}>
          {ratedCount} of 8 tuned
        </Text>
      </View>

      <View style={styles.spectrumCenter} testID="prism-harmonic-spectrum">
        <View
          style={[
            styles.obsidianOrbStage,
            {
              backgroundColor: '#000000',
              borderColor: p.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(12, 13, 17, 0.14)',
            },
          ]}>
          <Svg width={RADAR_SIZE} height={RADAR_SIZE} viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}>
            <Defs>
              <RadialGradient id="prismMindStageGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={focusGlow} stopOpacity={0.18} />
                <Stop offset="55%" stopColor={focusGlow} stopOpacity={0.05} />
                <Stop offset="100%" stopColor="#000000" stopOpacity={0} />
              </RadialGradient>
              <RadialGradient id="prismMindPolyFill" cx="50%" cy="50%" r="54%">
                <Stop offset="0%" stopColor={focusGlow} stopOpacity={0.42} />
                <Stop offset="60%" stopColor="#A5B4FC" stopOpacity={0.18} />
                <Stop offset="100%" stopColor={focusGlow} stopOpacity={0.06} />
              </RadialGradient>
            </Defs>

            {/* Ambient circular studio glow */}
            <Circle
              cx={RADAR_CENTER}
              cy={RADAR_CENTER}
              r={RADAR_CENTER}
              fill="url(#prismMindStageGlow)"
            />

            {/* Crisp concentric hairline rings */}
            {RADAR_RINGS.map((ring) => (
              <Circle
                key={ring}
                cx={RADAR_CENTER}
                cy={RADAR_CENTER}
                r={RADAR_MAX_R * ring}
                fill="none"
                stroke={ring === 1 ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.08)'}
                strokeWidth={ring === 1 ? 1 : 0.75}
              />
            ))}

            {/* 8 radial harmonic hairlines */}
            {radarVertices.map((v) => {
              const isSelected = v.world.key === selectedVertex.world.key;
              return (
                <Line
                  key={`axis-${v.world.key}`}
                  x1={RADAR_CENTER}
                  y1={RADAR_CENTER}
                  x2={v.outer.x}
                  y2={v.outer.y}
                  stroke={isSelected ? hexAlpha(v.world.glow, 0.65) : 'rgba(255, 255, 255, 0.08)'}
                  strokeWidth={isSelected ? 1.25 : 0.75}
                />
              );
            })}

            {/* Origin pinpoint */}
            <Circle
              cx={RADAR_CENTER}
              cy={RADAR_CENTER}
              r={2}
              fill="rgba(255, 255, 255, 0.35)"
            />

            {/* Luminous 8-domain polygon */}
            <Polygon
              points={polygonPoints}
              fill="url(#prismMindPolyFill)"
              stroke="rgba(255, 255, 255, 0.78)"
              strokeWidth={1.6}
              strokeLinejoin="round"
            />

            {/* Spectral outer bloom halos */}
            {radarVertices.map((v) => {
              const isSelected = v.world.key === selectedVertex.world.key;
              return (
                <Circle
                  key={`halo-${v.world.key}`}
                  cx={v.point.x}
                  cy={v.point.y}
                  r={isSelected ? 13 : 7.5}
                  fill={v.world.glow}
                  opacity={isSelected ? 0.34 : 0.18}
                />
              );
            })}

            {/* Spectral vertex dots */}
            {radarVertices.map((v) => {
              const isSelected = v.world.key === selectedVertex.world.key;
              return (
                <Circle
                  key={`dot-${v.world.key}`}
                  cx={v.point.x}
                  cy={v.point.y}
                  r={isSelected ? 5.5 : 3.6}
                  fill={isSelected ? '#FFFFFF' : v.world.glow}
                  stroke={isSelected ? v.world.glow : '#000000'}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
              );
            })}
          </Svg>

          {/* Perimeter domain labels */}
          {radarVertices.map((v) => {
            const isSelected = v.world.key === selectedVertex.world.key;
            return (
              <View
                key={`label-${v.world.key}`}
                pointerEvents="none"
                style={[
                  styles.radarLabelWrap,
                  {
                    left: v.labelPos.x - 36,
                    top: v.labelPos.y - 9,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: isSelected ? v.world.glow : 'rgba(247, 248, 250, 0.48)',
                    fontFamily: PrismFonts.sans,
                    fontSize: 10,
                    fontWeight: isSelected ? '700' : '500',
                    letterSpacing: 0.2,
                    textAlign: 'center',
                  }}>
                  {v.world.name}
                </Text>
              </View>
            );
          })}

          {/* Tappable domain hotspots on both vertices & perimeter labels */}
          {radarVertices.map((v) => (
            <Pressable
              key={`hit-vertex-${v.world.key}`}
              onPress={() => selectWorld(v.world)}
              accessibilityRole="button"
              accessibilityLabel={`Focus ${v.world.name} domain`}
              accessibilityState={{ selected: v.world.key === selectedVertex.world.key }}
              testID={`prism-radar-vertex-${v.world.key}`}
              style={[
                styles.vertexHitZone,
                {
                  left: v.point.x - 22,
                  top: v.point.y - 22,
                },
              ]}
            />
          ))}
          {radarVertices.map((v) => (
            <Pressable
              key={`hit-label-${v.world.key}`}
              onPress={() => selectWorld(v.world)}
              accessibilityRole="button"
              accessibilityLabel={`Select ${v.world.name}`}
              style={[
                styles.vertexHitZone,
                {
                  left: v.labelPos.x - 24,
                  top: v.labelPos.y - 20,
                },
              ]}
            />
          ))}
        </View>
      </View>

      {/* Whisper Domain Pill Selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.domainPillStrip}
        style={styles.domainPillScroll}>
        {PRISM_WORLDS.map((world) => {
          const active = world.key === selectedVertex.world.key;
          return (
            <Pressable
              key={world.key}
              onPress={() => selectWorld(world)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={`prism-domain-pill-${world.key}`}
              style={({ pressed }) => [
                styles.domainPill,
                {
                  backgroundColor: active
                    ? p.dark
                      ? 'rgba(255, 255, 255, 0.11)'
                      : 'rgba(12, 13, 17, 0.08)'
                    : 'transparent',
                  borderColor: active ? hexAlpha(world.glow, 0.6) : p.hairline,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}>
              <View
                style={[
                  styles.domainPillDot,
                  {
                    backgroundColor: world.glow,
                    opacity: active ? 1 : 0.55,
                  },
                ]}
              />
              <Text
                style={{
                  color: active ? p.ink : p.inkSecondary,
                  fontFamily: PrismFonts.sans,
                  fontSize: 13,
                  fontWeight: active ? '600' : '500',
                }}>
                {world.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Live Domain Focus Plate (Editorial, borderless vitrine presence) */}
      <View
        style={[
          styles.focusPlate,
          {
            borderTopColor: p.hairline,
            borderBottomColor: p.hairline,
          },
        ]}
        testID="prism-domain-focus-plate">
        <View style={styles.focusRow}>
          <FloatingArtifact
            source={selectedVertex.world.artwork}
            size={72}
            glowColor={selectedVertex.world.glow}
            secondaryGlow={selectedVertex.world.secondaryGlow}
            levitate
            onPress={handleOpenDomainInsights}
          />

          <View style={styles.focusInfo}>
            <View style={styles.focusNameRow}>
              <SerifHeading size={28}>{selectedVertex.world.name}</SerifHeading>
              <Pressable
                onPress={handleOpenDomainInsights}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`${selectedVertex.world.name} analytics`}
                testID={`prism-domain-details-${selectedVertex.world.key}`}
                style={({ pressed }) => [
                  styles.focusLinkBtn,
                  { opacity: pressed ? 0.6 : 1 },
                ]}>
                <ArrowUpRight size={17} color={p.inkMuted} strokeWidth={1.8} />
              </Pressable>
            </View>

            <Text
              style={[
                styles.focusTelemetryLine,
                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
              ]}>
              {selectedVertex.rating !== null
                ? `${selectedVertex.rating.toLocaleString()} Elo · ${selectedVertex.sessions} ${
                    selectedVertex.sessions === 1 ? 'session' : 'sessions'
                  }`
                : 'Unrated · Ready to calibrate'}
            </Text>

            <View style={styles.focusActionRow}>
              <SpringPressable
                onPress={handleTrainSelectedDomain}
                haptic="medium"
                scaleTo={0.96}
                testID={`prism-train-${selectedVertex.world.key}`}
                accessibilityLabel={`Train ${selectedVertex.world.name}`}
                contentStyle={[
                  styles.trainPill,
                  { backgroundColor: p.ctaFill },
                ]}>
                <Play size={12} color={p.ctaInk} fill={p.ctaInk} strokeWidth={2} />
                <Text
                  style={[
                    styles.trainPillText,
                    { color: p.ctaInk, fontFamily: PrismFonts.sans },
                  ]}>
                  Train {selectedVertex.world.name}
                </Text>
              </SpringPressable>
            </View>
          </View>
        </View>
      </View>

      {/* 12-Week Luminous Rhythm Dot Grid */}
      <View style={[styles.sectionHeader, { marginTop: 30 }]}>
        <SerifHeading size={26}>Rhythm</SerifHeading>
        <Text
          style={[
            styles.sectionMeta,
            { color: p.inkMuted, fontFamily: PrismFonts.sans },
          ]}>
          {rhythmData.practicedCount} active {rhythmData.practicedCount === 1 ? 'day' : 'days'}
        </Text>
      </View>

      <View style={styles.rhythmWrap} testID="prism-rhythm-grid">
        <View style={styles.rhythmMatrix}>
          {rhythmData.weeks.map((week, weekIdx) => (
            <View key={`week-${weekIdx}`} style={styles.rhythmColumn}>
              {week.map((cell) => {
                const isSelected = activeRhythmCell?.key === cell.key;
                const orbColor = cell.practiced
                  ? p.dark
                    ? '#FFFFFF'
                    : '#0C0D11'
                  : cell.covered
                    ? p.amberSoft
                    : p.dark
                      ? 'rgba(255, 255, 255, 0.12)'
                      : 'rgba(12, 13, 17, 0.11)';

                return (
                  <Pressable
                    key={cell.key}
                    onPress={() => selectRhythmCell(cell.key)}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityLabel={`${cell.label}, ${
                      cell.practiced
                        ? 'Practiced'
                        : cell.covered
                          ? 'Streak shielded'
                          : 'Quiet day'
                    }`}
                    testID={`prism-rhythm-orb-${cell.key}`}
                    style={styles.rhythmOrbHit}>
                    <View
                      style={[
                        styles.rhythmOrbRing,
                        isSelected && {
                          borderColor: cell.covered
                            ? p.amber
                            : p.dark
                              ? 'rgba(255, 255, 255, 0.72)'
                              : 'rgba(12, 13, 17, 0.55)',
                          borderWidth: 1.25,
                        },
                        !isSelected && cell.practiced && p.dark && {
                          backgroundColor: 'rgba(255, 255, 255, 0.14)',
                        },
                      ]}>
                      <View
                        style={[
                          styles.rhythmOrb,
                          {
                            backgroundColor: orbColor,
                            borderColor: cell.covered
                              ? p.amber
                              : cell.isToday && !cell.practiced
                                ? p.inkMuted
                                : 'transparent',
                            borderWidth: cell.covered ? 1.5 : cell.isToday && !cell.practiced ? 1 : 0,
                          },
                        ]}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        {/* Inline Selected-Day Readout */}
        {activeRhythmCell ? (
          <View style={styles.rhythmReadout} testID="prism-rhythm-readout">
            <View
              style={[
                styles.rhythmReadoutDot,
                {
                  backgroundColor: activeRhythmCell.practiced
                    ? p.dark
                      ? '#FFFFFF'
                      : '#0C0D11'
                    : activeRhythmCell.covered
                      ? p.amber
                      : p.inkMuted,
                },
              ]}
            />
            <Text
              style={[
                styles.rhythmReadoutText,
                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
              ]}>
              <Text style={{ color: p.ink, fontWeight: '600' }}>
                {activeRhythmCell.label}
              </Text>
              {'  ·  '}
              {activeRhythmCell.practiced
                ? 'Practiced'
                : activeRhythmCell.covered
                  ? 'Streak shielded'
                  : 'Quiet day'}
            </Text>
          </View>
        ) : null}
      </View>

      <PrismRule vertical={26} />

      {/* Minimal Session Journal */}
      <View style={styles.sectionHeader}>
        <SerifHeading size={26}>Journal</SerifHeading>
        <Pressable
          onPress={() => router.push('/progress-activity')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="View full activity history"
          testID="prism-journal-all-activity"
          style={({ pressed }) => [
            styles.historyLink,
            { opacity: pressed ? 0.6 : 1 },
          ]}>
          <Text
            style={[
              styles.historyLinkText,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            All activity
          </Text>
          <ChevronRight size={14} color={p.inkMuted} strokeWidth={2} />
        </Pressable>
      </View>

      {recentSessions.length > 0 ? (
        <View testID="prism-session-journal">
          {recentSessions.map((session, idx) => {
            const meta = resolveGameMetadata(session.gameId);
            const world = getPrismWorldByCategory(meta?.primaryCategory);
            const pct = Math.round(session.normalizedResult * 100);
            return (
              <Pressable
                key={session.id}
                onPress={() => router.push(`/results?id=${encodeURIComponent(session.id)}`)}
                accessibilityRole="button"
                accessibilityLabel={`${meta?.name ?? session.gameId}, ${pct} percent`}
                testID={`prism-session-${session.id}`}
                style={({ pressed }) => [
                  styles.journalRow,
                  idx < recentSessions.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: p.hairline,
                  },
                  { opacity: pressed ? 0.65 : 1 },
                ]}>
                <View
                  style={[
                    styles.journalPigmentDot,
                    { backgroundColor: world.glow },
                  ]}
                />

                <View style={styles.journalMetaCol}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.journalTitle,
                      { color: p.ink, fontFamily: PrismFonts.sans },
                    ]}>
                    {meta?.name ?? session.gameId}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.journalSub,
                      { color: p.inkMuted, fontFamily: PrismFonts.sans },
                    ]}>
                    {world.name} · {formatRelativeDate(session.completedAt, nowMs)}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.journalScore,
                    { color: p.ink, fontFamily: PrismFonts.sans },
                  ]}>
                  {pct}%
                </Text>

                <ChevronRight size={15} color={p.inkMuted} strokeWidth={1.8} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptyJournal} testID="prism-empty-journal">
          <Text
            style={[
              styles.emptyJournalText,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            Your first completed session will appear here.
          </Text>
        </View>
      )}
    </PrismScreen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  heroTelemetry: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
    position: 'relative',
  },
  heroAura: {
    position: 'absolute',
    top: -42,
    alignSelf: 'center',
  },
  mindIndexValue: {
    fontSize: 74,
    fontWeight: '300',
    letterSpacing: -3.2,
    lineHeight: 82,
    fontVariant: ['tabular-nums'],
  },
  mindIndexSub: {
    fontSize: 14,
    fontWeight: '500',
    letterSpacing: 0.1,
    marginTop: 4,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginTop: 28,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '500',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sectionMeta: {
    fontSize: 13,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  spectrumCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  obsidianOrbStage: {
    width: RADAR_SIZE,
    height: RADAR_SIZE,
    borderRadius: RADAR_SIZE / 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  radarLabelWrap: {
    position: 'absolute',
    width: 72,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vertexHitZone: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  domainPillScroll: {
    marginTop: 18,
    marginHorizontal: -22,
  },
  domainPillStrip: {
    paddingHorizontal: 22,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  domainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  domainPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  focusPlate: {
    marginTop: 20,
    paddingVertical: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  focusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  focusInfo: {
    flex: 1,
    gap: 4,
  },
  focusNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  focusLinkBtn: {
    padding: 4,
  },
  focusTelemetryLine: {
    fontSize: 13,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  focusActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  trainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
  },
  trainPillText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  rhythmWrap: {
    gap: 14,
  },
  rhythmMatrix: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  rhythmColumn: {
    alignItems: 'center',
    gap: 8,
  },
  rhythmOrbHit: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rhythmOrbRing: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rhythmOrb: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rhythmReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  rhythmReadoutDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  rhythmReadoutText: {
    fontSize: 13,
    fontWeight: '500',
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  historyLinkText: {
    fontSize: 13,
    fontWeight: '500',
  },
  journalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 15,
  },
  journalPigmentDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  journalMetaCol: {
    flex: 1,
    gap: 2,
  },
  journalTitle: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  journalSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  journalScore: {
    fontSize: 16,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.3,
  },
  emptyJournal: {
    paddingVertical: 18,
  },
  emptyJournalText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
