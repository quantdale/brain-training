/**
 * BRIO — Flagship Home Screen ("Today").
 *
 * 60% playful, 40% refined consumer brain-training hub:
 *  - Consumer status bar: app icon + lowercase `brio` wordmark, streak, gems & theme switch
 *  - 7-day interactive Brilliant-inspired streak strip
 *  - Expressive Pip companion with witty quips & celebratory confetti bursts
 *  - Visual vertical stepping-stone Daily Workout card with panoramic hero & bonus chest
 *  - Horizontal Quick-Play carousel (60s Brio Blitz, Daily Spotlight & recent games)
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  Check,
  ChevronRight,
  Flame,
  Gem,
  Play,
  Shield,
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
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BRIO_ART, getBrioWorldByCategory } from '@/brio/artwork';
import {
  BrioPressable,
  BrioScreen,
  ConfettiBurst,
  PipCompanion,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '@/brio/components';
import { useBrioJournal } from '@/brio/data';
import {
  BrioFonts,
  hexAlpha,
  useBrioHapticsEnabled,
  useBrioTheme,
} from '@/brio/theme';
import { useOptionalSettings } from '@/components/settings/settings-provider';
import { getAllGameDefinitions, getPlayableGames } from '@/registry/registry';
import type { GameDefinition } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';

const PIP_QUIPS = [
  'Coffee wakes the body. Four quick games wake the rest.',
  'Tap me again and I might start handing out high-fives.',
  'Short bursts beat marathon cramming every single time.',
  'No pressure — just four crisp puzzles and a shiny chest.',
  'My favorite warm-up? Remembering where I left my keys.',
  'Plot twist: your brain actually loves a tiny challenge.',
  'Speed counts, sure, but bragging rights last forever.',
  'Ready when you are — I brought extra confetti.',
] as const;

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
): StreakDayCell[] {
  const practicedSet = new Set(practicedDates);
  const coveredSet = new Set(coveredDates);
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const now = new Date();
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

function PulsingStepNode({
  accent,
  inkColor,
  stepNumber,
}: {
  accent: string;
  inkColor: string;
  stepNumber: number;
}) {
  const ctx = useOptionalSettings();
  const reduced = Boolean(ctx?.reduceAnimationsOverride);
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1100,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);

  const haloScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.38],
  });
  const haloOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.42, 0.08],
  });

  return (
    <View style={styles.pulseNodeWrap}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pulseHalo,
          {
            backgroundColor: accent,
            opacity: reduced ? 0.22 : haloOpacity,
            transform: [{ scale: reduced ? 1.18 : haloScale }],
          },
        ]}
      />
      <View style={[styles.stepNode, { backgroundColor: accent }]}>
        <Text
          style={[
            styles.stepNodeNum,
            { color: inkColor, fontFamily: BrioFonts.mono },
          ]}>
          {stepNumber}
        </Text>
      </View>
    </View>
  );
}

export default function BrioTodayScreen() {
  const t = useBrioTheme();
  const haptics = useBrioHapticsEnabled();
  const today = useMemo(() => localDateString(), []);

  const j = useBrioJournal();
  const w = useWorkout({
    domainRatings: j.data.ratings,
    recentGameIds: j.data.recentGameIds,
    balance: j.data.balance,
    evidenceReady: j.loaded,
  });

  const allGames = useMemo(() => getAllGameDefinitions(), []);
  const playableGames = useMemo(() => getPlayableGames(), []);

  const gameById = useMemo(() => {
    const map = new Map<string, GameDefinition>();
    for (const g of allGames) map.set(g.id, g);
    return map;
  }, [allGames]);

  const playableById = useMemo(() => {
    const map = new Map<string, GameDefinition>();
    for (const g of playableGames) map.set(g.id, g);
    return map;
  }, [playableGames]);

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

  const completedCount = isCompleted
    ? stops.length
    : Math.max(0, Math.min(currentIndex, stops.length));
  const totalStops = Math.max(1, stops.length);
  const workoutProgress = completedCount / totalStops;

  const currentStreak = useMemo(() => {
    const streak = reconstructStreak(j.data.dates, today, j.data.covered);
    return effectiveCurrent(streak, today);
  }, [j.data.dates, j.data.covered, today]);

  const weekDays = useMemo(
    () => buildSevenDayStrip(j.data.dates, j.data.covered, today),
    [j.data.dates, j.data.covered, today],
  );

  // Interactive Pip state
  const [quipCursor, setQuipCursor] = useState(-1);
  const [burstCount, setBurstCount] = useState(0);

  const handlePipTap = useCallback(() => {
    if (haptics && Platform.OS !== 'web') {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    }
    setQuipCursor((prev) => (prev + 1) % PIP_QUIPS.length);
    setBurstCount((n) => n + 1);
  }, [haptics]);

  const pipMessage = useMemo(() => {
    if (quipCursor >= 0) {
      return PIP_QUIPS[quipCursor % PIP_QUIPS.length];
    }
    if (isCompleted) {
      return 'Daily workout crushed! Your bonus chest is unlocked.';
    }
    if (currentIndex > 0) {
      const left = Math.max(1, stops.length - currentIndex);
      return `${left} ${left === 1 ? 'game' : 'games'} left — keep that spark rolling!`;
    }
    return currentStreak > 0
      ? `Day ${currentStreak} streak alive — ready for 4 quick games?`
      : '4 crisp games lined up — let’s warm up the gears!';
  }, [currentIndex, currentStreak, isCompleted, quipCursor, stops.length]);

  const handleLaunchWorkout = useCallback(() => {
    if (!inst) return;
    router.push(('/workout/' + encodeURIComponent(inst.date)) as Href);
  }, [inst]);

  const [rerolling, setRerolling] = useState(false);
  const handleReroll = useCallback(async () => {
    if (rerolling || !w.canReroll || isCompleted) return;
    setRerolling(true);
    try {
      await w.reroll();
    } catch {
      // useWorkout handles rollback safely.
    } finally {
      setRerolling(false);
    }
  }, [isCompleted, rerolling, w]);

  const ctaLabel = isCompleted
    ? 'Review Workout'
    : currentIndex > 0
      ? `Continue · Game ${Math.min(currentIndex + 1, totalStops)} of ${totalStops}`
      : 'Start Daily Workout';

  // Deterministic Daily Spotlight pick based on `today` date hash
  const spotlightGame = useMemo<GameDefinition | null>(() => {
    if (playableGames.length === 0) return null;
    const idx = hashDateString(today) % playableGames.length;
    return playableGames[idx] ?? null;
  }, [playableGames, today]);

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

  const spotlightWorld = spotlightGame
    ? getBrioWorldByCategory(spotlightGame.primaryCategory)
    : null;
  const spotlightSwatch = spotlightWorld ? t.domains[spotlightWorld.key] : null;

  return (
    <BrioScreen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {/* ── 1. Top Consumer Status Bar ─────────────────────────────────── */}
        <View style={styles.topBar}>
          <View style={styles.brandCluster}>
            <Image
              source={BRIO_ART.appIcon}
              style={[styles.appIcon, { borderColor: t.border }]}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
            <Text
              style={[
                styles.wordmark,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              brio
            </Text>
          </View>

          <View style={styles.statusPills}>
            <BrioPressable
              testID="home-streak-card"
              haptic="selection"
              onPress={() => router.push('/(tabs)/progress' as Href)}
              accessibilityLabel={`${currentStreak} day streak`}
              style={[
                styles.statPill,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <Flame
                size={15}
                color={currentStreak > 0 ? t.amber : t.inkMuted}
                fill={currentStreak > 0 ? hexAlpha(t.amber, 0.25) : 'none'}
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.statPillNum,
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
              accessibilityLabel={`${j.data.balance} gems`}
              style={[
                styles.statPill,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <Gem
                size={14}
                color={t.sky}
                fill={hexAlpha(t.sky, 0.22)}
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.statPillNum,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {j.data.balance.toLocaleString()}
              </Text>
            </BrioPressable>

            <ThemeSwitchPill />
          </View>
        </View>

        {/* ── 2. 7-Day Interactive Streak Strip ──────────────────────────── */}
        <TactileCard
          testID="brio-streak-strip"
          padding={14}
          radius={20}
          onPress={() => router.push('/(tabs)/progress' as Href)}
          accessibilityLabel="Open streak progress">
          <View style={styles.streakRow}>
            {weekDays.map((day) => {
              const isPendingToday =
                day.isToday && !day.practiced && !day.covered;

              return (
                <View key={day.key} style={styles.streakDayCol}>
                  <View
                    style={[
                      styles.streakOrb,
                      day.practiced
                        ? {
                            backgroundColor: t.amber,
                            borderColor: t.amberLip,
                            borderWidth: 1.5,
                            borderBottomWidth: 3,
                            shadowColor: t.amber,
                            shadowOpacity: t.dark ? 0.45 : 0.32,
                            shadowRadius: 6,
                            shadowOffset: { width: 0, height: 2 },
                            elevation: 3,
                          }
                        : day.covered
                          ? {
                              backgroundColor: t.skySoft,
                              borderColor: t.sky,
                              borderWidth: 1.5,
                              borderBottomWidth: 2.5,
                            }
                          : isPendingToday
                            ? {
                                backgroundColor: t.primarySoft,
                                borderColor: t.primary,
                                borderWidth: 2.5,
                              }
                            : {
                                backgroundColor: t.surfaceAlt,
                                borderColor: t.border,
                                borderWidth: 1.5,
                              },
                    ]}>
                    {day.practiced ? (
                      <Zap
                        size={16}
                        color="#FFFFFF"
                        fill="#FFFFFF"
                        strokeWidth={2.2}
                      />
                    ) : day.covered ? (
                      <Shield
                        size={15}
                        color={t.sky}
                        fill={hexAlpha(t.sky, 0.25)}
                        strokeWidth={2.4}
                      />
                    ) : isPendingToday ? (
                      <View
                        style={[
                          styles.todayPendingDot,
                          { backgroundColor: t.primary },
                        ]}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.streakLetter,
                      {
                        color: day.isToday
                          ? t.primary
                          : day.practiced
                            ? t.amberText
                            : day.covered
                              ? t.skyText
                              : t.inkMuted,
                        fontWeight: day.isToday || day.practiced ? '800' : '600',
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

        {/* ── 3. Interactive Pip Companion + Speech Bubble ───────────────── */}
        <View style={styles.pipStage}>
          <ConfettiBurst trigger={burstCount} count={18} radius={92} />
          <PipCompanion
            mood={isCompleted ? 'celebrate' : 'happy'}
            message={pipMessage}
            onPress={handlePipTap}
          />
        </View>

        {/* ── 4. Today's Daily Workout — Stepping-Stone Journey Card ─────── */}
        <TactileCard
          testID="brio-daily-workout-card"
          padding={0}
          radius={24}
          style={styles.workoutCard}>
          {/* Full-bleed panoramic banner */}
          <View style={styles.bannerWrap}>
            <Image
              source={BRIO_ART.heroDailyQuest}
              style={styles.bannerImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
            <View pointerEvents="none" style={styles.bannerTopScrim} />
            <View style={styles.bannerOverlayRow}>
              <View style={styles.bannerBadge}>
                <View
                  style={[
                    styles.bannerBadgeDot,
                    { backgroundColor: isCompleted ? t.mint : '#A5B4FC' },
                  ]}
                />
                <Text
                  style={[
                    styles.bannerBadgeText,
                    { fontFamily: BrioFonts.mono },
                  ]}>
                  {`TODAY'S WORKOUT · ${completedCount}/${totalStops}`}
                </Text>
              </View>

              {w.canReroll && !isCompleted ? (
                <BrioPressable
                  testID="home-reroll-button"
                  disabled={rerolling}
                  haptic="selection"
                  onPress={handleReroll}
                  accessibilityLabel="Shuffle today's workout"
                  style={styles.rerollPill}>
                  <Shuffle size={13} color="#FFFFFF" strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.rerollText,
                      { fontFamily: BrioFonts.sans },
                    ]}>
                    {w.rerollCostNow === 0 ? 'Shuffle' : `${w.rerollCostNow}`}
                  </Text>
                </BrioPressable>
              ) : null}
            </View>
          </View>

          {/* Progress bar + stepping-stone path + CTA */}
          <View style={styles.workoutBody}>
            <ShinyProgressBar
              progress={workoutProgress}
              color={isCompleted ? t.mint : t.primary}
              height={11}
            />

            {w.loadFailed ? (
              <View style={styles.loadFallback}>
                <TactileButton
                  compact
                  tone="surface"
                  label="Retry Workout"
                  onPress={w.retry}
                />
              </View>
            ) : stops.length === 0 ? (
              <View style={styles.skeletonList}>
                {[0, 1, 2, 3].map((slot) => (
                  <View
                    key={slot}
                    style={[
                      styles.skeletonRow,
                      { backgroundColor: t.surfaceAlt },
                    ]}
                  />
                ))}
              </View>
            ) : (
              <View style={styles.pathList}>
                {stops.map((stop, idx) => {
                  const world = getBrioWorldByCategory(stop.primaryCategory);
                  const swatch = t.domains[world.key];
                  const done =
                    isCompleted || (idx < currentIndex && !skippedSet.has(idx));
                  const skipped =
                    !isCompleted && idx < currentIndex && skippedSet.has(idx);
                  const isCurrent = !isCompleted && idx === currentIndex;
                  const prevDone =
                    idx > 0 &&
                    (isCompleted ||
                      (idx - 1 < currentIndex && !skippedSet.has(idx - 1)));

                  return (
                    <View key={`${stop.id}-${idx}`} style={styles.pathRow}>
                      {/* Vertical stepping-stone rail */}
                      <View style={styles.railCol}>
                        <View
                          style={[
                            styles.railSegment,
                            {
                              backgroundColor:
                                idx === 0
                                  ? 'transparent'
                                  : prevDone
                                    ? t.mint
                                    : t.track,
                            },
                          ]}
                        />

                        {done ? (
                          <View
                            style={[
                              styles.stepNode,
                              { backgroundColor: t.mint },
                            ]}>
                            <Check size={14} color="#FFFFFF" strokeWidth={3} />
                          </View>
                        ) : isCurrent ? (
                          <PulsingStepNode
                            accent={swatch.accent}
                            inkColor={swatch.onAccent}
                            stepNumber={idx + 1}
                          />
                        ) : (
                          <View
                            style={[
                              styles.stepNode,
                              {
                                backgroundColor: t.surfaceAlt,
                                borderColor: t.border,
                                borderWidth: 1.5,
                              },
                            ]}>
                            <Text
                              style={[
                                styles.stepNodeNum,
                                { color: t.inkMuted, fontFamily: BrioFonts.mono },
                              ]}>
                              {idx + 1}
                            </Text>
                          </View>
                        )}

                        <View
                          style={[
                            styles.railSegment,
                            {
                              backgroundColor: done ? t.mint : t.track,
                            },
                          ]}
                        />
                      </View>

                      {/* Tactile game stop row */}
                      <View style={styles.stepContentSlot}>
                        <BrioPressable
                          testID={`brio-workout-stop-${idx}`}
                          haptic="light"
                          disabled={!inst}
                          onPress={handleLaunchWorkout}
                          accessibilityLabel={`${stop.name}, ${world.name}`}
                          style={[
                            styles.stepCard,
                            isCurrent
                              ? {
                                  backgroundColor: t.primarySoft,
                                  borderColor: hexAlpha(
                                    t.primary,
                                    t.dark ? 0.55 : 0.28,
                                  ),
                                  borderWidth: 1.5,
                                }
                              : {
                                  backgroundColor: 'transparent',
                                  borderColor: 'transparent',
                                  borderWidth: 1.5,
                                },
                          ]}>
                          <View
                            style={[
                              styles.worldArtFrame,
                              {
                                backgroundColor: t.dark
                                  ? world.darkBg
                                  : world.pastelBg,
                                borderColor: isCurrent
                                  ? swatch.accent
                                  : swatch.softBorder,
                              },
                            ]}>
                            <Image
                              source={world.art}
                              style={styles.artCover}
                              resizeMode="cover"
                              accessibilityIgnoresInvertColors
                            />
                          </View>

                          <View style={styles.stepMeta}>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.stepTitle,
                                {
                                  color: t.ink,
                                  fontFamily: BrioFonts.display,
                                },
                              ]}>
                              {stop.name}
                            </Text>
                            <View
                              style={[
                                styles.categoryPill,
                                { backgroundColor: swatch.soft },
                              ]}>
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.categoryPillText,
                                  {
                                    color: swatch.softText,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                {world.name}
                              </Text>
                            </View>
                          </View>

                          {done ? (
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: t.mintSoft },
                              ]}>
                              <Text
                                style={[
                                  styles.statusBadgeText,
                                  {
                                    color: t.mintText,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Done
                              </Text>
                            </View>
                          ) : skipped ? (
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: t.surfaceAlt },
                              ]}>
                              <Text
                                style={[
                                  styles.statusBadgeText,
                                  {
                                    color: t.inkMuted,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Skipped
                              </Text>
                            </View>
                          ) : isCurrent ? (
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: t.primary },
                              ]}>
                              <Text
                                style={[
                                  styles.statusBadgeText,
                                  {
                                    color: t.primaryOn,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Next
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.playChevron}>
                              <Text
                                style={[
                                  styles.playChevronText,
                                  {
                                    color: t.inkSecondary,
                                    fontFamily: BrioFonts.sans,
                                  },
                                ]}>
                                Play
                              </Text>
                              <ChevronRight
                                size={15}
                                color={t.inkMuted}
                                strokeWidth={2.4}
                              />
                            </View>
                          )}
                        </BrioPressable>
                      </View>
                    </View>
                  );
                })}

                {/* Final Bonus Chest Node */}
                <View style={styles.pathRow}>
                  <View style={styles.railCol}>
                    <View
                      style={[
                        styles.railSegment,
                        { backgroundColor: isCompleted ? t.mint : t.track },
                      ]}
                    />
                    <View
                      style={[
                        styles.stepNode,
                        isCompleted
                          ? { backgroundColor: t.mint }
                          : {
                              backgroundColor: t.amberSoft,
                              borderColor: t.amber,
                              borderWidth: 1.5,
                            },
                      ]}>
                      <Sparkles
                        size={13}
                        color={isCompleted ? '#FFFFFF' : t.amber}
                        strokeWidth={2.5}
                      />
                    </View>
                    <View
                      style={[
                        styles.railSegment,
                        { backgroundColor: 'transparent' },
                      ]}
                    />
                  </View>

                  <View style={styles.stepContentSlot}>
                    <View
                      style={[
                        styles.chestCard,
                        {
                          backgroundColor: isCompleted
                            ? t.mintSoft
                            : t.amberSoft,
                          borderColor: isCompleted
                            ? hexAlpha(t.mint, 0.35)
                            : hexAlpha(t.amber, 0.38),
                        },
                      ]}>
                      <View
                        style={[
                          styles.worldArtFrame,
                          {
                            backgroundColor: isCompleted
                              ? t.mintSoft
                              : t.amberSoft,
                            borderColor: isCompleted ? t.mint : t.amber,
                          },
                        ]}>
                        <Image
                          source={BRIO_ART.heroVictoryChest}
                          style={styles.artCover}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      </View>

                      <View style={styles.stepMeta}>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.stepTitle,
                            { color: t.ink, fontFamily: BrioFonts.display },
                          ]}>
                          Daily Bonus Chest
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.chestRewardText,
                            {
                              color: isCompleted ? t.mintText : t.amberText,
                              fontFamily: BrioFonts.mono,
                            },
                          ]}>
                          {isCompleted ? 'Claimed!' : '+50 XP · +25 Gems'}
                        </Text>
                      </View>

                      {isCompleted ? (
                        <View
                          style={[
                            styles.chestDonePill,
                            { backgroundColor: t.mint },
                          ]}>
                          <Check size={13} color="#FFFFFF" strokeWidth={3} />
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>
            )}

            <TactileButton
              testID="home-hero-cta"
              label={ctaLabel}
              tone={isCompleted ? 'mint' : 'primary'}
              disabled={!inst}
              onPress={handleLaunchWorkout}
              leftIcon={
                isCompleted ? (
                  <Check size={18} color="#FFFFFF" strokeWidth={3} />
                ) : (
                  <Play
                    size={16}
                    color="#FFFFFF"
                    fill="#FFFFFF"
                    strokeWidth={2}
                  />
                )
              }
            />
          </View>
        </TactileCard>

        {/* ── 5. Quick-Play Carousel ("Jump Right In") ───────────────────── */}
        <View style={styles.carouselSection}>
          <Text
            style={[
              styles.sectionHeading,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Jump Right In
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.carouselScroll}
            contentContainerStyle={styles.carouselContent}>
            {/* 60s Brio Blitz arcade card */}
            <TactileCard
              testID="brio-blitz-card"
              padding={0}
              radius={20}
              backgroundColor="#151B38"
              borderColor="#2E3B78"
              lipColor="#090C1E"
              onPress={() => router.push('/(tabs)/flow' as Href)}
              accessibilityLabel="Launch 60 second Brio Blitz"
              style={styles.blitzCard}>
              <View style={styles.blitzThumbWrap}>
                <Image
                  source={BRIO_ART.heroBlitzArena}
                  style={styles.artCover}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
                <View style={styles.blitzTag}>
                  <Zap
                    size={11}
                    color="#FACC15"
                    fill="#FACC15"
                    strokeWidth={2.4}
                  />
                  <Text
                    style={[
                      styles.blitzTagText,
                      { fontFamily: BrioFonts.mono },
                    ]}>
                    BLITZ
                  </Text>
                </View>
              </View>

              <View style={styles.blitzBody}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.blitzTitle,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  60s Brio Blitz
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.blitzMeta, { fontFamily: BrioFonts.sans }]}>
                  5 games · 60 sec
                </Text>
              </View>
            </TactileCard>

            {/* Daily Spotlight card */}
            {spotlightGame && spotlightWorld && spotlightSwatch ? (
              <TactileCard
                testID="brio-spotlight-card"
                padding={13}
                radius={20}
                backgroundColor={t.surface}
                borderColor={spotlightSwatch.softBorder}
                lipColor={t.dark ? '#090C18' : spotlightSwatch.softBorder}
                onPress={() =>
                  router.push(
                    `/game/${spotlightGame.id}?difficulty=normal&skipIntro=1` as Href,
                  )
                }
                accessibilityLabel={`Daily spotlight: ${spotlightGame.name}`}
                style={styles.spotlightCard}>
                <View style={styles.quickCardTop}>
                  <View
                    style={[
                      styles.quickArtFrame,
                      {
                        backgroundColor: t.dark
                          ? spotlightWorld.darkBg
                          : spotlightWorld.pastelBg,
                        borderColor: spotlightSwatch.softBorder,
                      },
                    ]}>
                    <Image
                      source={spotlightWorld.art}
                      style={styles.artCover}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  </View>
                  <View
                    style={[
                      styles.spotlightBadge,
                      { backgroundColor: spotlightSwatch.soft },
                    ]}>
                    <Text
                      style={[
                        styles.spotlightBadgeText,
                        {
                          color: spotlightSwatch.softText,
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      SPOTLIGHT
                    </Text>
                  </View>
                </View>

                <View style={styles.quickCardBottom}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quickTitle,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {spotlightGame.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quickDomain,
                      {
                        color: spotlightSwatch.softText,
                        fontFamily: BrioFonts.sans,
                      },
                    ]}>
                    {spotlightWorld.name}
                  </Text>
                </View>
              </TactileCard>
            ) : null}

            {/* Up to 3 Recently Played compact pastel cards */}
            {recentGames.map((game) => {
              const world = getBrioWorldByCategory(game.primaryCategory);
              const swatch = t.domains[world.key];
              return (
                <TactileCard
                  key={game.id}
                  padding={13}
                  radius={20}
                  backgroundColor={t.dark ? world.darkBg : world.pastelBg}
                  borderColor={swatch.softBorder}
                  lipColor={t.dark ? '#090C18' : swatch.softBorder}
                  onPress={() =>
                    router.push(
                      `/game/${game.id}?difficulty=normal&skipIntro=1` as Href,
                    )
                  }
                  accessibilityLabel={`Play recent game ${game.name}`}
                  style={styles.recentCard}>
                  <View style={styles.quickCardTop}>
                    <View
                      style={[
                        styles.recentArtFrame,
                        {
                          backgroundColor: t.surface,
                          borderColor: swatch.softBorder,
                        },
                      ]}>
                      <Image
                        source={world.art}
                        style={styles.artCover}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                    <Text
                      style={[
                        styles.recentTag,
                        {
                          color: swatch.softText,
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      RECENT
                    </Text>
                  </View>

                  <View style={styles.quickCardBottom}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.quickTitle,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {game.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.quickDomain,
                        {
                          color: swatch.softText,
                          fontFamily: BrioFonts.sans,
                        },
                      ]}>
                      {world.shortName}
                    </Text>
                  </View>
                </TactileCard>
              );
            })}
          </ScrollView>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 32,
    gap: 16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  brandCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  appIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  wordmark: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.8,
  },
  statusPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statPill: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statPillNum: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  streakDayCol: {
    alignItems: 'center',
    gap: 6,
  },
  streakOrb: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPendingDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  streakLetter: {
    fontSize: 11,
    letterSpacing: 0.2,
  },
  pipStage: {
    position: 'relative',
    overflow: 'visible',
  },
  workoutCard: {
    overflow: 'hidden',
  },
  bannerWrap: {
    height: 148,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerTopScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 62,
    backgroundColor: 'rgba(15, 18, 33, 0.24)',
  },
  bannerOverlayRow: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 18, 33, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  bannerBadgeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  bannerBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#FFFFFF',
  },
  rerollPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 18, 33, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  rerollText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  workoutBody: {
    padding: 16,
    paddingTop: 14,
    gap: 14,
  },
  loadFallback: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  skeletonList: {
    gap: 10,
    paddingVertical: 4,
  },
  skeletonRow: {
    height: 62,
    borderRadius: 16,
  },
  pathList: {
    marginTop: 2,
  },
  pathRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  railCol: {
    width: 30,
    alignItems: 'center',
    marginRight: 10,
  },
  railSegment: {
    flex: 1,
    width: 3,
    borderRadius: 99,
  },
  pulseNodeWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseHalo: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  stepNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeNum: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stepContentSlot: {
    flex: 1,
    paddingVertical: 5,
  },
  stepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    borderRadius: 16,
  },
  chestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  worldArtFrame: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  artCover: {
    width: '100%',
    height: '100%',
  },
  stepMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  categoryPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  playChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 4,
  },
  playChevronText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chestRewardText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chestDonePill: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  carouselSection: {
    gap: 12,
  },
  sectionHeading: {
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  carouselScroll: {
    marginHorizontal: -18,
  },
  carouselContent: {
    paddingHorizontal: 18,
    paddingBottom: 4,
    gap: 12,
  },
  blitzCard: {
    width: 196,
    height: 148,
    overflow: 'hidden',
  },
  blitzThumbWrap: {
    height: 86,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  blitzTag: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(15, 18, 33, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  blitzTagText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: '#FFFFFF',
  },
  blitzBody: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 2,
  },
  blitzTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#F5F7FF',
    letterSpacing: -0.2,
  },
  blitzMeta: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A5B4FC',
  },
  spotlightCard: {
    width: 176,
    height: 148,
    justifyContent: 'space-between',
    gap: 12,
  },
  recentCard: {
    width: 156,
    height: 148,
    justifyContent: 'space-between',
    gap: 12,
  },
  quickCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickArtFrame: {
    width: 50,
    height: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  recentArtFrame: {
    width: 44,
    height: 44,
    borderRadius: 13,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  spotlightBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 999,
  },
  spotlightBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  recentTag: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
    paddingTop: 2,
  },
  quickCardBottom: {
    gap: 2,
  },
  quickTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  quickDomain: {
    fontSize: 12,
    fontWeight: '700',
  },
});
