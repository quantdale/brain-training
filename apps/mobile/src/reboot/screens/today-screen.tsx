/**
 * CORTEX 01 / TODAY — Tactile Cognitive Observatory Dashboard.
 *
 * Centerpiece daily expedition canvas with bespoke Nano Banana artwork,
 * rotating celestial compass reticle, interactive constellation route map,
 * live stop inspector, inline "Daily Spark" learn-by-doing micro-puzzle,
 * and numbered expedition circuit list.
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  Check,
  ChevronRight,
  Coins,
  Compass,
  Flame,
  RefreshCw,
  Shuffle,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { useSettings } from '@/components/settings/settings-provider';
import { getAllGameDefinitions } from '@/registry/registry';
import type { GameDefinition } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { Fonts } from '@/theme/tokens';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';
import {
  CORTEX_HERO_ART,
  getCortexDomainByCategory,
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
import { domainKeyForCategory, useCortexTheme } from '../theme';

/* ── Inline "Daily Spark" Micro-Puzzle Bank ─────────────────────────────── */

interface SparkPuzzle {
  readonly id: string;
  readonly kind: 'CHROMATIC CLASH' | 'MENTAL ARITHMETIC' | 'PATTERN SEQUENCE';
  readonly prompt: string;
  readonly displayText: string;
  readonly displayColor?: string;
  readonly sequence?: readonly string[];
  readonly options: readonly { label: string; swatch?: string }[];
  readonly correctIndex: number;
}

const SPARK_PUZZLES: readonly SparkPuzzle[] = [
  {
    id: 'stroop-1',
    kind: 'CHROMATIC CLASH',
    prompt: 'TAP THE INK COLOR',
    displayText: 'CRIMSON',
    displayColor: '#3B82F6',
    options: [
      { label: 'Crimson', swatch: '#EF4444' },
      { label: 'Cobalt', swatch: '#3B82F6' },
      { label: 'Amber', swatch: '#F59E0B' },
    ],
    correctIndex: 1,
  },
  {
    id: 'math-1',
    kind: 'MENTAL ARITHMETIC',
    prompt: 'SOLVE IN ONE GLANCE',
    displayText: '27 + 18 = ?',
    options: [{ label: '43' }, { label: '45' }, { label: '47' }],
    correctIndex: 1,
  },
  {
    id: 'pattern-1',
    kind: 'PATTERN SEQUENCE',
    prompt: 'COMPLETE THE SERIES',
    displayText: '',
    sequence: ['4', '9', '16', '25', '?'],
    options: [{ label: '32' }, { label: '36' }, { label: '42' }],
    correctIndex: 1,
  },
  {
    id: 'stroop-2',
    kind: 'CHROMATIC CLASH',
    prompt: 'TAP THE INK COLOR',
    displayText: 'COBALT',
    displayColor: '#10B981',
    options: [
      { label: 'Emerald', swatch: '#10B981' },
      { label: 'Cobalt', swatch: '#3B82F6' },
      { label: 'Violet', swatch: '#8B5CF6' },
    ],
    correctIndex: 0,
  },
  {
    id: 'math-2',
    kind: 'MENTAL ARITHMETIC',
    prompt: 'SOLVE IN ONE GLANCE',
    displayText: '84 − 29 = ?',
    options: [{ label: '55' }, { label: '57' }, { label: '65' }],
    correctIndex: 0,
  },
  {
    id: 'pattern-2',
    kind: 'PATTERN SEQUENCE',
    prompt: 'COMPLETE THE SERIES',
    displayText: '',
    sequence: ['3', '6', '12', '24', '?'],
    options: [{ label: '36' }, { label: '44' }, { label: '48' }],
    correctIndex: 2,
  },
  {
    id: 'stroop-3',
    kind: 'CHROMATIC CLASH',
    prompt: 'TAP THE INK COLOR',
    displayText: 'EMERALD',
    displayColor: '#F59E0B',
    options: [
      { label: 'Emerald', swatch: '#10B981' },
      { label: 'Coral', swatch: '#F97316' },
      { label: 'Amber', swatch: '#F59E0B' },
    ],
    correctIndex: 2,
  },
  {
    id: 'math-3',
    kind: 'MENTAL ARITHMETIC',
    prompt: 'SOLVE IN ONE GLANCE',
    displayText: '14 × 6 = ?',
    options: [{ label: '78' }, { label: '84' }, { label: '92' }],
    correctIndex: 1,
  },
  {
    id: 'pattern-3',
    kind: 'PATTERN SEQUENCE',
    prompt: 'COMPLETE THE SERIES',
    displayText: '',
    sequence: ['7', '12', '17', '22', '?'],
    options: [{ label: '27' }, { label: '26' }, { label: '29' }],
    correctIndex: 0,
  },
];

