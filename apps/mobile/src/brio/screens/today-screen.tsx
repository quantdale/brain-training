/**
 * BRIO — Calm Editorial Home Screen ("Today").
 *
 * Elevate × NYT Games × Apple Editorial restraint:
 *  - Calm header: app mark + Brio wordmark + time-of-day greeting, neutral hairline pills
 *  - Quiet 7-day cadence strip in warm ochre, soft slate-teal, and slate-cobalt
 *  - Panoramic sunlit hero workout card (zero scrim) with 4 hairline-separated rows
 *  - Honest rewards banner rendered only when SQLite reports claimable rewards
 *  - Quick Practice 2-column pair (60s Timed Sprint + Daily Pick) & quiet Recent row
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  Check,
  ChevronRight,
  Coins,
  Flame,
  Gift,
  Play,
  Shield,
  Shuffle,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BRIO_ART, getBrioWorldByCategory } from '@/brio/artwork';
import {
  BrioPressable,
  BrioScreen,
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
import { showToast } from '@/components/ui/toast';
import { getAllGameDefinitions, getPlayableGames } from '@/registry/registry';
import type { GameDefinition } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';

interface StreakDayCell {
  readonly key: string;
  readonly letter: string;
  readonly practiced: boolean;
  readonly covered: boolean;
  readonly isToday: boolean;
}

function timeOfDayGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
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

export default function BrioTodayScreen() {
  const t = useBrioTheme();
  const hapticsEnabled = useBrioHapticsEnabled();
  const j = useBrioJournal();
  const nowMs = j.data.loadedAt && j.data.loadedAt > 0 ? j.data.loadedAt : Date.now();
  const today = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);
  const greeting = useMemo(() => timeOfDayGreeting(new Date(nowMs)), [nowMs]);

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
    router.push(('/workout/' + encodeURIComponent(inst.date)) as Href);
  }, [inst]);

  const [rerolling, setRerolling] = useState(false);
  const [rerollArmed, setRerollArmed] = useState(false);
  const rerollArmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRerollArmTimer = useCallback(() => {
    if (rerollArmTimerRef.current !== null) {
      clearTimeout(rerollArmTimerRef.current);
      rerollArmTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearRerollArmTimer();
  }, [clearRerollArmTimer]);

  useEffect(() => {
    if (w.rerollCostNow <= 0 || !w.canReroll || isCompleted) {
      clearRerollArmTimer();
      setRerollArmed(false);
    }
  }, [clearRerollArmTimer, isCompleted, w.canReroll, w.rerollCostNow]);

  const handleReroll = useCallback(async () => {
    if (rerolling || !w.canReroll || isCompleted) return;
    if (hapticsEnabled && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    if (w.rerollCostNow > 0 && !rerollArmed) {
      setRerollArmed(true);
      clearRerollArmTimer();
      rerollArmTimerRef.current = setTimeout(() => {
        rerollArmTimerRef.current = null;
        setRerollArmed(false);
      }, 4000);
      return;
    }
    clearRerollArmTimer();
    setRerollArmed(false);
    setRerolling(true);
    try {
      await w.reroll();
      j.refresh?.();
    } catch {
      j.refresh?.();
      showToast({ title: "Couldn't shuffle workout", tone: 'danger' });
    } finally {
      setRerolling(false);
    }
  }, [clearRerollArmTimer, hapticsEnabled, isCompleted, j, rerollArmed, rerolling, w]);

  const ctaLabel = isCompleted
    ? 'Review Workout'
    : currentIndex > 0
      ? `Continue · ${Math.min(currentIndex + 1, totalStops)} of ${totalStops}`
      : "Start Today's Workout";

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

  return (
    <BrioScreen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {/* ── 1. Calm Header ─────────────────────────────────────────────── */}
        <View style={styles.topBar}>
          <View style={styles.brandCol}>
            <View style={styles.brandRow}>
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
                Brio
              </Text>
            </View>
            <Text
              style={[
                styles.greetingText,
                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
              ]}>
              {greeting}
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
                },
              ]}>
              <Flame
                size={15}
                color={currentStreak > 0 ? t.amber : t.inkMuted}
                strokeWidth={2.1}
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
              accessibilityLabel={`${j.data.balance} coins`}
              style={[
                styles.statPill,
                {
                  backgroundColor: t.surface,
                  borderColor: t.border,
                },
              ]}>
              <Coins size={15} color={t.amber} strokeWidth={2.1} />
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

        {/* ── 2. Quiet 7-Day Cadence Strip ───────────────────────────────── */}
        <TactileCard
          testID="brio-streak-strip"
          padding={14}
          radius={16}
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
                            backgroundColor: t.amberSoft,
                            borderColor: hexAlpha(
                              t.amber,
                              t.dark ? 0.45 : 0.35,
                            ),
                            borderWidth: 1,
                          }
                        : day.covered
                          ? {
                              backgroundColor: t.skySoft,
                              borderColor: hexAlpha(
                                t.sky,
                                t.dark ? 0.45 : 0.35,
                              ),
                              borderWidth: 1,
                            }
                          : isPendingToday
                            ? {
                                backgroundColor: t.surface,
                                borderColor: t.primary,
                                borderWidth: 1.5,
                              }
                            : {
                                backgroundColor: t.surfaceAlt,
                                borderColor: t.border,
                                borderWidth: 1,
                              },
                    ]}>
                    {day.practiced ? (
                      <Check size={14} color={t.amber} strokeWidth={2.6} />
                    ) : day.covered ? (
                      <Shield size={13} color={t.sky} strokeWidth={2.2} />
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
                          ? t.primarySoftText
                          : day.practiced
                            ? t.inkSecondary
                            : day.covered
                              ? t.skyText
                              : t.inkMuted,
                        fontWeight: day.isToday
                          ? '700'
                          : day.practiced || day.covered
                            ? '600'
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

        {/* ── 3. Today's Workout Card (Elevate Editorial Hero) ───────────── */}
        <TactileCard
          testID="brio-daily-workout-card"
          padding={0}
          radius={18}
          style={styles.workoutCard}>
          {/* Sunlit alabaster panoramic banner — zero dark scrim */}
          <View style={styles.bannerWrap}>
            <Image
              source={BRIO_ART.heroDailyQuest}
              style={styles.bannerImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />

            <View style={styles.bannerLeftCol}>
              <View style={styles.bannerCopyBlock}>
                <Text
                  style={[
                    styles.bannerEyebrow,
                    { fontFamily: BrioFonts.mono },
                  ]}>
                  TODAY&apos;S WORKOUT
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bannerHeadline,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  {`${completedCount} of ${stops.length > 0 ? stops.length : 4} complete`}
                </Text>
              </View>

              {w.canReroll && !isCompleted ? (
                <Pressable
                  testID="home-reroll-button"
                  disabled={rerolling}
                  hitSlop={8}
                  accessibilityRole="button"
                  onPress={handleReroll}
                  accessibilityLabel={
                    rerollArmed && w.rerollCostNow > 0
                      ? `Tap to spend ${w.rerollCostNow} coins and shuffle workout`
                      : "Shuffle today's workout"
                  }
                  style={({ pressed }) => [
                    styles.rerollPill,
                    rerollArmed && w.rerollCostNow > 0 && styles.rerollPillArmed,
                    pressed && styles.pressedFade,
                  ]}>
                  <Shuffle
                    size={12}
                    color={rerollArmed && w.rerollCostNow > 0 ? '#8C531C' : '#14171F'}
                    strokeWidth={2.2}
                  />
                  <Text
                    style={[
                      styles.rerollText,
                      rerollArmed && w.rerollCostNow > 0 && styles.rerollTextArmed,
                      { fontFamily: BrioFonts.sans },
                    ]}>
                    {w.rerollCostNow === 0
                      ? 'Shuffle'
                      : rerollArmed
                        ? `Tap to spend ${w.rerollCostNow}`
                        : `Shuffle · ${w.rerollCostNow}`}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.workoutBody}>
            <ShinyProgressBar
              progress={workoutProgress}
              color={isCompleted ? t.mint : t.primary}
              height={6}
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
              <View style={styles.workoutList}>
                {stops.map((stop, idx) => {
                  const world = getBrioWorldByCategory(stop.primaryCategory);
                  const done =
                    (isCompleted || idx < currentIndex) && !skippedSet.has(idx);
                  const skipped =
                    (isCompleted || idx < currentIndex) && skippedSet.has(idx);
                  const isCurrent = !isCompleted && idx === currentIndex;

                  return (
                    <View
                      key={`${stop.id}-${idx}`}
                      style={
                        idx > 0
                          ? [styles.rowDivider, { borderTopColor: t.border }]
                          : undefined
                      }>
                      <BrioPressable
                        testID={`brio-workout-stop-${idx}`}
                        haptic="light"
                        disabled={!inst}
                        onPress={handleLaunchWorkout}
                        accessibilityLabel={`${stop.name}, ${world.name}`}
                        style={styles.workoutRow}>
                        {/* Subtle numbered step dot or muted sage check */}
                        <View
                          style={[
                            styles.stepDot,
                            done
                              ? {
                                  backgroundColor: t.mintSoft,
                                  borderColor: hexAlpha(
                                    t.mint,
                                    t.dark ? 0.4 : 0.3,
                                  ),
                                  borderWidth: 1,
                                }
                              : isCurrent
                                ? { backgroundColor: t.primary }
                                : {
                                    backgroundColor: t.surfaceAlt,
                                    borderColor: t.border,
                                    borderWidth: 1,
                                  },
                          ]}>
                          {done ? (
                            <Check size={12} color={t.mint} strokeWidth={2.6} />
                          ) : (
                            <Text
                              style={[
                                styles.stepDotNum,
                                {
                                  color: isCurrent ? t.primaryOn : t.inkMuted,
                                  fontFamily: BrioFonts.mono,
                                },
                              ]}>
                              {idx + 1}
                            </Text>
                          )}
                        </View>

                        {/* 44×44 matte ceramic domain icon */}
                        <View
                          style={[
                            styles.worldArtFrame,
                            {
                              backgroundColor: t.surfaceAlt,
                              borderColor: t.border,
                            },
                          ]}>
                          <Image
                            source={world.art}
                            style={styles.artCover}
                            resizeMode="cover"
                            accessibilityIgnoresInvertColors
                          />
                        </View>

                        {/* Crisp game title + quiet domain label */}
                        <View style={styles.stepMeta}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.stepTitle,
                              { color: t.ink, fontFamily: BrioFonts.display },
                            ]}>
                            {stop.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.stepDomain,
                              {
                                color: t.inkSecondary,
                                fontFamily: BrioFonts.sans,
                              },
                            ]}>
                            {world.name}
                          </Text>
                        </View>

                        {/* Quiet right status */}
                        {done ? (
                          <Text
                            style={[
                              styles.rowStatusText,
                              { color: t.mintText, fontFamily: BrioFonts.sans },
                            ]}>
                            Done
                          </Text>
                        ) : skipped ? (
                          <Text
                            style={[
                              styles.rowStatusText,
                              { color: t.inkMuted, fontFamily: BrioFonts.sans },
                            ]}>
                            Skipped
                          </Text>
                        ) : isCurrent ? (
                          <Text
                            style={[
                              styles.rowStatusText,
                              { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                            ]}>
                            Up next
                          </Text>
                        ) : (
                          <ChevronRight
                            size={16}
                            color={t.inkMuted}
                            strokeWidth={2}
                          />
                        )}
                      </BrioPressable>
                    </View>
                  );
                })}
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
                  <Check size={17} color="#FFFFFF" strokeWidth={2.6} />
                ) : (
                  <Play
                    size={15}
                    color="#FFFFFF"
                    fill="#FFFFFF"
                    strokeWidth={2}
                  />
                )
              }
            />
          </View>
        </TactileCard>

        {/* ── 4. Honest Rewards Banner (only when claimableCount > 0) ────── */}
        {j.data.claimableCount > 0 ? (
          <TactileCard
            testID="home-rewards-banner"
            padding={14}
            radius={16}
            onPress={() => router.push('/rewards' as Href)}
            accessibilityLabel={`${j.data.claimableCount} reward${j.data.claimableCount === 1 ? '' : 's'} ready to claim`}>
            <View style={styles.rewardsRow}>
              <View
                style={[
                  styles.rewardsIconFrame,
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, t.dark ? 0.35 : 0.18),
                  },
                ]}>
                <Gift size={17} color={t.primary} strokeWidth={2.1} />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.rewardsText,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                {`${j.data.claimableCount} reward${j.data.claimableCount === 1 ? '' : 's'} ready to claim`}
              </Text>
              <ChevronRight size={16} color={t.inkMuted} strokeWidth={2} />
            </View>
          </TactileCard>
        ) : null}

        {/* ── 5. Quick Practice Section ──────────────────────────────────── */}
        <View style={styles.quickSection}>
          <Text
            style={[
              styles.sectionHeading,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Quick Practice
          </Text>

          <View style={styles.quickPair}>
            {/* 60s Timed Sprint */}
            <View style={styles.quickPairCol}>
              <TactileCard
                testID="brio-blitz-card"
                padding={12}
                radius={16}
                onPress={() => router.push('/(tabs)/flow' as Href)}
                accessibilityLabel="Launch 60 second Timed Sprint"
                style={styles.dailyPickCard}>
                <View style={styles.dailyPickTop}>
                  <View
                    style={[
                      styles.worldArtFrame,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                      },
                    ]}>
                    <Image
                      source={BRIO_ART.worlds.speed}
                      style={styles.artCover}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  </View>
                  <Text
                    style={[
                      styles.dailyPickEyebrow,
                      { color: t.inkMuted, fontFamily: BrioFonts.mono },
                    ]}>
                    60S SPRINT
                  </Text>
                </View>

                <View style={styles.dailyPickBottom}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quickCardTitle,
                      { color: t.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Timed Sprint
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quickCardSub,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    5 disciplines · 60s
                  </Text>
                </View>
              </TactileCard>
            </View>

            {/* Daily Pick */}
            {spotlightGame && spotlightWorld ? (
              <View style={styles.quickPairCol}>
                <TactileCard
                  testID="brio-spotlight-card"
                  padding={12}
                  radius={16}
                  onPress={() =>
                    router.push(
                      `/game/${spotlightGame.id}?difficulty=normal&skipIntro=1` as Href,
                    )
                  }
                  accessibilityLabel={`Daily pick: ${spotlightGame.name}`}
                  style={styles.dailyPickCard}>
                  <View style={styles.dailyPickTop}>
                    <View
                      style={[
                        styles.worldArtFrame,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}>
                      <Image
                        source={spotlightWorld.art}
                        style={styles.artCover}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                    <Text
                      style={[
                        styles.dailyPickEyebrow,
                        { color: t.inkMuted, fontFamily: BrioFonts.mono },
                      ]}>
                      DAILY PICK
                    </Text>
                  </View>

                  <View style={styles.dailyPickBottom}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.quickCardTitle,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {spotlightGame.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.quickCardSub,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      {spotlightWorld.name}
                    </Text>
                  </View>
                </TactileCard>
              </View>
            ) : null}
          </View>

          {/* Quiet Recent row (only when user has recent sessions) */}
          {recentGames.length > 0 ? (
            <View style={styles.recentBlock}>
              <Text
                style={[
                  styles.recentEyebrow,
                  { color: t.inkMuted, fontFamily: BrioFonts.mono },
                ]}>
                RECENT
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
                      radius={14}
                      onPress={() =>
                        router.push(
                          `/game/${game.id}?difficulty=normal&skipIntro=1` as Href,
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
                              borderColor: t.border,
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
                            {world.shortName}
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
  brandCol: {
    gap: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  appIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 1,
  },
  wordmark: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  greetingText: {
    fontSize: 12.5,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  statusPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statPill: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statPillNum: {
    fontSize: 13,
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
    gap: 6,
  },
  streakOrb: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPendingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  streakLetter: {
    fontSize: 11,
    letterSpacing: 0.2,
  },
  workoutCard: {
    overflow: 'hidden',
  },
  bannerWrap: {
    height: 132,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    borderTopLeftRadius: 17,
    borderTopRightRadius: 17,
    backgroundColor: '#E8E3DA',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerLeftCol: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '58%',
    paddingHorizontal: 16,
    paddingVertical: 14,
    justifyContent: 'space-between',
  },
  bannerCopyBlock: {
    gap: 3,
  },
  bannerEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: '#4B525E',
  },
  bannerHeadline: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: '#14171F',
  },
  rerollPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(20, 23, 31, 0.12)',
  },
  rerollPillArmed: {
    backgroundColor: '#FAF4EC',
    borderColor: '#B8732F',
  },
  rerollText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#14171F',
  },
  rerollTextArmed: {
    color: '#8C531C',
    fontWeight: '700',
  },
  pressedFade: {
    opacity: 0.76,
  },
  workoutBody: {
    padding: 16,
    paddingTop: 14,
    gap: 14,
  },
  loadFallback: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  skeletonList: {
    gap: 10,
    paddingVertical: 4,
  },
  skeletonRow: {
    height: 58,
    borderRadius: 12,
  },
  workoutList: {
    marginTop: -2,
  },
  rowDivider: {
    borderTopWidth: 1,
  },
  workoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotNum: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  worldArtFrame: {
    width: 44,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    overflow: 'hidden',
  },
  artCover: {
    width: '100%',
    height: '100%',
  },
  stepMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  stepDomain: {
    fontSize: 12,
    fontWeight: '500',
  },
  rowStatusText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  rewardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rewardsIconFrame: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardsText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  quickSection: {
    gap: 12,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
  },
  quickPair: {
    flexDirection: 'row',
    gap: 12,
  },
  quickPairCol: {
    flex: 1,
  },
  dailyPickCard: {
    height: 152,
    justifyContent: 'space-between',
  },
  dailyPickTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  dailyPickEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    paddingTop: 2,
  },
  dailyPickBottom: {
    gap: 2,
  },
  quickCardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  quickCardSub: {
    fontSize: 12,
    fontWeight: '500',
  },
  recentBlock: {
    gap: 8,
    marginTop: 2,
  },
  recentEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  recentScroll: {
    marginHorizontal: -18,
  },
  recentContent: {
    paddingHorizontal: 18,
    paddingBottom: 2,
    gap: 10,
  },
  recentCard: {
    minWidth: 160,
    maxWidth: 190,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  recentArtFrame: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    overflow: 'hidden',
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
    fontWeight: '500',
  },
});
