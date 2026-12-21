/**
 * Brain Training — Living World Quest Map Home Screen ("Today").
 *
 * Monument Valley × Two Dots × Duolingo craft:
 *  - Full-bleed living painted archipelago (Daylight & Starlight Aurora)
 *  - Floating glass HUD header: Brain Training emblem + greeting + Streak/Coins/Theme pills
 *  - Translucent 7-day cadence orb strip with glowing amber flame checks,
 *    turquoise shields, and a pulsing coral-gold beacon on today
 *  - Winding S-curve 3D stepping-stone Daily Quest map with floating circular
 *    Realm Biome island medallions connected by a glowing SVG path
 *  - Illustrated Quick Portals row (60s Blitz Arena + Realm Spotlight) & Recent strip
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  Check,
  ChevronRight,
  Coins,
  Compass,
  Flame,
  Gift,
  Lock,
  Play,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { BRIO_ART, getBrioWorldByCategory } from '@/brio/artwork';
import {
  BrioPressable,
  BrioScreen,
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
  useSafeIsFocused,
} from '@/brio/components';
import { useBrioJournal } from '@/brio/data';
import { BrioJournalReadState } from '@/brio/journal-read-state';
import {
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from '@/brio/theme';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { showToast } from '@/components/ui/toast';
import { getPlayableGames, resolveGameMetadata } from '@/registry/registry';
import type { GameDefinition } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import type { DailyRitualLength } from '@/workout/templates';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const NODE_SIZE = 66;
const ROW_HEIGHT = 102;
const TRAIL_TOP_PAD = 14;
const TRAIL_BOTTOM_PAD = 10;

interface QuestStop {
  readonly id: string;
  readonly name: string;
  readonly primaryCategory: string | undefined;
  readonly retired: boolean;
}

interface StreakDayCell {
  readonly key: string;
  readonly letter: string;
  readonly practiced: boolean;
  readonly covered: boolean;
  readonly isToday: boolean;
}

function buildSevenDayStrip(
  practicedDates: readonly string[],
  coveredDates: readonly string[],
  todayStr: string,
  nowMs: number,
): StreakDayCell[] {
  const practicedSet = new Set(practicedDates);
  const coveredSet = new Set(coveredDates);
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const now = new Date(nowMs);
  const out: StreakDayCell[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = localDateString(d);
    out.push({
      key,
      letter: letters[d.getDay()] ?? '·',
      practiced: practicedSet.has(key),
      covered: coveredSet.has(key),
      isToday: key === todayStr,
    });
  }
  return out;
}

function hashDateString(dateStr: string): number {
  let hash = 2166136261;
  for (let i = 0; i < dateStr.length; i += 1) {
    hash ^= dateStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Gentle pulsing coral-gold halo ring for today's cadence orb.
 * Automatically honors the reduced-motion accessibility setting.
 */
function TodayPulseRing({ color, size }: { color: string; size: number }) {
  const isFocused = useSafeIsFocused();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced || !isFocused) {
      pulse.setValue(0.35);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1450,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1450,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isFocused, pulse, reduced]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.24] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0.14] });

  return (
    <Animated.View
      style={{
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: color,
        opacity,
        transform: [{ scale }],
        pointerEvents: 'none',
      }}
    />
  );
}