/* ── Route Constellation Geometry ───────────────────────────────────────── */

interface NodeCoord {
  readonly xPct: number;
  readonly yPct: number;
  readonly svgX: number;
  readonly svgY: number;
}

const SVG_W = 320;
const SVG_H = 112;

function computeRouteCoords(count: number): NodeCoord[] {
  const n = Math.max(1, count);
  if (n === 1) {
    return [{ xPct: 50, yPct: 50, svgX: SVG_W / 2, svgY: SVG_H / 2 }];
  }
  const coords: NodeCoord[] = [];
  const padX = 32;
  const usableW = SVG_W - padX * 2;
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const svgX = padX + t * usableW;
    // Gentle celestial sine wave across the observatory chart.
    const wave = Math.sin(t * Math.PI * 1.65 - 0.35);
    const svgY = SVG_H * 0.5 + wave * 24;
    coords.push({
      xPct: (svgX / SVG_W) * 100,
      yPct: (svgY / SVG_H) * 100,
      svgX,
      svgY,
    });
  }
  return coords;
}

function buildSmoothPath(coords: readonly NodeCoord[]): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].svgX} ${coords[0].svgY}`;
  let d = `M ${coords[0].svgX.toFixed(1)} ${coords[0].svgY.toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const midX = ((prev.svgX + curr.svgX) / 2).toFixed(1);
    d += ` C ${midX} ${prev.svgY.toFixed(1)}, ${midX} ${curr.svgY.toFixed(1)}, ${curr.svgX.toFixed(1)} ${curr.svgY.toFixed(1)}`;
  }
  return d;
}

function formatObservatoryDate(): string {
  try {
    return new Date()
      .toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
      .toUpperCase();
  } catch {
    return localDateString();
  }
}

/* ── Main Today Screen ──────────────────────────────────────────────────── */

