/**
 * CORTEX — 03 / ATLAS (Cognitive Constellation, 84-Day Practice Mosaic & Field Log).
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { ChevronRight, Flame, Layers, Sparkles, Zap } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, Polygon, RadialGradient, Stop } from 'react-native-svg';

import { useSettings } from '@/components/settings/settings-provider';
import { levelForXp } from '@/rating';
import { resolveGameMetadata } from '@/registry/registry';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { Fonts, type DomainName } from '@/theme/tokens';
import { localDateString } from '@/workout/today';
import {
  CORTEX_DOMAINS,
  getCortexDomainByCategory,
  type CortexDomainMeta,
} from '../artwork';
import { useCortexJournal } from '../data';
import {
  CortexFrame,
  CortexMasthead,
  EditorialRule,
  LiveSparkPulse,
  MonoLabel,
  TactileKey,
  ThemeQuickToggle,
} from '../primitives';
import { useCortexTheme } from '../theme';

const RADAR_SIZE = 296;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_MAX_R = 96;
const RADAR_LABEL_R = 124;
const RADAR_RINGS = [0.25, 0.5, 0.75, 1] as const;

interface MosaicCell {
  key: string;
  label: string;
  practiced: boolean;
  covered: boolean;
  isToday: boolean;
}

function normalizeRatingRadius(rating: number | null): number {
  if (rating === null) return 0.22;
  const t = (rating - 400) / 1200;
  return Math.max(0.25, Math.min(1, 0.25 + t * 0.75));
}

function polarPoint(index: number, total: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return {
    x: RADAR_CENTER + Math.cos(angle) * radius,
    y: RADAR_CENTER + Math.sin(angle) * radius,
  };
}

function formatShortDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatMosaicDate(date: Date): string {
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

export default function AtlasScreen() {
  const p = useCortexTheme();
  const { settings } = useSettings();
  const { data: d } = useCortexJournal();

  const [selectedDomainKey, setSelectedDomainKey] = useState<DomainName>('memory');
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null);

  const today = useMemo(() => localDateString(new Date()), []);
  const level = levelForXp(d.xp);

  const currentStreak = useMemo(() => {
    const state = reconstructStreak(d.dates, today, d.covered);
    return effectiveCurrent(state, today);
  }, [d.dates, d.covered, today]);

  const ratingByCategory = useMemo(() => {
    const map = new Map<string, { rating: number; sessions: number }>();
    for (const row of d.ratings) {
      map.set(row.domain, { rating: row.rating, sessions: row.sessions });
    }
    return map;
  }, [d.ratings]);

  const ratedCount = useMemo(
    () =>
      CORTEX_DOMAINS.filter((dom) => {
        const entry = ratingByCategory.get(dom.category);
        return entry !== undefined && entry.sessions > 0;
      }).length,
    [ratingByCategory],
  );

  const radarVertices = useMemo(
    () =>
      CORTEX_DOMAINS.map((domain, index) => {
        const entry = ratingByCategory.get(domain.category);
        const rated = entry !== undefined && entry.sessions > 0;
        const ratingValue = rated ? Math.round(entry.rating) : null;
        const ratio = normalizeRatingRadius(ratingValue);
        const point = polarPoint(index, CORTEX_DOMAINS.length, ratio * RADAR_MAX_R);
        const outer = polarPoint(index, CORTEX_DOMAINS.length, RADAR_MAX_R);
        const labelPos = polarPoint(index, CORTEX_DOMAINS.length, RADAR_LABEL_R);
        return {
          domain,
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
    () => radarVertices.find((v) => v.domain.key === selectedDomainKey) ?? radarVertices[0],
    [radarVertices, selectedDomainKey],
  );

  const mosaicWeeks = useMemo(() => {
    const activeSet = new Set(d.dates);
    const coveredSet = new Set(d.covered);
    const cells: MosaicCell[] = [];
    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);
    for (let i = 0; i < 84; i += 1) {
      const key = localDateString(cursor);
      cells.unshift({
        key,
        label: formatMosaicDate(cursor),
        practiced: activeSet.has(key),
        covered: !activeSet.has(key) && coveredSet.has(key),
        isToday: i === 0,
      });
      cursor.setDate(cursor.getDate() - 1);
    }
    const weeks: MosaicCell[][] = [];
    for (let w = 0; w < 12; w += 1) {
      weeks.push(cells.slice(w * 7, w * 7 + 7));
    }
    return { weeks, cells };
  }, [d.dates, d.covered]);

  const activeMosaicCell = useMemo(() => {
    if (!selectedCellKey) {
      return mosaicWeeks.cells[mosaicWeeks.cells.length - 1] ?? null;
    }
    return mosaicWeeks.cells.find((c) => c.key === selectedCellKey) ?? null;
  }, [mosaicWeeks.cells, selectedCellKey]);

  const practicedDaysIn84 = useMemo(
    () => mosaicWeeks.cells.filter((c) => c.practiced).length,
    [mosaicWeeks.cells],
  );

  const recentSessions = useMemo(() => d.recent.slice(0, 6), [d.recent]);

  const triggerSelectHaptic = () => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const selectDomain = (domain: CortexDomainMeta) => {
    triggerSelectHaptic();
    setSelectedDomainKey(domain.key);
  };

  const selectMosaicCell = (key: string) => {
    triggerSelectHaptic();
    setSelectedCellKey(key);
  };

  const selectedDomainColor = p.domains[selectedVertex.domain.key].base;

  return (
    <CortexFrame>
      <CortexMasthead
        chapter="03 / ATLAS"
        title={'Your mind,\nin motion.'}
        right={<ThemeQuickToggle />}
      />

      {/* Hero Metrics Strip */}
      <View style={styles.metricsGrid} testID="atlas-metrics-strip">
        <View
          style={[
            styles.metricHeroCard,
            { backgroundColor: p.vellum, borderColor: p.rule },
          ]}>
          <View style={styles.metricTopRow}>
            <MonoLabel size={10}>LIFETIME XP</MonoLabel>
            <Zap size={13} color={p.dark ? p.phosphor : p.ctaBg} strokeWidth={2.4} />
          </View>
          <Text
            style={[
              styles.metricHeroValue,
              { color: p.ink, fontFamily: Fonts.sans },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            testID="atlas-metric-xp">
            {d.xp.toLocaleString()}
          </Text>
        </View>

        <View style={styles.metricSubRow}>
          <View
            style={[
              styles.metricMiniCard,
              { backgroundColor: p.vellum, borderColor: p.rule },
            ]}>
            <View style={styles.metricTopRow}>
              <MonoLabel size={9}>LEVEL</MonoLabel>
              <Sparkles size={12} color={p.brass} strokeWidth={2.2} />
            </View>
            <Text
              style={[styles.metricMiniValue, { color: p.ink, fontFamily: Fonts.sans }]}
              testID="atlas-metric-level">
              {level}
            </Text>
          </View>

          <View
            style={[
              styles.metricMiniCard,
              { backgroundColor: p.vellum, borderColor: p.rule },
            ]}>
            <View style={styles.metricTopRow}>
              <MonoLabel size={9}>STREAK</MonoLabel>
              <Flame size={12} color={p.coral} strokeWidth={2.2} />
            </View>
            <Text
              style={[styles.metricMiniValue, { color: p.ink, fontFamily: Fonts.sans }]}
              testID="atlas-metric-streak">
              {currentStreak}d
            </Text>
          </View>

          <View
            style={[
              styles.metricMiniCard,
              { backgroundColor: p.vellum, borderColor: p.rule },
            ]}>
            <View style={styles.metricTopRow}>
              <MonoLabel size={9}>SESSIONS</MonoLabel>
              <Layers size={12} color={p.emerald} strokeWidth={2.2} />
            </View>
            <Text
              style={[styles.metricMiniValue, { color: p.ink, fontFamily: Fonts.sans }]}
              testID="atlas-metric-sessions">
              {d.totalSessions}
            </Text>
          </View>
        </View>
      </View>

      {/* Interactive 8-Axis Cognitive Constellation Radar */}
      <View
        style={[
          styles.constellationShell,
          { backgroundColor: p.stage, borderColor: p.stageBorder },
        ]}
        testID="atlas-constellation-stage">
        <View style={styles.stageHeader}>
          <View style={styles.stageTitleRow}>
            <LiveSparkPulse color={p.phosphor} size={7} />
            <MonoLabel color={p.stageInk} size={10}>
              COGNITIVE CONSTELLATION
            </MonoLabel>
          </View>
          <MonoLabel color={p.stageMuted} size={10}>
            {ratedCount}/8 CALIBRATED
          </MonoLabel>
        </View>

        <View style={styles.radarContainer}>
          <View style={{ width: RADAR_SIZE, height: RADAR_SIZE }}>
            <Svg width={RADAR_SIZE} height={RADAR_SIZE} viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}>
              <Defs>
                <RadialGradient id="cortexRadarGlow" cx="50%" cy="50%" r="50%">
                  <Stop offset="0%" stopColor={p.phosphor} stopOpacity={0.34} />
                  <Stop offset="75%" stopColor={p.phosphor} stopOpacity={0.14} />
                  <Stop offset="100%" stopColor={p.phosphor} stopOpacity={0.04} />
                </RadialGradient>
              </Defs>

              {/* Concentric dashed range rings */}
              {RADAR_RINGS.map((ring) => (
                <Circle
                  key={ring}
                  cx={RADAR_CENTER}
                  cy={RADAR_CENTER}
                  r={RADAR_MAX_R * ring}
                  fill="none"
                  stroke="rgba(244, 237, 224, 0.16)"
                  strokeWidth={ring === 1 ? 1.2 : 1}
                  strokeDasharray={ring === 1 ? '4 4' : '2 5'}
                />
              ))}

              {/* 8 axis spokes */}
              {radarVertices.map((v) => {
                const isSelected = v.domain.key === selectedVertex.domain.key;
                return (
                  <Line
                    key={`axis-${v.domain.key}`}
                    x1={RADAR_CENTER}
                    y1={RADAR_CENTER}
                    x2={v.outer.x}
                    y2={v.outer.y}
                    stroke={isSelected ? 'rgba(216, 255, 90, 0.55)' : 'rgba(244, 237, 224, 0.12)'}
                    strokeWidth={isSelected ? 1.6 : 1}
                  />
                );
              })}

              {/* Center origin reticle */}
              <Circle
                cx={RADAR_CENTER}
                cy={RADAR_CENTER}
                r={3}
                fill={p.stageMuted}
                opacity={0.5}
              />

              {/* Phosphor-lime filled cognitive polygon */}
              <Polygon
                points={polygonPoints}
                fill="url(#cortexRadarGlow)"
                stroke={p.phosphor}
                strokeWidth={2.2}
                strokeLinejoin="round"
              />

              {/* Domain-colored vertex stars */}
              {radarVertices.map((v) => {
                const isSelected = v.domain.key === selectedVertex.domain.key;
                const dotColor = p.domains[v.domain.key].base;
                return (
                  <Circle
                    key={`halo-${v.domain.key}`}
                    cx={v.point.x}
                    cy={v.point.y}
                    r={isSelected ? 11 : 6}
                    fill={dotColor}
                    opacity={isSelected ? 0.34 : 0.18}
                  />
                );
              })}
              {radarVertices.map((v) => {
                const isSelected = v.domain.key === selectedVertex.domain.key;
                const dotColor = p.domains[v.domain.key].base;
                return (
                  <Circle
                    key={`dot-${v.domain.key}`}
                    cx={v.point.x}
                    cy={v.point.y}
                    r={isSelected ? 6 : 4.2}
                    fill={dotColor}
                    stroke={isSelected ? p.stageInk : p.stage}
                    strokeWidth={isSelected ? 2 : 1.4}
                  />
                );
              })}
            </Svg>

            {/* Axis labels */}
            {radarVertices.map((v) => {
              const isSelected = v.domain.key === selectedVertex.domain.key;
              return (
                <View
                  key={`label-${v.domain.key}`}
                  pointerEvents="none"
                  style={[
                    styles.radarLabelWrap,
                    {
                      left: v.labelPos.x - 34,
                      top: v.labelPos.y - 10,
                    },
                  ]}>
                  <Text
                    style={{
                      color: isSelected ? p.phosphor : p.stageMuted,
                      fontFamily: Fonts.mono,
                      fontSize: 9,
                      fontWeight: '700',
                      letterSpacing: 0.9,
                      textTransform: 'uppercase',
                      textAlign: 'center',
                    }}>
                    {v.domain.shortName}
                  </Text>
                </View>
              );
            })}

            {/* Tappable invisible Pressable hit zones over every vertex */}
            {radarVertices.map((v) => (
              <Pressable
                key={`hit-${v.domain.key}`}
                onPress={() => selectDomain(v.domain)}
                accessibilityRole="button"
                accessibilityLabel={`Inspect ${v.domain.shortName} domain`}
                accessibilityState={{ selected: v.domain.key === selectedVertex.domain.key }}
                testID={`atlas-radar-vertex-${v.domain.key}`}
                style={[
                  styles.vertexHitZone,
                  {
                    left: v.point.x - 22,
                    top: v.point.y - 22,
                  },
                ]}
              />
            ))}
          </View>
        </View>

        {/* Quick domain chip row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}>
          {CORTEX_DOMAINS.map((domain) => {
            const active = domain.key === selectedVertex.domain.key;
            const dotColor = p.domains[domain.key].base;
            return (
              <Pressable
                key={domain.key}
                onPress={() => selectDomain(domain)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`atlas-domain-chip-${domain.key}`}
                style={({ pressed }) => [
                  styles.domainChip,
                  {
                    backgroundColor: active ? p.stageRaised : 'rgba(244, 237, 224, 0.05)',
                    borderColor: active ? p.phosphor : 'rgba(244, 237, 224, 0.14)',
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}>
                <View style={[styles.chipDot, { backgroundColor: dotColor }]} />
                <Text
                  style={{
                    color: active ? p.stageInk : p.stageMuted,
                    fontFamily: Fonts.mono,
                    fontSize: 10,
                    fontWeight: '700',
                    letterSpacing: 0.8,
                  }}>
                  {domain.shortName.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Attached Domain Focus Plate */}
        <View
          style={[
            styles.focusPlate,
            { backgroundColor: p.stageRaised, borderColor: p.stageBorder },
          ]}
          testID="atlas-domain-focus-plate">
          <View style={styles.focusTopRow}>
            <Image
              source={selectedVertex.domain.artwork}
              style={[styles.focusArtwork, { borderColor: selectedDomainColor }]}
              resizeMode="cover"
            />
            <View style={styles.focusMeta}>
              <View style={styles.focusBadgeRow}>
                <MonoLabel color={selectedDomainColor} size={10}>
                  {selectedVertex.domain.chapter} · {selectedVertex.domain.category}
                </MonoLabel>
              </View>
              <Text
                style={[
                  styles.focusRoomTitle,
                  { color: p.stageInk, fontFamily: Fonts.sans },
                ]}>
                {selectedVertex.domain.roomTitle}
              </Text>
              <View style={styles.ratingReadoutRow}>
                <Text
                  style={[
                    styles.focusRatingNumber,
                    {
                      color: selectedVertex.rating !== null ? p.phosphor : p.stageMuted,
                      fontFamily: Fonts.mono,
                    },
                  ]}>
                  {selectedVertex.rating !== null ? selectedVertex.rating : '—'}
                </Text>
                <MonoLabel color={p.stageMuted} size={9}>
                  {selectedVertex.rating !== null
                    ? `RATING · ${selectedVertex.sessions} ${selectedVertex.sessions === 1 ? 'RUN' : 'RUNS'}`
                    : 'UNRATED BASELINE'}
                </MonoLabel>
              </View>
            </View>
          </View>

          <Text
            style={[
              styles.focusPoetic,
              { color: p.stageMuted, fontFamily: Fonts.sans },
            ]}>
            {selectedVertex.domain.poeticLine}
          </Text>

          <TactileKey
            variant="phosphor"
            label={`Train ${selectedVertex.domain.shortName} →`}
            trailing={null}
            onPress={() => router.push(`/game-detail/${selectedVertex.domain.flagshipGameId}`)}
            testID={`atlas-train-${selectedVertex.domain.key}`}
          />
        </View>
      </View>

      <EditorialRule marginVertical={22} />

      {/* 84-Day Tactile Practice Mosaic */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel size={11}>84-DAY PRACTICE MOSAIC</MonoLabel>
        <MonoLabel color={p.ink} size={10}>
          {practicedDaysIn84} ACTIVE DAYS
        </MonoLabel>
      </View>

      <View
        style={[
          styles.mosaicCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}
        testID="atlas-practice-mosaic">
        <View style={styles.mosaicGrid}>
          {mosaicWeeks.weeks.map((week, weekIdx) => (
            <View key={`w-${weekIdx}`} style={styles.mosaicCol}>
              {week.map((cell) => {
                const isSelected = activeMosaicCell?.key === cell.key;
                const bg = cell.practiced
                  ? p.dark
                    ? p.phosphor
                    : p.emerald
                  : cell.covered
                    ? p.brass
                    : p.field;
                return (
                  <Pressable
                    key={cell.key}
                    onPress={() => selectMosaicCell(cell.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${cell.label}, ${
                      cell.practiced ? 'Practiced' : cell.covered ? 'Streak covered' : 'Rest day'
                    }`}
                    testID={`atlas-mosaic-cell-${cell.key}`}
                    style={[
                      styles.mosaicCell,
                      {
                        backgroundColor: bg,
                        borderColor: isSelected
                          ? p.ink
                          : cell.isToday
                            ? p.ruleStrong
                            : 'transparent',
                        borderWidth: isSelected ? 2 : cell.isToday ? 1 : 0,
                      },
                    ]}
                  />
                );
              })}
            </View>
          ))}
        </View>

        {activeMosaicCell ? (
          <View
            style={[
              styles.mosaicReadout,
              { backgroundColor: p.field, borderColor: p.rule },
            ]}
            testID="atlas-mosaic-readout">
            <View
              style={[
                styles.readoutDot,
                {
                  backgroundColor: activeMosaicCell.practiced
                    ? p.dark
                      ? p.phosphor
                      : p.emerald
                    : activeMosaicCell.covered
                      ? p.brass
                      : p.muted,
                },
              ]}
            />
            <Text
              style={{
                color: p.ink,
                fontFamily: Fonts.mono,
                fontSize: 11,
                fontWeight: '700',
                letterSpacing: 0.4,
              }}>
              {activeMosaicCell.label} ·{' '}
              {activeMosaicCell.practiced
                ? 'Practiced'
                : activeMosaicCell.covered
                  ? 'Protected'
                  : 'Rest day'}
            </Text>
          </View>
        ) : null}
      </View>

      <EditorialRule marginVertical={22} />

      {/* Recent Field Log */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel size={11}>RECENT FIELD LOG</MonoLabel>
        <MonoLabel color={p.muted} size={10}>
          LAST {recentSessions.length} RUNS
        </MonoLabel>
      </View>

      {recentSessions.length > 0 ? (
        <View
          style={[
            styles.logCard,
            { backgroundColor: p.vellum, borderColor: p.rule },
          ]}
          testID="atlas-field-log">
          {recentSessions.map((session, idx) => {
            const meta = resolveGameMetadata(session.gameId);
            const domain = getCortexDomainByCategory(meta?.primaryCategory);
            const pct = Math.round(session.normalizedResult * 100);
            const accent = p.domains[domain.key];
            return (
              <Pressable
                key={session.id}
                onPress={() =>
                  router.push(`/results?id=${encodeURIComponent(session.id)}`)
                }
                accessibilityRole="button"
                accessibilityLabel={`${meta?.name ?? session.gameId}, ${pct} percent`}
                testID={`atlas-session-${session.id}`}
                style={({ pressed }) => [
                  styles.logRow,
                  idx < recentSessions.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: p.rule,
                  },
                  { opacity: pressed ? 0.72 : 1 },
                ]}>
                <Image
                  source={domain.artwork}
                  style={[styles.logThumb, { borderColor: accent.base }]}
                  resizeMode="cover"
                />
                <View style={styles.logTextCol}>
                  <Text
                    style={[styles.logTitle, { color: p.ink, fontFamily: Fonts.sans }]}
                    numberOfLines={1}>
                    {meta?.name ?? session.gameId}
                  </Text>
                  <MonoLabel size={10} color={p.muted}>
                    {domain.shortName} · {formatShortDate(session.completedAt)}
                  </MonoLabel>
                </View>
                <View
                  style={[
                    styles.pctBadge,
                    { backgroundColor: accent.soft, borderColor: accent.base },
                  ]}>
                  <Text
                    style={{
                      color: accent.softText,
                      fontFamily: Fonts.mono,
                      fontSize: 12,
                      fontWeight: '800',
                      fontVariant: ['tabular-nums'],
                    }}>
                    {pct}%
                  </Text>
                </View>
                <ChevronRight size={16} color={p.muted} strokeWidth={2.2} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View
          style={[
            styles.emptyLogCard,
            { backgroundColor: p.vellum, borderColor: p.rule },
          ]}
          testID="atlas-empty-log">
          <Text style={[styles.emptyTitle, { color: p.ink, fontFamily: Fonts.sans }]}>
            No field runs recorded yet.
          </Text>
          <TactileKey
            variant="primary"
            label="Explore Chambers"
            onPress={() => router.push('/games')}
            style={{ marginTop: 12 }}
          />
        </View>
      )}

      <TactileKey
        variant="secondary"
        label="Full Training History"
        onPress={() => router.push('/progress-detail')}
        style={{ marginTop: 14 }}
        testID="atlas-progress-detail-link"
      />
    </CortexFrame>
  );
}

const styles = StyleSheet.create({
  metricsGrid: {
    gap: 10,
    marginBottom: 18,
  },
  metricHeroCard: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  metricHeroValue: {
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -1.6,
    fontVariant: ['tabular-nums'],
  },
  metricSubRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricMiniCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  metricMiniValue: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  constellationShell: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 16,
    overflow: 'hidden',
  },
  stageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  stageTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  radarContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  radarLabelWrap: {
    position: 'absolute',
    width: 68,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vertexHitZone: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  domainChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  focusPlate: {
    marginTop: 12,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  focusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  focusArtwork: {
    width: 78,
    height: 78,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  focusMeta: {
    flex: 1,
    gap: 3,
  },
  focusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  focusRoomTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  ratingReadoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 2,
  },
  focusRatingNumber: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  focusPoetic: {
    fontSize: 13,
    lineHeight: 19,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  mosaicCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 12,
  },
  mosaicGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  mosaicCol: {
    flex: 1,
    gap: 4,
  },
  mosaicCell: {
    aspectRatio: 1,
    borderRadius: 5,
  },
  mosaicReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  readoutDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  logCard: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  logRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  logThumb: {
    width: 44,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
  },
  logTextCol: {
    flex: 1,
    gap: 3,
  },
  logTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  pctBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  emptyLogCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
});