export default function BrioTodayScreen() {
  const t = useBrioTheme();
  const hapticsEnabled = useBrioHapticsEnabled();
  const j = useBrioJournal();
  const [mountedAt] = useState(Date.now);
  const nowMs = j.data.loadedAt && j.data.loadedAt > 0 ? j.data.loadedAt : mountedAt;
  const today = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);

  const w = useWorkout({
    domainRatings: j.data.ratings,
    recentGameIds: j.data.recentGameIds,
    balance: j.data.balance,
    evidenceReady: j.hasData,
  });

  const playableGames = useMemo(() => getPlayableGames(), []);

  const playableById = useMemo(() => {
    const map = new Map<string, GameDefinition>();
    for (const g of playableGames) map.set(g.id, g);
    return map;
  }, [playableGames]);

  const inst = w.instance;
  // Preserve a 1-to-1 mapping with `inst.gameIds` so historical retired legs
  // in the played prefix never shift `currentIndex`, `skippedIndices`, or
  // completed counts out of alignment.
  const stops: QuestStop[] = useMemo(() => {
    if (!inst) return [];
    return inst.gameIds.map((id) => {
      const meta = resolveGameMetadata(id);
      return {
        id,
        name: meta?.name ?? id,
        primaryCategory: meta?.primaryCategory,
        retired: meta ? meta.retired : true,
      };
    });
  }, [inst]);

  const currentIndex = inst?.currentIndex ?? 0;
  const skippedSet = useMemo(
    () => new Set(inst?.skippedIndices ?? []),
    [inst?.skippedIndices],
  );
  const isCompleted = w.status === 'completed';

  const completedCount = useMemo(() => {
    const limit = isCompleted ? stops.length : Math.min(currentIndex, stops.length);
    let count = 0;
    for (let idx = 0; idx < limit; idx += 1) {
      if (!skippedSet.has(idx)) count += 1;
    }
    return count;
  }, [currentIndex, isCompleted, skippedSet, stops.length]);
  const totalStops = Math.max(1, stops.length);
  const workoutProgress = completedCount / totalStops;

  const currentStreak = useMemo(() => {
    const streak = reconstructStreak(j.data.dates, today, j.data.covered);
    return effectiveCurrent(streak, today);
  }, [j.data.dates, j.data.covered, today]);

  const weekDays = useMemo(
    () => buildSevenDayStrip(j.data.dates, j.data.covered, today, nowMs),
    [j.data.dates, j.data.covered, today, nowMs],
  );

  const handleLaunchWorkout = useCallback(() => {
    if (!inst) return;
    router.push(
      `/workout/${encodeURIComponent(inst.date)}?difficulty=adaptive` as Href,
    );
  }, [inst]);

  const [rerolling, setRerolling] = useState(false);
  const [resizing, setResizing] = useState(false);

  const handleReroll = useCallback(async () => {
    if (rerolling || resizing || !w.canReroll || isCompleted) return;
    if (hapticsEnabled && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    setRerolling(true);
    try {
      await w.reroll();
      j.refresh?.();
    } catch {
      j.refresh?.();
      showToast({ title: "Couldn't shuffle daily quest", tone: 'danger' });
    } finally {
      setRerolling(false);
    }
  }, [hapticsEnabled, isCompleted, j, rerolling, resizing, w]);

  const handleSelectRitualLength = useCallback(
    async (nextLength: DailyRitualLength) => {
      if (resizing || rerolling || !w.canChangeRitualLength || w.ritualLength === nextLength) {
        return;
      }
      if (hapticsEnabled && Platform.OS !== 'web') {
        void Haptics.selectionAsync().catch(() => {});
      }
      setResizing(true);
      try {
        await w.setRitualLength(nextLength);
        j.refresh?.();
      } catch {
        j.refresh?.();
        showToast({ title: "Couldn't update quest length", tone: 'danger' });
      } finally {
        setResizing(false);
      }
    },
    [hapticsEnabled, j, rerolling, resizing, w],
  );

  const activeStageNumber = Math.min(currentIndex + 1, totalStops);
  const activeStop = !isCompleted ? stops[currentIndex] : undefined;
  const ctaLabel = isCompleted
    ? 'Done for today'
    : currentIndex > 0
      ? `Play Stage ${activeStageNumber}`
      : 'Begin Daily Quest';
  const ctaSublabel = isCompleted
    ? 'View summary'
    : activeStop?.name;
  const ctaIconColor = !inst ? t.disabledInk : '#FFFFFF';

  // Deterministic Daily Pick from playable catalog keyed by `today`
  const spotlightGame = useMemo<GameDefinition | null>(() => {
    if (playableGames.length === 0) return null;
    const idx = hashDateString(today) % playableGames.length;
    return playableGames[idx] ?? null;
  }, [playableGames, today]);

  const spotlightWorld = spotlightGame
    ? getBrioWorldByCategory(spotlightGame.primaryCategory)
    : null;

  // Up to 3 distinct recently played playable games
  const recentGames = useMemo<GameDefinition[]>(() => {
    const out: GameDefinition[] = [];
    const seen = new Set<string>();
    for (const id of j.data.recentGameIds) {
      if (seen.has(id)) continue;
      const game = playableById.get(id);
      if (!game) continue;
      seen.add(id);
      out.push(game);
      if (out.length >= 3) break;
    }
    return out;
  }, [j.data.recentGameIds, playableById]);

  // Measured width of the winding Quest Trail canvas so SVG Bezier curves hit exact node centers
  const [mapWidth, setMapWidth] = useState(348);
  const handleMapLayout = useCallback((e: LayoutChangeEvent) => {
    const next = Math.round(e.nativeEvent.layout.width);
    if (next > 0) {
      setMapWidth((prev) => (Math.abs(next - prev) > 1 ? next : prev));
    }
  }, []);

  const sidePad = Math.max(12, Math.min(48, Math.round(mapWidth * 0.075)));
  const cxLeft = sidePad + NODE_SIZE / 2;
  const cxRight = Math.max(cxLeft + 44, mapWidth - sidePad - NODE_SIZE / 2);
  const trailHeight =
    TRAIL_TOP_PAD + stops.length * ROW_HEIGHT + TRAIL_BOTTOM_PAD;

  const nodePoints = useMemo(
    () =>
      stops.map((_, idx) => ({
        x: idx % 2 === 0 ? cxLeft : cxRight,
        y: TRAIL_TOP_PAD + idx * ROW_HEIGHT + ROW_HEIGHT / 2,
      })),
    [cxLeft, cxRight, stops],
  );

  return (
    <BrioScreen scene="world">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollOuter}>
        <View style={styles.scrollInner}>
          <BrioJournalReadState state={j} testIDPrefix="home">
          {/* ── 1. Living World Floating Glass HUD Header ──────────────────── */}
          <View style={styles.topBar}>
            <View style={styles.brandCol}>
              <View style={styles.brandRow}>
                <View
                  style={[
                    styles.appIconFrame,
                    {
                      borderColor: t.border,
                      borderBottomColor: t.cardLip,
                      backgroundColor: t.cardGlassStrong,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.appIcon}
                    style={styles.artCover}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>
                <View style={styles.brandTextCol}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.wordmark,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Brain Training
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.statusPills}>
              <BrioPressable
                testID="home-streak-card"
                haptic="selection"
                onPress={() => router.push('/(tabs)/progress' as Href)}
                accessibilityLabel={`${currentStreak} day streak`}
                style={[
                  styles.hudPill,
                  {
                    backgroundColor: t.cardGlassStrong,
                    borderColor: currentStreak > 0
                      ? hexAlpha(t.amber, t.dark ? 0.45 : 0.35)
                      : t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <Flame
                  size={15}
                  color={currentStreak > 0 ? t.amber : t.inkMuted}
                  fill={currentStreak > 0 ? hexAlpha(t.amber, 0.28) : 'none'}
                  strokeWidth={2.2}
                />
                <Text
                  style={[
                    styles.hudPillNum,
                    {
                      color: currentStreak > 0 ? t.ink : t.inkSecondary,
                      fontFamily: BrioFonts.mono,
                    },
                  ]}>
                  {currentStreak}
                </Text>
              </BrioPressable>

              <BrioPressable
                testID="home-stat-coins"
                haptic="selection"
                onPress={() => router.push('/rewards' as Href)}
                accessibilityLabel={`${j.data.balance} coins`}
                style={[
                  styles.hudPill,
                  {
                    backgroundColor: t.cardGlassStrong,
                    borderColor: hexAlpha(t.amber, t.dark ? 0.38 : 0.28),
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <Coins size={15} color={t.amber} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.hudPillNum,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {j.data.balance.toLocaleString()}
                </Text>
              </BrioPressable>

              <ThemeSwitchPill />
            </View>
          </View>

          {/* ── 2. Translucent 7-Day Cadence Orb Strip ─────────────────────── */}
          <TactileCard
            testID="brio-streak-strip"
            padding={10}
            radius={18}
            backgroundColor={t.cardGlass}
            borderColor={t.border}
            onPress={() => router.push('/(tabs)/progress' as Href)}
            accessibilityLabel="Open 7-day cadence and streak progress">
            <View style={styles.streakRow}>
              {weekDays.map((day) => {
                const isPendingToday =
                  day.isToday && !day.practiced && !day.covered;

                return (
                  <View key={day.key} style={styles.streakDayCol}>
                    <View style={styles.streakOrbHost}>
                      {day.isToday ? (
                        <TodayPulseRing
                          color={day.practiced ? t.amber : t.primary}
                          size={32}
                        />
                      ) : null}
                      <View
                        style={[
                          styles.streakOrb,
                          day.practiced
                            ? {
                                backgroundColor: t.amber,
                                borderColor: hexAlpha('#FFE39F', t.dark ? 0.55 : 0.72),
                                borderWidth: 1.5,
                                borderBottomWidth: 2.5,
                                borderBottomColor: t.amberLip,
                                boxShadow: t.dark
                                  ? '0 0 14px rgba(255, 196, 86, 0.45)'
                                  : '0 3px 10px rgba(212, 126, 30, 0.32)',
                              }
                            : day.covered
                              ? {
                                  backgroundColor: t.skySoft,
                                  borderColor: hexAlpha(
                                    t.sky,
                                    t.dark ? 0.65 : 0.55,
                                  ),
                                  borderWidth: 1.5,
                                  borderBottomWidth: 2,
                                  borderBottomColor: t.skyLip,
                                  boxShadow: t.dark
                                    ? '0 0 12px rgba(20, 158, 176, 0.36)'
                                    : '0 2px 8px rgba(14, 151, 168, 0.22)',
                                }
                              : isPendingToday
                                ? {
                                    backgroundColor: t.primarySoft,
                                    borderColor: t.primary,
                                    borderWidth: 2,
                                    boxShadow: t.dark
                                      ? '0 0 14px rgba(230, 94, 71, 0.44)'
                                      : '0 2px 10px rgba(222, 84, 62, 0.25)',
                                  }
                                : {
                                    backgroundColor: t.surfaceAlt,
                                    borderColor: t.border,
                                    borderWidth: 1,
                                  },
                        ]}>
                        {day.practiced ? (
                          <Check size={15} color="#FFFFFF" strokeWidth={2.9} />
                        ) : day.covered ? (
                          <Shield size={14} color={t.sky} strokeWidth={2.3} />
                        ) : isPendingToday ? (
                          <View
                            style={[
                              styles.todayPendingDot,
                              { backgroundColor: t.primary },
                            ]}
                          />
                        ) : null}
                      </View>
                    </View>
                    <Text
                      style={[
                        styles.streakLetter,
                        {
                          color: day.isToday
                            ? t.primarySoftText
                            : day.practiced
                              ? t.amberText
                              : day.covered
                                ? t.skyText
                                : t.inkMuted,
                          fontWeight: day.isToday
                            ? '800'
                            : day.practiced || day.covered
                              ? '700'
                              : '500',
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {day.letter}
                    </Text>
                  </View>
                );
              })}
            </View>
          </TactileCard>

          {/* ── 3. THE WINDING 3D STEPPING-STONE DAILY QUEST MAP ───────────── */}
          <View testID="brio-daily-workout-card" style={styles.questSection}>
            {/* Translucent Quest Hero Card — Primary CTA stays above the fold */}
            <TactileCard
              padding={14}
              radius={22}
              backgroundColor={t.cardGlassStrong}
              borderColor={t.border}>
              <View style={styles.questHeaderTop}>
                <View
                  style={[
                    styles.relicMedallion,
                    {
                      borderColor: hexAlpha(t.amber, t.dark ? 0.55 : 0.45),
                      borderBottomColor: t.amberLip,
                      backgroundColor: t.amberSoft,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.heroVictoryChest}
                    style={styles.artCover}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>

                <View style={styles.questHeaderMeta}>
                  <Text
                    style={[
                      styles.questEyebrow,
                      { color: t.primarySoftText, fontFamily: BrioFonts.mono },
                    ]}>
                    DAILY QUEST
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.questHeadline,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {`${completedCount} of ${stops.length > 0 ? stops.length : 4} complete`}
                  </Text>
                </View>

                {w.canReroll && !isCompleted ? (
                  <Pressable
                    testID="home-reroll-button"
                    disabled={rerolling || resizing}
                    hitSlop={8}
                    accessibilityRole="button"
                    onPress={handleReroll}
                    accessibilityLabel="Shuffle today's daily quest"
                    style={({ pressed }) => [
                      styles.shufflePill,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                        borderBottomColor: t.cardLip,
                      },
                      pressed && styles.pressedFade,
                    ]}>
                    <Compass
                      size={13}
                      color={t.ink}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={[
                        styles.shuffleText,
                        {
                          color: t.ink,
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      Shuffle
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {w.canChangeRitualLength ? (
                <View
                  testID="home-ritual-length-toggle"
                  style={[
                    styles.ritualLengthTrack,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  {(
                    [
                      { id: 'short' as const, label: 'Quick (2)' },
                      { id: 'standard' as const, label: 'Classic (4)' },
                    ] as const
                  ).map((option) => {
                    const active = w.ritualLength === option.id;
                    return (
                      <Pressable
                        key={option.id}
                        testID={`home-ritual-length-${option.id}`}
                        disabled={resizing || rerolling}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityState={{
                          selected: active,
                          disabled: resizing || rerolling,
                        }}
                        accessibilityLabel={`${option.label} daily quest`}
                        onPress={() => void handleSelectRitualLength(option.id)}
                        style={[
                          styles.ritualLengthSegment,
                          active
                            ? {
                                backgroundColor: t.cardGlassStrong,
                                borderColor: hexAlpha(t.primary, t.dark ? 0.52 : 0.36),
                              }
                            : {
                                backgroundColor: 'transparent',
                                borderColor: 'transparent',
                              },
                        ]}>
                        <Text
                          style={[
                            styles.ritualLengthLabel,
                            {
                              color: active ? t.ink : t.inkSecondary,
                              fontFamily: active ? BrioFonts.semibold : BrioFonts.sans,
                            },
                          ]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <View style={styles.questProgressWrap}>
                <ShinyProgressBar
                  progress={workoutProgress}
                  color={isCompleted ? t.mint : t.primary}
                  height={8}
                />
              </View>

              {/* Above-the-fold 3D Primary Daily Quest CTA */}
              <View style={styles.questCtaWrap}>
                <TactileButton
                  testID="home-hero-cta"
                  label={ctaLabel}
                  sublabel={ctaSublabel}
                  tone={isCompleted ? 'mint' : 'primary'}
                  disabled={!inst}
                  onPress={handleLaunchWorkout}
                  leftIcon={
                    isCompleted ? (
                      <Check size={18} color={ctaIconColor} strokeWidth={2.8} />
                    ) : (
                      <Play
                        size={16}
                        color={ctaIconColor}
                        fill={ctaIconColor}
                        strokeWidth={2}
                      />
                    )
                  }
                />
              </View>
            </TactileCard>

            {/* Winding S-Curve Biome Island Trail */}
            {w.loadFailed ? (
              <TactileCard padding={18} radius={20} style={styles.loadFallback}>
                <TactileButton
                  compact
                  tone="surface"
                  label="Retry Daily Quest"
                  onPress={w.retry}
                />
              </TactileCard>
            ) : stops.length === 0 ? (
              <View style={styles.skeletonTrail}>
                {[0, 1, 2, 3].map((slot) => (
                  <View
                    key={slot}
                    style={[
                      styles.skeletonStopRow,
                      {
                        flexDirection: slot % 2 === 0 ? 'row' : 'row-reverse',
                      },
                    ]}>
                    <View
                      style={[
                        styles.skeletonOrb,
                        {
                          backgroundColor: t.cardGlass,
                          borderColor: t.border,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.skeletonCard,
                        {
                          backgroundColor: t.cardGlass,
                          borderColor: t.border,
                        },
                      ]}
                    />
                  </View>
                ))}
              </View>
            ) : (
              <View
                onLayout={handleMapLayout}
                style={[styles.trailCanvas, { height: trailHeight }]}>
                {/* Winding SVG Curved Dotted/Glowing Trail connecting exact island centers */}
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    { pointerEvents: 'none' },
                  ]}>
                  <Svg
                    width={mapWidth}
                    height={trailHeight}
                    viewBox={`0 0 ${mapWidth} ${trailHeight}`}>
                    {nodePoints.slice(0, -1).map((p1, idx) => {
                      const p2 = nodePoints[idx + 1];
                      if (!p2) return null;
                      const dy = p2.y - p1.y;
                      const c1x = p1.x;
                      const c1y = p1.y + dy * 0.56;
                      const c2x = p2.x;
                      const c2y = p2.y - dy * 0.56;
                      const d = `M ${p1.x} ${p1.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
                      const segCleared = isCompleted || idx < currentIndex;
                      const segActive = !isCompleted && idx === currentIndex;

                      const glowStroke = segCleared
                        ? hexAlpha(t.mint, t.dark ? 0.32 : 0.24)
                        : segActive
                          ? hexAlpha(t.primary, t.dark ? 0.34 : 0.24)
                          : t.dark
                            ? 'rgba(148, 186, 255, 0.14)'
                            : 'rgba(255, 250, 240, 0.62)';

                      return (
                        <Path
                          key={`glow-${idx}`}
                          d={d}
                          fill="none"
                          stroke={glowStroke}
                          strokeWidth={13}
                          strokeLinecap="round"
                        />
                      );
                    })}
                    {nodePoints.slice(0, -1).map((p1, idx) => {
                      const p2 = nodePoints[idx + 1];
                      if (!p2) return null;
                      const dy = p2.y - p1.y;
                      const c1x = p1.x;
                      const c1y = p1.y + dy * 0.56;
                      const c2x = p2.x;
                      const c2y = p2.y - dy * 0.56;
                      const d = `M ${p1.x} ${p1.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
                      const segCleared = isCompleted || idx < currentIndex;
                      const segActive = !isCompleted && idx === currentIndex;
                      const dotStroke = segCleared
                        ? t.mint
                        : segActive
                          ? t.primary
                          : t.dark
                            ? 'rgba(196, 218, 255, 0.54)'
                            : 'rgba(154, 124, 98, 0.72)';

                      return (
                        <Path
                          key={`trail-${idx}`}
                          d={d}
                          fill="none"
                          stroke={dotStroke}
                          strokeWidth={4}
                          strokeDasharray="6 9"
                          strokeLinecap="round"
                        />
                      );
                    })}
                    {nodePoints.slice(0, -1).map((p1, idx) => {
                      const p2 = nodePoints[idx + 1];
                      if (!p2) return null;
                      const mx = (p1.x + p2.x) / 2;
                      const my = (p1.y + p2.y) / 2;
                      const segCleared = isCompleted || idx < currentIndex;
                      const segActive = !isCompleted && idx === currentIndex;
                      const pearlFill = segCleared
                        ? t.mint
                        : segActive
                          ? t.primary
                          : t.dark
                            ? 'rgba(218, 232, 255, 0.68)'
                            : '#FFFDF9';
                      const pearlStroke = segCleared
                        ? '#FFFFFF'
                        : segActive
                          ? '#FFE4D8'
                          : t.dark
                            ? 'rgba(120, 152, 224, 0.5)'
                            : 'rgba(154, 124, 98, 0.65)';

                      return (
                        <Circle
                          key={`pearl-${idx}`}
                          cx={mx}
                          cy={my}
                          r={4.2}
                          fill={pearlFill}
                          stroke={pearlStroke}
                          strokeWidth={1.8}
                        />
                      );
                    })}
                  </Svg>
                </View>

                {/* Sculpted Floating Biome Island Nodes */}
                <View style={styles.trailRows}>
                  {stops.map((stop, idx) => {
                    const world = getBrioWorldByCategory(stop.primaryCategory);
                    const swatch = t.domains[world.key];
                    const done =
                      (isCompleted || idx < currentIndex) && !skippedSet.has(idx);
                    const skipped =
                      (isCompleted || idx < currentIndex) && skippedSet.has(idx);
                    const isCurrent = !isCompleted && idx === currentIndex && !stop.retired;
                    const isLocked = !isCompleted && idx > currentIndex;
                    const isRetiredUnavailable = stop.retired && !done && !skipped;
                    const isLeft = idx % 2 === 0;
                    const stopDisabled = !inst || isLocked || stop.retired;
                    const handleStopPress = () => {
                      if (stopDisabled) return;
                      if (isCurrent || isCompleted) {
                        handleLaunchWorkout();
                        return;
                      }
                      router.push(`/game-detail/${encodeURIComponent(stop.id)}` as Href);
                    };

                    const ringColor = isCurrent
                      ? t.primary
                      : done
                        ? t.mint
                        : skipped || isRetiredUnavailable
                          ? t.border
                          : hexAlpha(world.accent, t.dark ? 0.85 : 0.78);

                    const pedestalColor = isCurrent
                      ? t.primaryLip
                      : done
                        ? t.mintLip
                        : skipped || isRetiredUnavailable
                          ? t.cardLip
                          : world.lip;

                    const medallion = (
                      <View style={styles.medallionColumn}>
                        {isCurrent ? (
                          <View
                            style={[
                              styles.activeHaloRing,
                              {
                                borderColor: hexAlpha(
                                  t.primary,
                                  t.dark ? 0.62 : 0.48,
                                ),
                                backgroundColor: hexAlpha(
                                  t.primary,
                                  t.dark ? 0.18 : 0.12,
                                ),
                                pointerEvents: 'none',
                              },
                            ]}
                          />
                        ) : null}

                        {/* 3D Sculpted Bottom Shadow Pedestal */}
                        <View
                          style={[
                            styles.nodePedestal,
                            {
                              backgroundColor: pedestalColor,
                              boxShadow: isCurrent
                                ? t.dark
                                  ? '0 10px 26px rgba(230, 94, 71, 0.45)'
                                  : '0 8px 20px rgba(222, 84, 62, 0.34)'
                                : done
                                  ? t.dark
                                    ? '0 8px 20px rgba(28, 155, 116, 0.35)'
                                    : '0 6px 16px rgba(25, 148, 110, 0.24)'
                                  : t.dark
                                    ? '0 8px 20px rgba(4, 8, 26, 0.55)'
                                    : '0 6px 16px rgba(56, 40, 24, 0.18)',
                              pointerEvents: 'none',
                            },
                          ]}
                        />

                        {/* 74×74 Circular Painted Realm Biome Artwork Disc */}
                        <View
                          style={[
                            styles.nodeDisc,
                            {
                              borderColor: ringColor,
                              backgroundColor: t.surfaceAlt,
                            },
                          ]}>
                          <Image
                            source={world.art}
                            style={[
                              styles.artCover,
                              skipped || isRetiredUnavailable
                                ? styles.skippedArtFade
                                : null,
                            ]}
                            resizeMode="cover"
                            accessibilityIgnoresInvertColors
                          />
                          {/* Soft top glass rim sheen */}
                          <View
                            style={[
                              styles.nodeInnerSheen,
                              { pointerEvents: 'none' },
                            ]}
                          />
                        </View>

                        {/* Crisp Floating PLAY NEXT Badge on Active Node */}
                        {isCurrent ? (
                          <View
                            style={[
                              styles.playNextBadge,
                              {
                                backgroundColor: t.primary,
                                borderColor: t.surface,
                              },
                            ]}>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.playNextText,
                                {
                                  color: t.primaryOn,
                                  fontFamily: BrioFonts.mono,
                                },
                              ]}>
                              NEXT
                            </Text>
                          </View>
                        ) : null}

                        {/* Gleaming Emerald Check Seal / Muted Skip / Stage Numeral */}
                        {done ? (
                          <View
                            style={[
                              styles.nodeCornerSeal,
                              {
                                backgroundColor: t.mint,
                                borderColor: t.surface,
                              },
                            ]}>
                            <Check size={13} color="#FFFFFF" strokeWidth={3} />
                          </View>
                        ) : skipped || isRetiredUnavailable ? (
                          <View
                            style={[
                              styles.nodeCornerSeal,
                              {
                                backgroundColor: t.surfaceAlt,
                                borderColor: t.border,
                              },
                            ]}>
                            <Text
                              style={[
                                styles.nodeSealSkip,
                                { color: t.inkMuted, fontFamily: BrioFonts.mono },
                              ]}>
                              –
                            </Text>
                          </View>
                        ) : (
                          <View
                            style={[
                              styles.nodeCornerSeal,
                              {
                                backgroundColor: isCurrent
                                  ? t.primary
                                  : t.cardGlassStrong,
                                borderColor: isCurrent
                                  ? t.surface
                                  : ringColor,
                              },
                            ]}>
                            <Text
                              style={[
                                styles.nodeSealNum,
                                {
                                  color: isCurrent ? t.primaryOn : t.ink,
                                  fontFamily: BrioFonts.mono,
                                },
                              ]}>
                              {idx + 1}
                            </Text>
                          </View>
                        )}
                      </View>
                    );

                    const stopStatusLabel = done
                      ? stop.retired
                        ? ', completed, retired game'
                        : ', completed'
                      : skipped
                        ? stop.retired
                          ? ', skipped, retired game'
                          : ', skipped'
                        : isRetiredUnavailable
                          ? ', retired game, unavailable'
                          : isCurrent
                            ? ', play next'
                            : ', locked until earlier stages are complete';

                    return (
                      <BrioPressable
                        key={`${stop.id}-${idx}`}
                        testID={`brio-workout-stop-${idx}`}
                        haptic={stopDisabled ? 'none' : 'light'}
                        disabled={stopDisabled}
                        onPress={handleStopPress}
                        accessibilityLabel={`Stage ${idx + 1}: ${stop.name}, ${world.realmTitle}, ${world.name}${stopStatusLabel}`}
                        style={[
                          styles.trailRow,
                          {
                            flexDirection: isLeft ? 'row' : 'row-reverse',
                            paddingLeft: isLeft ? sidePad : 4,
                            paddingRight: isLeft ? 4 : sidePad,
                          },
                        ]}>
                        {isCurrent ? (
                          <FloatingBob amplitude={3.5} duration={2600}>
                            {medallion}
                          </FloatingBob>
                        ) : (
                          medallion
                        )}

                        {/* Tactile Sculpted Label Card beside the Island Medallion */}
                        <View
                          style={[
                            styles.nodeLabelCard,
                            {
                              backgroundColor: isCurrent
                                ? t.cardGlassStrong
                                : t.cardGlass,
                              borderColor: isCurrent
                                ? hexAlpha(t.primary, t.dark ? 0.58 : 0.45)
                                : done
                                  ? hexAlpha(t.mint, t.dark ? 0.42 : 0.34)
                                  : t.border,
                              borderBottomColor: isCurrent
                                ? t.primaryLip
                                : done
                                  ? t.mintLip
                                  : t.cardLip,
                              boxShadow: isCurrent
                                ? t.dark
                                  ? '0 10px 26px rgba(6, 10, 30, 0.48)'
                                  : '0 8px 22px rgba(222, 84, 62, 0.14)'
                                : t.dark
                                  ? '0 8px 22px rgba(4, 7, 22, 0.34)'
                                  : '0 6px 16px rgba(56, 40, 24, 0.08)',
                            },
                          ]}>
                          <View style={styles.nodeCardTopRow}>
                            <View
                              style={[
                                styles.domainChip,
                                {
                                  backgroundColor: swatch.soft,
                                  borderColor: swatch.softBorder,
                                },
                              ]}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.domainChipText,
                                  {
                                    color: swatch.softText,
                                    fontFamily: BrioFonts.mono,
                                  },
                                ]}>
                                {world.shortName.toUpperCase()}
                              </Text>
                            </View>

                            {done ? (
                              <Text
                                style={[
                                  styles.nodeStatusTag,
                                  {
                                    color: t.mintText,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Cleared
                              </Text>
                            ) : skipped ? (
                              <Text
                                style={[
                                  styles.nodeStatusTag,
                                  {
                                    color: t.inkMuted,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Skipped
                              </Text>
                            ) : isRetiredUnavailable ? (
                              <Text
                                style={[
                                  styles.nodeStatusTag,
                                  {
                                    color: t.inkMuted,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Retired
                              </Text>
                            ) : isCurrent ? (
                              <View
                                style={[
                                  styles.currentPlayDot,
                                  { backgroundColor: t.primarySoft },
                                ]}>
                                <Play
                                  size={10}
                                  color={t.primary}
                                  fill={t.primary}
                                  strokeWidth={2}
                                />
                              </View>
                            ) : (
                              <Lock
                                size={13}
                                color={t.inkMuted}
                                strokeWidth={2.2}
                              />
                            )}
                          </View>

                          <Text
                            numberOfLines={1}
                            style={[
                              styles.nodeGameTitle,
                              {
                                color:
                                  skipped || isRetiredUnavailable
                                    ? t.inkSecondary
                                    : t.ink,
                                fontFamily: BrioFonts.display,
                              },
                            ]}>
                            {stop.name}
                          </Text>

                          <Text
                            numberOfLines={1}
                            style={[
                              styles.nodeRealmTitle,
                              {
                                color: t.inkSecondary,
                                fontFamily: BrioFonts.sans,
                              },
                            ]}>
                            {world.realmTitle}
                          </Text>
                        </View>
                      </BrioPressable>
                    );
                  })}
                </View>
              </View>
            )}
          </View>

          {/* ── 4. Honest Rewards Banner (only when claimableCount > 0) ────── */}
          {j.data.claimableCount > 0 ? (
            <TactileCard
              testID="home-rewards-banner"
              padding={14}
              radius={18}
              backgroundColor={t.cardGlassStrong}
              borderColor={hexAlpha(t.amber, t.dark ? 0.5 : 0.38)}
              lipColor={t.amberLip}
              onPress={() => router.push('/rewards' as Href)}
              accessibilityLabel={`${j.data.claimableCount} reward${j.data.claimableCount === 1 ? '' : 's'} ready to claim`}>
              <View style={styles.rewardsRow}>
                <View
                  style={[
                    styles.rewardsIconFrame,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.45 : 0.32),
                    },
                  ]}>
                  <Gift size={18} color={t.amber} strokeWidth={2.2} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rewardsText,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {`${j.data.claimableCount} reward${j.data.claimableCount === 1 ? '' : 's'} ready to claim`}
                </Text>
                <ChevronRight size={17} color={t.amberText} strokeWidth={2.2} />
              </View>
            </TactileCard>
          ) : null}

          {/* ── 5. Quick Portals Row ───────────────────────────────────────── */}
          <View style={styles.portalsSection}>
            <Text
              style={[
                styles.sectionHeading,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Quick Portals
            </Text>

            <View style={styles.portalsPair}>
              {/* Portal 1: 60s Blitz Arena */}
              <View style={styles.portalCol}>
                <TactileCard
                  testID="brio-blitz-card"
                  padding={0}
                  radius={20}
                  backgroundColor={t.cardGlassStrong}
                  borderColor={hexAlpha(t.violet, t.dark ? 0.45 : 0.28)}
                  onPress={() => router.push('/(tabs)/flow' as Href)}
                  accessibilityLabel="Enter 60s Blitz Arena arcade mode"
                  style={styles.portalCard}>
                  <View style={styles.portalArtWindow}>
                    <Image
                      source={BRIO_ART.heroBlitzArena}
                      style={styles.artCover}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                    <View
                      style={[
                        styles.portalTwilightBadge,
                        { pointerEvents: 'none' },
                      ]}>
                      <Zap size={10} color="#E2D4FF" fill="#E2D4FF" strokeWidth={2.2} />
                      <Text
                        style={[
                          styles.portalBadgeText,
                          { color: '#F2ECFF', fontFamily: BrioFonts.mono },
                        ]}>
                        ARCADE
                      </Text>
                    </View>
                  </View>

                  <View style={styles.portalBody}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.portalTitle,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      60s Blitz Arena
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.portalSub,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      5 realms · rapid rush
                    </Text>
                  </View>
                </TactileCard>
              </View>

              {/* Portal 2: Realm Spotlight */}
              {spotlightGame && spotlightWorld ? (
                <View style={styles.portalCol}>
                  <TactileCard
                    testID="brio-spotlight-card"
                    padding={0}
                    radius={20}
                    backgroundColor={t.cardGlassStrong}
                    borderColor={hexAlpha(
                      spotlightWorld.accent,
                      t.dark ? 0.48 : 0.3,
                    )}
                    onPress={() =>
                      router.push(
                        `/game/${spotlightGame.id}?difficulty=adaptive&skipIntro=1` as Href,
                      )
                    }
                    accessibilityLabel={`Daily pick: ${spotlightGame.name}, ${spotlightWorld.realmTitle}`}
                    style={styles.portalCard}>
                    <View style={styles.portalArtWindow}>
                      <Image
                        source={spotlightWorld.art}
                        style={styles.artCover}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                      <View
                        style={[
                          styles.portalSpotlightBadge,
                          { pointerEvents: 'none' },
                        ]}>
                        <Sparkles size={10} color="#FFE49E" strokeWidth={2.2} />
                        <Text
                          style={[
                            styles.portalBadgeText,
                            { color: '#FFF5D6', fontFamily: BrioFonts.mono },
                          ]}>
                          DAILY PICK
                        </Text>
                      </View>
                    </View>

                    <View style={styles.portalBody}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.portalTitle,
                          { color: t.ink, fontFamily: BrioFonts.display },
                        ]}>
                        {spotlightGame.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.portalSub,
                          { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        {spotlightWorld.realmTitle}
                      </Text>
                    </View>
                  </TactileCard>
                </View>
              ) : null}
            </View>

            {/* Recent Expeditions Strip (only when user has recent sessions) */}
            {recentGames.length > 0 ? (
              <View style={styles.recentBlock}>
                <Text
                  style={[
                    styles.recentEyebrow,
                    { color: t.inkMuted, fontFamily: BrioFonts.mono },
                  ]}>
                  RECENT REALMS
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.recentScroll}
                  contentContainerStyle={styles.recentContent}>
                  {recentGames.map((game) => {
                    const world = getBrioWorldByCategory(game.primaryCategory);
                    return (
                      <TactileCard
                        key={game.id}
                        padding={10}
                        radius={16}
                        backgroundColor={t.cardGlass}
                        onPress={() =>
                          router.push(
                            `/game/${game.id}?difficulty=adaptive&skipIntro=1` as Href,
                          )
                        }
                        accessibilityLabel={`Play recent game ${game.name}`}
                        style={styles.recentCard}>
                        <View style={styles.recentRow}>
                          <View
                            style={[
                              styles.recentArtFrame,
                              {
                                backgroundColor: t.surfaceAlt,
                                borderColor: hexAlpha(world.accent, 0.45),
                              },
                            ]}>
                            <Image
                              source={world.art}
                              style={styles.artCover}
                              resizeMode="cover"
                              accessibilityIgnoresInvertColors
                            />
                          </View>
                          <View style={styles.recentMeta}>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.recentTitle,
                                { color: t.ink, fontFamily: BrioFonts.display },
                              ]}>
                              {game.name}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.recentDomain,
                                {
                                  color: t.inkSecondary,
                                  fontFamily: BrioFonts.sans,
                                },
                              ]}>
                              {world.realmTitle}
                            </Text>
                          </View>
                        </View>
                      </TactileCard>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
          </View>
          </BrioJournalReadState>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollOuter: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 118,
    alignItems: 'center',
  },
  scrollInner: {
    width: '100%',
    maxWidth: 520,
    gap: 11,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandCol: {
    flex: 1,
    minWidth: 0,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  appIconFrame: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    overflow: 'hidden',
    flexShrink: 0,
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  wordmark: {
    fontSize: 17.5,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  statusPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  hudPill: {
    height: 36,
    paddingHorizontal: 9,
    borderRadius: 13,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
  },
  hudPillNum: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  streakDayCol: {
    alignItems: 'center',
    gap: 4,
  },
  streakOrbHost: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakOrb: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPendingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  streakLetter: {
    fontSize: 11,
    letterSpacing: 0.25,
  },
  questSection: {
    gap: 12,
  },
  questHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  relicMedallion: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    overflow: 'hidden',
    flexShrink: 0,
  },
  questHeaderMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  questEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  questHeadline: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  shufflePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    flexShrink: 0,
  },
  shuffleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  ritualLengthTrack: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  ritualLengthSegment: {
    flex: 1,
    minHeight: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  ritualLengthLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  pressedFade: {
    opacity: 0.78,
  },
  questProgressWrap: {
    marginTop: 10,
  },
  questCtaWrap: {
    marginTop: 12,
  },
  loadFallback: {
    alignItems: 'center',
  },
  skeletonTrail: {
    gap: 18,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  skeletonStopRow: {
    alignItems: 'center',
    gap: 14,
  },
  skeletonOrb: {
    width: NODE_SIZE,
    height: NODE_SIZE,
    borderRadius: NODE_SIZE / 2,
    borderWidth: 1,
  },
  skeletonCard: {
    flex: 1,
    height: 70,
    borderRadius: 18,
    borderWidth: 1,
  },
  trailCanvas: {
    width: '100%',
    position: 'relative',
  },
  trailRows: {
    paddingTop: TRAIL_TOP_PAD,
    paddingBottom: TRAIL_BOTTOM_PAD,
  },
  trailRow: {
    height: ROW_HEIGHT,
    alignItems: 'center',
    gap: 14,
  },
  medallionColumn: {
    width: NODE_SIZE,
    height: NODE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  activeHaloRing: {
    position: 'absolute',
    width: NODE_SIZE + 14,
    height: NODE_SIZE + 14,
    borderRadius: (NODE_SIZE + 14) / 2,
    borderWidth: 2,
  },
  nodePedestal: {
    position: 'absolute',
    top: 5,
    left: 0,
    width: NODE_SIZE,
    height: NODE_SIZE,
    borderRadius: NODE_SIZE / 2,
  },
  nodeDisc: {
    width: NODE_SIZE,
    height: NODE_SIZE,
    borderRadius: NODE_SIZE / 2,
    borderWidth: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  skippedArtFade: {
    opacity: 0.56,
  },
  nodeInnerSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '38%',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  playNextBadge: {
    position: 'absolute',
    top: -13,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  playNextText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  nodeCornerSeal: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  nodeSealNum: {
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  nodeSealSkip: {
    fontSize: 13,
    fontWeight: '800',
  },
  nodeLabelCard: {
    flex: 1,
    maxWidth: 270,
    minWidth: 0,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 3,
    gap: 3,
  },
  nodeCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 1,
  },
  domainChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
    borderWidth: 1,
    flexShrink: 1,
  },
  domainChipText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.55,
  },
  nodeStatusTag: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 0,
  },
  currentPlayDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  nodeGameTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.25,
  },
  nodeRealmTitle: {
    fontSize: 12,
    fontWeight: '400',
  },
  rewardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rewardsIconFrame: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardsText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  portalsSection: {
    gap: 12,
  },
  sectionHeading: {
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: -0.25,
  },
  portalsPair: {
    flexDirection: 'row',
    gap: 12,
  },
  portalCol: {
    flex: 1,
    minWidth: 0,
  },
  portalCard: {
    overflow: 'hidden',
  },
  portalArtWindow: {
    height: 102,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  portalTwilightBadge: {
    position: 'absolute',
    top: 9,
    left: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(20, 24, 62, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(196, 174, 255, 0.48)',
    boxShadow: '0 2px 10px rgba(120, 82, 224, 0.42)',
  },
  portalSpotlightBadge: {
    position: 'absolute',
    top: 9,
    left: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(26, 20, 44, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 220, 134, 0.52)',
    boxShadow: '0 2px 10px rgba(212, 146, 36, 0.34)',
  },
  portalBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  portalBody: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 2,
  },
  portalTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  portalSub: {
    fontSize: 12,
    fontWeight: '400',
  },
  recentBlock: {
    gap: 8,
    marginTop: 4,
  },
  recentEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  recentScroll: {
    marginHorizontal: -16,
  },
  recentContent: {
    paddingHorizontal: 16,
    paddingBottom: 2,
    gap: 10,
  },
  recentCard: {
    minWidth: 164,
    maxWidth: 196,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  recentArtFrame: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1.5,
    overflow: 'hidden',
    flexShrink: 0,
  },
  recentMeta: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  recentTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  recentDomain: {
    fontSize: 11.5,
    fontWeight: '400',
  },
  artCover: {
    width: '100%',
    height: '100%',
  },
});