export default function CortexTodayScreen() {
  const p = useCortexTheme();
  const { settings, reduceAnimationsOverride } = useSettings();
  const today = localDateString();
  const formattedDate = useMemo(() => formatObservatoryDate(), []);

  const j = useCortexJournal();
  const w = useWorkout({
    domainRatings: j.data.ratings,
    recentGameIds: j.data.recentGameIds,
    balance: j.data.balance,
    evidenceReady: j.loaded,
  });

  const allGames = useMemo(() => getAllGameDefinitions(), []);
  const gameById = useMemo(() => {
    const map = new Map<string, GameDefinition>();
    for (const g of allGames) {
      map.set(g.id, g);
    }
    return map;
  }, [allGames]);

  const inst = w.instance;
  const stops: GameDefinition[] = useMemo(() => {
    if (!inst) return [];
    return inst.gameIds
      .map((id) => gameById.get(id))
      .filter((g): g is GameDefinition => g !== undefined);
  }, [inst, gameById]);

  const currentIndex = inst?.currentIndex ?? 0;
  const skippedSet = useMemo(
    () => new Set(inst?.skippedIndices ?? []),
    [inst?.skippedIndices],
  );
  const isCompleted = w.status === 'completed';

  // Selected node in the Hero Stop Inspector; tracks active leg by default.
  const [selectedStop, setSelectedStop] = useState<number>(0);
  useEffect(() => {
    if (stops.length === 0) return;
    const clamped = Math.min(currentIndex, stops.length - 1);
    setSelectedStop(clamped);
  }, [currentIndex, stops.length, inst?.rerollAttempt]);

  const activeInspectorIndex =
    stops.length > 0 ? Math.min(selectedStop, stops.length - 1) : 0;
  const inspectedGame = stops[activeInspectorIndex] ?? null;
  const inspectedDomain = inspectedGame
    ? getCortexDomainByCategory(inspectedGame.primaryCategory)
    : null;
  const inspectedColor = inspectedGame
    ? p.domains[domainKeyForCategory(inspectedGame.primaryCategory)].base
    : p.phosphor;

  const inspectedStatus = useMemo(() => {
    if (!inspectedGame) return 'READY';
    if (skippedSet.has(activeInspectorIndex)) return 'SKIPPED';
    if (isCompleted || activeInspectorIndex < currentIndex) return 'COMPLETED';
    if (activeInspectorIndex === currentIndex) return 'NEXT STOP';
    return 'UPCOMING';
  }, [activeInspectorIndex, currentIndex, inspectedGame, isCompleted, skippedSet]);

  // Streak telemetry.
  const currentStreak = useMemo(() => {
    const streak = reconstructStreak(j.data.dates, today, j.data.covered);
    return effectiveCurrent(streak, today);
  }, [j.data.dates, j.data.covered, today]);

  // Rotating celestial compass reticle animation.
  const compassRot = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) return;
    const spin = Animated.loop(
      Animated.timing(compassRot, {
        toValue: 1,
        duration: 48000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.24,
          duration: 1200,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1200,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    spin.start();
    pulse.start();
    return () => {
      spin.stop();
      pulse.stop();
    };
  }, [compassRot, pulseAnim, reduceAnimationsOverride]);

  const compassSpinStyle = {
    transform: [
      {
        rotate: compassRot.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '360deg'],
        }),
      },
    ],
  };

  // Constellation coordinates & SVG path.
  const coords = useMemo(() => computeRouteCoords(stops.length), [stops.length]);
  const routePath = useMemo(() => buildSmoothPath(coords), [coords]);

  // Primary Expedition CTA.
  const completedCount = isCompleted
    ? stops.length
    : Math.max(0, Math.min(currentIndex, stops.length));

  const ctaLabel = isCompleted
    ? 'Review Expedition'
    : currentIndex > 0
      ? `Continue Stop ${Math.min(currentIndex + 1, Math.max(1, stops.length))}`
      : 'Start Expedition';

  const ctaSublabel = isCompleted
    ? `${stops.length} of ${stops.length} stops logged today`
    : inspectedGame
      ? `Stop ${String(Math.min(currentIndex + 1, Math.max(1, stops.length))).padStart(2, '0')} · ${
          stops[Math.min(currentIndex, Math.max(0, stops.length - 1))]?.name ?? inspectedGame.name
        }`
      : 'Preparing today’s circuit';

  const handleLaunchExpedition = useCallback(() => {
    if (!inst) return;
    router.push(('/workout/' + encodeURIComponent(inst.date)) as Href);
  }, [inst]);

  // Shuffle / Reroll circuit.
  const [rerolling, setRerolling] = useState(false);
  const handleReroll = useCallback(async () => {
    if (rerolling || !w.canReroll) return;
    setRerolling(true);
    try {
      await w.reroll();
    } catch {
      // useWorkout handles rollback safely; stay calm and keep current circuit.
    } finally {
      setRerolling(false);
    }
  }, [rerolling, w]);

  const shuffleSublabel = isCompleted
    ? 'Today’s circuit is complete'
    : w.rerollExhausted
      ? 'No shuffles remaining today'
      : w.rerollCostNow === 0
        ? 'Free daily shuffle'
        : `${w.rerollCostNow} coins`;

  /* ── Daily Spark Micro-Puzzle State ───────────────────────────────────── */
  const [sparkIdx, setSparkIdx] = useState(0);
  const [pickedOpt, setPickedOpt] = useState<number | null>(null);
  const [sparksEarned, setSparksEarned] = useState(0);
  const [solvedCurrent, setSolvedCurrent] = useState(false);

  const puzzle = SPARK_PUZZLES[sparkIdx % SPARK_PUZZLES.length];
  const isCorrectPick = pickedOpt !== null && pickedOpt === puzzle.correctIndex;

  const handleSparkAnswer = useCallback(
    (index: number) => {
      setPickedOpt(index);
      const correct = index === puzzle.correctIndex;
      if (settings.haptics && Platform.OS !== 'web') {
        if (correct) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        }
      }
      if (correct && !solvedCurrent) {
        setSolvedCurrent(true);
        setSparksEarned((n) => n + 1);
      }
    },
    [puzzle.correctIndex, settings.haptics, solvedCurrent],
  );

  const handleNextSpark = useCallback(() => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    setSparkIdx((i) => (i + 1) % SPARK_PUZZLES.length);
    setPickedOpt(null);
    setSolvedCurrent(false);
  }, [settings.haptics]);

  const handleSelectNode = useCallback(
    (idx: number) => {
      if (settings.haptics && Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => {});
      }
      setSelectedStop(idx);
    },
    [settings.haptics],
  );

  return (
    <CortexFrame>
      <CortexMasthead
        chapter="01 / TODAY"
        title={'Make time\nto think.'}
        right={<ThemeQuickToggle />}
      />

      {/* ── Live Observatory Telemetry Strip ────────────────────────────── */}
      <View style={styles.telemetryStrip} testID="cortex-today-telemetry">
        <View
          style={[
            styles.dateChip,
            { backgroundColor: p.field, borderColor: p.rule },
          ]}>
          <MonoLabel color={p.inkSecondary} size={10}>
            {formattedDate}
          </MonoLabel>
        </View>

        <View style={styles.telemetryRight}>
          <View
            testID="home-streak-card"
            accessible
            accessibilityLabel={`${currentStreak} day streak`}
            style={[
              styles.metricPill,
              { backgroundColor: p.coralSoft, borderColor: p.coral + '44' },
            ]}>
            <Flame size={14} color={p.coral} strokeWidth={2.4} />
            <Text style={[styles.metricValue, { color: p.coral }]}>
              {currentStreak}
            </Text>
            <MonoLabel color={p.coral} size={9}>
              {currentStreak === 1 ? 'DAY' : 'DAYS'}
            </MonoLabel>
          </View>

          <View
            testID="home-stat-coins"
            accessible
            accessibilityLabel={`${j.data.balance} coins`}
            style={[
              styles.metricPill,
              { backgroundColor: p.brassSoft, borderColor: p.brass + '55' },
            ]}>
            <Coins size={14} color={p.brass} strokeWidth={2.3} />
            <Text style={[styles.metricValue, { color: p.brassInk }]}>
              {j.data.balance}
            </Text>
          </View>
        </View>
      </View>

      {/* ── Hero Expedition Canvas ──────────────────────────────────────── */}
      <View
        testID="cortex-hero-expedition"
        style={[
          styles.heroCard,
          { backgroundColor: p.stage, borderColor: p.stageBorder },
        ]}>
        {/* Full-bleed Nano Banana artwork */}
        <Image
          source={
            p.dark
              ? CORTEX_HERO_ART.expeditionDark
              : CORTEX_HERO_ART.expeditionLight
          }
          style={[StyleSheet.absoluteFillObject, { width: '100%', height: '100%' }]}
          resizeMode="cover"
        />
        {/* Nocturnal observatory scrim */}
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: p.dark ? 'rgba(9, 15, 17, 0.72)' : 'rgba(15, 29, 24, 0.72)' },
          ]}
        />

        {/* Rotating celestial compass reticle */}
        <Animated.View
          pointerEvents="none"
          style={[styles.compassLayer, compassSpinStyle]}>
          <Svg width={240} height={240} viewBox="0 0 240 240">
            <Circle
              cx={120}
              cy={120}
              r={104}
              stroke="rgba(216, 255, 90, 0.14)"
              strokeWidth={1}
              strokeDasharray="4 6"
              fill="none"
            />
            <Circle
              cx={120}
              cy={120}
              r={72}
              stroke="rgba(244, 237, 224, 0.10)"
              strokeWidth={1}
              fill="none"
            />
            <Line
              x1={120}
              y1={8}
              x2={120}
              y2={28}
              stroke="rgba(216, 255, 90, 0.35)"
              strokeWidth={1.5}
            />
            <Line
              x1={120}
              y1={212}
              x2={120}
              y2={232}
              stroke="rgba(216, 255, 90, 0.25)"
              strokeWidth={1.5}
            />
            <Line
              x1={8}
              y1={120}
              x2={28}
              y2={120}
              stroke="rgba(216, 255, 90, 0.25)"
              strokeWidth={1.5}
            />
            <Line
              x1={212}
              y1={120}
              x2={232}
              y2={120}
              stroke="rgba(216, 255, 90, 0.25)"
              strokeWidth={1.5}
            />
          </Svg>
        </Animated.View>

        <View style={styles.heroInner}>
          {/* Hero top telemetry row */}
          <View style={styles.heroHeaderRow}>
            <View style={styles.heroLiveRow}>
              <LiveSparkPulse color={p.phosphor} size={7} />
              <MonoLabel color={p.phosphor} size={10}>
                DAILY EXPEDITION
              </MonoLabel>
            </View>
            <View
              style={[
                styles.heroProgressPill,
                { borderColor: p.stageBorder, backgroundColor: 'rgba(10, 18, 16, 0.65)' },
              ]}>
              <MonoLabel color={p.stageInk} size={10}>
                {isCompleted
                  ? 'COMPLETE'
                  : `${completedCount} / ${Math.max(1, stops.length)} STOPS`}
              </MonoLabel>
            </View>
          </View>

          {/* Interactive SVG Constellation Route */}
          <View style={styles.constellationBox}>
            <Svg
              width="100%"
              height={SVG_H}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              preserveAspectRatio="none">
              {/* Subtle horizontal observatory horizon rule */}
              <Line
                x1={12}
                y1={SVG_H / 2}
                x2={SVG_W - 12}
                y2={SVG_H / 2}
                stroke="rgba(244, 237, 224, 0.08)"
                strokeWidth={1}
                strokeDasharray="2 5"
              />
              {/* Route connecting curve */}
              {routePath ? (
                <>
                  <Path
                    d={routePath}
                    stroke="rgba(216, 255, 90, 0.22)"
                    strokeWidth={6}
                    strokeLinecap="round"
                    fill="none"
                  />
                  <Path
                    d={routePath}
                    stroke="rgba(244, 237, 224, 0.55)"
                    strokeWidth={1.8}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    fill="none"
                  />
                </>
              ) : null}
            </Svg>

            {/* Interactive stop nodes overlaid at exact SVG coordinates */}
            <View style={StyleSheet.absoluteFillObject}>
              {stops.map((stop, idx) => {
                const pt = coords[idx];
                if (!pt) return null;
                const dKey = domainKeyForCategory(stop.primaryCategory);
                const pigment = p.domains[dKey].base;
                const done = isCompleted || (idx < currentIndex && !skippedSet.has(idx));
                const active = !isCompleted && idx === currentIndex;
                const selected = idx === activeInspectorIndex;

                return (
                  <Pressable
                    key={`${stop.id}-${idx}`}
                    testID={`cortex-route-node-${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Inspect stop ${idx + 1}: ${stop.name}`}
                    onPress={() => handleSelectNode(idx)}
                    style={[
                      styles.nodeAnchor,
                      {
                        left: `${pt.xPct}%`,
                        top: `${pt.yPct}%`,
                      },
                    ]}>
                    {active ? (
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.nodePulseRing,
                          {
                            borderColor: p.phosphor,
                            transform: [{ scale: pulseAnim }],
                          },
                        ]}
                      />
                    ) : null}
                    <View
                      style={[
                        styles.nodeCircle,
                        {
                          backgroundColor: done ? p.emerald : pigment,
                          borderColor: selected ? p.phosphor : 'rgba(244, 237, 224, 0.85)',
                          borderWidth: selected ? 3 : 1.5,
                        },
                      ]}>
                      {done ? (
                        <Check size={15} color="#0D1713" strokeWidth={3} />
                      ) : (
                        <Text style={styles.nodeNumber}>
                          {String(idx + 1).padStart(2, '0')}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Interactive Stop Inspector Plate */}
          {inspectedGame && inspectedDomain ? (
            <Pressable
              testID="cortex-stop-inspector"
              onPress={() =>
                router.push(('/game-detail/' + inspectedGame.id) as Href)
              }
              style={({ pressed }) => [
                styles.inspectorPlate,
                {
                  backgroundColor: 'rgba(14, 24, 21, 0.86)',
                  borderColor: inspectedColor + '77',
                  opacity: pressed ? 0.9 : 1,
                },
              ]}>
              <Image
                source={inspectedDomain.artwork}
                style={[styles.inspectorThumb, { borderColor: inspectedColor }]}
                resizeMode="cover"
              />
              <View style={styles.inspectorCopy}>
                <View style={styles.inspectorTopLine}>
                  <MonoLabel color={inspectedColor} size={10}>
                    {`${String(activeInspectorIndex + 1).padStart(2, '0')} · ${inspectedDomain.roomTitle}`}
                  </MonoLabel>
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.inspectorTitle, { color: p.stageInk }]}>
                  {inspectedGame.name}
                </Text>
                <View style={styles.inspectorMetaRow}>
                  <View
                    style={[
                      styles.statusTag,
                      {
                        backgroundColor:
                          inspectedStatus === 'COMPLETED'
                            ? 'rgba(62, 224, 154, 0.18)'
                            : inspectedStatus === 'NEXT STOP'
                              ? 'rgba(216, 255, 90, 0.18)'
                              : 'rgba(244, 237, 224, 0.10)',
                      },
                    ]}>
                    <MonoLabel
                      size={9}
                      color={
                        inspectedStatus === 'COMPLETED'
                          ? '#3EE09A'
                          : inspectedStatus === 'NEXT STOP'
                            ? p.phosphor
                            : p.stageMuted
                      }>
                      {inspectedStatus}
                    </MonoLabel>
                  </View>
                  <MonoLabel color={p.stageMuted} size={9}>
                    {inspectedGame.primaryCategory}
                  </MonoLabel>
                </View>
              </View>
              <ChevronRight size={18} color={p.stageMuted} />
            </Pressable>
          ) : null}

          {/* Primary 3D Tactile Expedition Launch Key */}
          <TactileKey
            testID="home-hero-cta"
            variant="phosphor"
            label={ctaLabel}
            sublabel={ctaSublabel}
            disabled={!inst}
            onPress={handleLaunchExpedition}
            leading={<Compass size={20} color={p.phosphorInk} strokeWidth={2.4} />}
          />
        </View>
      </View>

      {/* ── Inline "Daily Spark" Learn-By-Doing Micro-Puzzle ────────────── */}
      <View
        testID="cortex-daily-spark"
        style={[
          styles.sparkCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}>
        <View style={styles.sparkHeader}>
          <View style={styles.sparkTitleCluster}>
            <LiveSparkPulse color={p.dark ? p.phosphor : p.emerald} size={7} />
            <MonoLabel color={p.ink} size={10}>
              DAILY SPARK // {puzzle.kind}
            </MonoLabel>
          </View>
          <View
            style={[
              styles.sparkScoreBadge,
              {
                backgroundColor: sparksEarned > 0 ? p.emeraldSoft : p.field,
                borderColor: sparksEarned > 0 ? p.emerald + '55' : p.rule,
              },
            ]}>
            <Zap
              size={12}
              color={sparksEarned > 0 ? p.emerald : p.muted}
              strokeWidth={2.4}
            />
            <MonoLabel
              color={sparksEarned > 0 ? p.emerald : p.muted}
              size={10}>
              +{sparksEarned} SPARK
            </MonoLabel>
          </View>
        </View>

        <MonoLabel color={p.muted} size={10} style={{ marginTop: 10 }}>
          {puzzle.prompt}
        </MonoLabel>

        {/* Prompt Stage */}
        <View
          style={[
            styles.sparkStage,
            { backgroundColor: p.field, borderColor: p.rule },
          ]}>
          {puzzle.sequence ? (
            <View style={styles.sequenceRow}>
              {puzzle.sequence.map((tok, i) => {
                const isMissing = tok === '?';
                return (
                  <View
                    key={`${puzzle.id}-seq-${i}`}
                    style={[
                      styles.seqCell,
                      {
                        backgroundColor: isMissing
                          ? p.dark
                            ? p.stage
                            : p.vellum
                          : p.vellum,
                        borderColor: isMissing
                          ? p.dark
                            ? p.phosphor
                            : p.ctaBg
                          : p.rule,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.seqText,
                        {
                          color: isMissing
                            ? p.dark
                              ? p.phosphor
                              : p.ctaBg
                            : p.ink,
                        },
                      ]}>
                      {tok}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : (
            <Text
              style={[
                styles.sparkDisplay,
                { color: puzzle.displayColor ?? p.ink },
              ]}>
              {puzzle.displayText}
            </Text>
          )}
        </View>

        {/* 3 Tactile Answer Chips */}
        <View style={styles.sparkOptionsRow}>
          {puzzle.options.map((opt, idx) => {
            const chosen = pickedOpt === idx;
            const correct = idx === puzzle.correctIndex;
            const showGood = chosen && correct;
            const showBad = chosen && !correct;

            const bg = showGood
              ? p.emeraldSoft
              : showBad
                ? p.coralSoft
                : p.paper;
            const border = showGood
              ? p.emerald
              : showBad
                ? p.coral
                : p.ruleStrong;
            const textColor = showGood
              ? p.emerald
              : showBad
                ? p.coral
                : p.ink;

            return (
              <Pressable
                key={`${puzzle.id}-opt-${idx}`}
                testID={`cortex-spark-option-${idx}`}
                accessibilityRole="button"
                onPress={() => handleSparkAnswer(idx)}
                style={({ pressed }) => [
                  styles.sparkChip,
                  {
                    backgroundColor: bg,
                    borderColor: border,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}>
                {opt.swatch ? (
                  <View
                    style={[styles.swatchDot, { backgroundColor: opt.swatch }]}
                  />
                ) : null}
                <Text style={[styles.sparkChipText, { color: textColor }]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Feedback + Controls Row */}
        <View style={styles.sparkFooter}>
          <View style={{ flex: 1 }}>
            {pickedOpt !== null ? (
              <MonoLabel color={isCorrectPick ? p.emerald : p.coral} size={10}>
                {isCorrectPick ? 'SHARP SIGNAL · +1 SPARK' : 'TRY AGAIN'}
              </MonoLabel>
            ) : (
              <MonoLabel color={p.muted} size={10}>
                1-TAP WARM-UP
              </MonoLabel>
            )}
          </View>

          <View style={styles.sparkActions}>
            <Pressable
              testID="cortex-spark-next"
              accessibilityRole="button"
              onPress={handleNextSpark}
              style={({ pressed }) => [
                styles.miniPillBtn,
                {
                  backgroundColor: p.field,
                  borderColor: p.rule,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}>
              <RefreshCw size={12} color={p.ink} strokeWidth={2.3} />
              <MonoLabel color={p.ink} size={10}>
                NEXT
              </MonoLabel>
            </Pressable>

            <Pressable
              testID="cortex-open-signal-lab"
              accessibilityRole="button"
              onPress={() => router.push('/cortex-lab' as Href)}
              style={({ pressed }) => [
                styles.miniPillBtn,
                {
                  backgroundColor: p.ctaBg,
                  borderColor: p.ctaBg,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
              <Sparkles size={12} color={p.ctaInk} strokeWidth={2.3} />
              <MonoLabel color={p.ctaInk} size={10}>
                SIGNAL LAB
              </MonoLabel>
            </Pressable>
          </View>
        </View>
      </View>

      <EditorialRule marginVertical={20} />

      {/* ── Numbered Expedition Route List ──────────────────────────────── */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel color={p.ink} size={11}>
          EXPEDITION ROUTE
        </MonoLabel>
        <MonoLabel color={p.muted} size={10}>
          {`${stops.length} STOPS`}
        </MonoLabel>
      </View>

      <View
        style={[
          styles.routeListCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}>
        {stops.map((game, idx) => {
          const domain = getCortexDomainByCategory(game.primaryCategory);
          const pigment = p.domains[domainKeyForCategory(game.primaryCategory)].base;
          const done = isCompleted || (idx < currentIndex && !skippedSet.has(idx));
          const skipped = skippedSet.has(idx);
          const active = !isCompleted && idx === currentIndex;

          return (
            <Pressable
              key={`${game.id}-row-${idx}`}
              testID={`cortex-route-row-${idx}`}
              accessibilityRole="button"
              onPress={() => router.push(('/game-detail/' + game.id) as Href)}
              style={({ pressed }) => [
                styles.routeRow,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.rule },
                pressed && { backgroundColor: p.field },
              ]}>
              <MonoLabel
                color={active ? (p.dark ? p.phosphor : p.ctaBg) : p.muted}
                size={11}
                style={styles.routeNum}>
                {String(idx + 1).padStart(2, '0')}
              </MonoLabel>

              <Image
                source={domain.artwork}
                style={[styles.routeThumb, { borderColor: pigment + '66' }]}
                resizeMode="cover"
              />

              <View style={styles.routeInfo}>
                <Text
                  numberOfLines={1}
                  style={[styles.routeName, { color: p.ink }]}>
                  {game.name}
                </Text>
                <View style={styles.routeDomainRow}>
                  <View
                    style={[styles.domainDot, { backgroundColor: pigment }]}
                  />
                  <MonoLabel color={p.muted} size={10}>
                    {domain.shortName} · {domain.roomTitle}
                  </MonoLabel>
                </View>
              </View>

              {done ? (
                <View
                  style={[
                    styles.doneBadge,
                    { backgroundColor: p.emeraldSoft, borderColor: p.emerald },
                  ]}>
                  <Check size={14} color={p.emerald} strokeWidth={2.8} />
                </View>
              ) : active ? (
                <View
                  style={[
                    styles.activeTag,
                    {
                      backgroundColor: p.dark ? p.stage : p.ctaBg,
                    },
                  ]}>
                  <MonoLabel
                    color={p.dark ? p.phosphor : p.ctaInk}
                    size={9}>
                    NEXT
                  </MonoLabel>
                </View>
              ) : skipped ? (
                <MonoLabel color={p.muted} size={9}>
                  SKIP
                </MonoLabel>
              ) : (
                <ChevronRight size={18} color={p.muted} />
              )}
            </Pressable>
          );
        })}
      </View>

      {/* ── Shuffle Circuit & Explore All 8 Worlds ──────────────────────── */}
      <View style={styles.footerActions}>
        <TactileKey
          testID="cortex-shuffle-circuit"
          variant="secondary"
          label={rerolling ? 'Shuffling…' : 'Shuffle Circuit'}
          sublabel={shuffleSublabel}
          disabled={!w.canReroll || rerolling || isCompleted}
          onPress={handleReroll}
          leading={<Shuffle size={18} color={p.ink} strokeWidth={2.2} />}
          trailing={
            w.rerollCostNow === 0 && !w.rerollExhausted && !isCompleted ? (
              <MonoLabel color={p.emerald} size={10}>
                FREE
              </MonoLabel>
            ) : (
              '↻'
            )
          }
        />

        <TactileKey
          testID="cortex-explore-worlds"
          variant="ghost"
          label="Explore All 8 Worlds"
          sublabel="35 handcrafted cognitive instruments"
          onPress={() => router.push('/(tabs)/games' as Href)}
          leading={<Compass size={18} color={p.ink} strokeWidth={2.2} />}
        />
      </View>
    </CortexFrame>
  );
}

const styles = StyleSheet.create({
  telemetryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 10,
  },
  dateChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  telemetryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  metricValue: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: '800',
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 18,
  },
  compassLayer: {
    position: 'absolute',
    right: -54,
    top: -54,
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInner: {
    padding: 18,
    gap: 14,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroProgressPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  constellationBox: {
    height: SVG_H,
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
  },
  nodeAnchor: {
    position: 'absolute',
    width: 44,
    height: 44,
    marginLeft: -22,
    marginTop: -22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodePulseRing: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.8,
    opacity: 0.65,
  },
  nodeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeNumber: {
    color: '#0E1714',
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '800',
  },
  inspectorPlate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  inspectorThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  inspectorCopy: {
    flex: 1,
    gap: 3,
  },
  inspectorTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inspectorTitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  inspectorMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  statusTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sparkCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 16,
  },
  sparkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sparkTitleCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  sparkScoreBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  sparkStage: {
    marginTop: 10,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 74,
  },
  sparkDisplay: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  sequenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  seqCell: {
    minWidth: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  seqText: {
    fontFamily: Fonts.mono,
    fontSize: 16,
    fontWeight: '800',
  },
  sparkOptionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sparkChip: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  swatchDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  sparkChipText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '800',
  },
  sparkFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 8,
  },
  sparkActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  routeListCard: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  routeNum: {
    width: 22,
  },
  routeThumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  routeInfo: {
    flex: 1,
    gap: 4,
  },
  routeName: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  routeDomainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  domainDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  doneBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTag: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  footerActions: {
    marginTop: 18,
    gap: 12,
  },
});
