/**
 * BRIO — You Screen (Living Companion Profile, 3D Collectible Trophy Case & Studio Settings).
 *
 * Inspired by Duolingo's charming profile, Apple Fitness's collectible 3D awards,
 * and crisp consumer iOS settings — crafted for both Daylight Studio (Light) and
 * Midnight Arcade (Dark) with full SQLite preference persistence.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Check,
  ChevronRight,
  Database,
  Flame,
  Gem,
  Info,
  Lock,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  enqueuePreferenceWrite,
  preferenceChangesBlocked,
} from '@/components/settings/profile-preferences';
import {
  DEFAULT_SETTINGS,
  useOptionalSettings,
} from '@/components/settings/settings-provider';
import { getDb } from '@/db';
import { levelForXp, levelProgress, xpForNextLevel, xpIntoLevel } from '@/rating';
import { liveAudioHaptics } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { DEFAULT_THEME_ID, THEME_SETTINGS_KEY } from '@/theme/registry';
import { localDateString } from '@/workout/today';
import {
  BRIO_ART,
  BRIO_TROPHIES,
  playerRankForLevel,
  type BrioTrophy,
  type BrioTrophyProgress,
} from '../artwork';
import {
  BrioPressable,
  BrioScreen,
  ConfettiBurst,
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import { BrioFonts, hexAlpha, useBrioTheme } from '../theme';

type AppearanceOptionId = 'light' | 'dark' | 'system';

const APPEARANCE_SEGMENTS: readonly { id: AppearanceOptionId; label: string }[] = [
  { id: 'light', label: 'Daylight' },
  { id: 'dark', label: 'Midnight' },
  { id: 'system', label: 'System' },
];

interface EvaluatedTrophy {
  readonly trophy: BrioTrophy;
  readonly unlocked: boolean;
  readonly progress: number;
  readonly status: string;
}

/**
 * Crisp spring-animated consumer toggle switch.
 */
function BrioToggle({
  value,
  onToggle,
  accessibilityLabel,
  testID,
}: {
  value: boolean;
  onToggle: (next: boolean) => void;
  accessibilityLabel: string;
  testID?: string;
}) {
  const t = useBrioTheme();
  const ctx = useOptionalSettings();
  const reduced = Boolean(ctx?.reduceAnimationsOverride);
  const knob = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      knob.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(knob, {
      toValue: value ? 1 : 0,
      stiffness: 420,
      damping: 26,
      useNativeDriver: true,
    }).start();
  }, [knob, reduced, value]);

  const translateX = knob.interpolate({
    inputRange: [0, 1],
    outputRange: [3, 25],
  });

  return (
    <Pressable
      onPress={() => onToggle(!value)}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      testID={testID}
      hitSlop={8}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? t.mint : t.track,
          borderColor: value ? t.mintLip : t.border,
        },
      ]}>
      <Animated.View
        style={[
          styles.toggleThumb,
          {
            transform: [{ translateX }],
          },
        ]}
      />
    </Pressable>
  );
}

export default function BrioYouScreen() {
  const t = useBrioTheme();
  const insets = useSafeAreaInsets();
  const settingsCtx = useOptionalSettings();
  const { data: d } = useBrioJournal();

  const settings = settingsCtx?.settings ?? DEFAULT_SETTINGS;
  const themeId = settingsCtx?.themeId ?? DEFAULT_THEME_ID;
  const reduceMotionEnabled = Boolean(settingsCtx?.reduceAnimationsOverride);

  const [inspectedTrophyId, setInspectedTrophyId] = useState<string | null>(null);
  const [confettiTrigger, setConfettiTrigger] = useState(0);

  const todayKey = useMemo(() => localDateString(new Date()), []);
  const level = levelForXp(d.xp);
  const rank = playerRankForLevel(level);
  const progress = Math.max(0, Math.min(1, levelProgress(d.xp)));
  const xpInto = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);

  const currentStreak = useMemo(() => {
    const state = reconstructStreak(d.dates, todayKey, d.covered);
    return effectiveCurrent(state, todayKey);
  }, [d.dates, d.covered, todayKey]);

  const domainsRated = useMemo(() => {
    return new Set(d.ratings.filter((r) => r.sessions > 0).map((r) => r.domain)).size;
  }, [d.ratings]);

  const evaluatedTrophies = useMemo<readonly EvaluatedTrophy[]>(() => {
    const stats: BrioTrophyProgress = {
      totalSessions: d.totalSessions,
      streak: currentStreak,
      level,
      domainsRated,
      blitzBest: d.blitzBest,
    };
    return BRIO_TROPHIES.map((trophy) => {
      const result = trophy.check(stats);
      return {
        trophy,
        unlocked: result.unlocked,
        progress: result.progress,
        status: result.status,
      };
    });
  }, [currentStreak, d.blitzBest, d.totalSessions, domainsRated, level]);

  const unlockedCount = useMemo(
    () => evaluatedTrophies.filter((item) => item.unlocked).length,
    [evaluatedTrophies],
  );

  const inspected = useMemo(
    () =>
      inspectedTrophyId
        ? evaluatedTrophies.find((item) => item.trophy.id === inspectedTrophyId) ?? null
        : null,
    [evaluatedTrophies, inspectedTrophyId],
  );

  const activeThemeChoice: AppearanceOptionId =
    themeId === 'light' || themeId === 'dark' || themeId === 'system' ? themeId : 'light';

  const openTrophy = (entry: EvaluatedTrophy) => {
    setInspectedTrophyId(entry.trophy.id);
    if (entry.unlocked) {
      setConfettiTrigger((n) => n + 1);
      if (settings.haptics && Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    }
  };

  const closeTrophy = () => {
    setInspectedTrophyId(null);
  };

  const celebrateInspectedTrophy = () => {
    if (!inspected?.unlocked) return;
    setConfettiTrigger((n) => n + 1);
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const selectAppearance = (next: AppearanceOptionId) => {
    if (!settingsCtx || preferenceChangesBlocked()) return;
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    settingsCtx.setThemeId(next);
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({ settings: { [THEME_SETTINGS_KEY]: next } }),
    ).catch(() => {});
  };

  const toggleSound = (next: boolean) => {
    if (!settingsCtx || preferenceChangesBlocked()) return;
    settingsCtx.setSetting('sfx', next);
    if (next) {
      // Enable synchronously before playing sample feedback so the tap cue is heard immediately.
      liveAudioHaptics.setSfxEnabled(true);
      liveAudioHaptics.playSfx('tap');
    }
  };

  const toggleHaptics = (next: boolean) => {
    if (!settingsCtx || preferenceChangesBlocked()) return;
    settingsCtx.setSetting('haptics', next);
    if (next && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  };

  const toggleReduceMotion = (next: boolean) => {
    if (!settingsCtx || preferenceChangesBlocked()) return;
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    settingsCtx.setReduceAnimations(next);
  };

  const navigateTo = (route: '/rewards' | '/data-management' | '/about') => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    router.push(route);
  };

  const pipSource = level >= 5 ? BRIO_ART.pipCelebrate : BRIO_ART.pipHappy;
  const pipHaloBg = level >= 5
    ? t.dark
      ? hexAlpha(t.amber, 0.16)
      : '#FFF6E3'
    : t.dark
      ? hexAlpha(t.primary, 0.18)
      : '#EEF2FF';
  const pipRingBorder = level >= 5
    ? hexAlpha(t.amber, t.dark ? 0.55 : 0.45)
    : hexAlpha(t.primary, t.dark ? 0.55 : 0.34);

  return (
    <BrioScreen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 96, 112) },
        ]}>
        {/* 1. Clean Header */}
        <View style={styles.headerRow}>
          <Text
            style={[
              styles.headerTitle,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            You
          </Text>
          <ThemeSwitchPill />
        </View>

        {/* 2. Living Companion Identity Hero Card */}
        <TactileCard
          padding={20}
          radius={26}
          testID="brio-you-hero"
          style={styles.heroCard}>
          <View style={styles.heroCenter}>
            <FloatingBob amplitude={4} duration={2600}>
              <View
                style={[
                  styles.pipFrameOuter,
                  {
                    backgroundColor: pipHaloBg,
                    borderColor: pipRingBorder,
                  },
                ]}>
                <Image
                  source={pipSource}
                  style={styles.pipPortrait}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              </View>
            </FloatingBob>

            <Text
              style={[
                styles.rankTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {rank}
            </Text>

            <View
              style={[
                styles.levelPill,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.46 : 0.24),
                },
              ]}>
              <Sparkles size={13} color={t.primary} strokeWidth={2.4} />
              <Text
                style={[
                  styles.levelPillText,
                  { color: t.primarySoftText, fontFamily: BrioFonts.display },
                ]}>
                Level {level}
              </Text>
            </View>

            <View style={styles.xpMeterBlock}>
              <ShinyProgressBar progress={progress} color={t.primary} height={12} />
              <Text
                style={[
                  styles.xpLabel,
                  { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                ]}>
                {xpInto.toLocaleString()} / {xpNeeded.toLocaleString()} XP
              </Text>
            </View>
          </View>

          {/* 3 Crisp Horizontal Stat Boxes */}
          <View style={styles.statsRow} testID="brio-you-stats">
            <View
              style={[
                styles.statBox,
                {
                  backgroundColor: t.amberSoft,
                  borderColor: hexAlpha(t.amber, t.dark ? 0.36 : 0.25),
                },
              ]}>
              <Flame size={18} color={t.amber} strokeWidth={2.4} />
              <Text
                numberOfLines={1}
                style={[
                  styles.statValue,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {currentStreak} days
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  { color: t.amberText, fontFamily: BrioFonts.sans },
                ]}>
                Streak
              </Text>
            </View>

            <View
              style={[
                styles.statBox,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.4 : 0.24),
                },
              ]}>
              <Gem
                size={18}
                color={t.dark ? t.amber : t.primary}
                strokeWidth={2.3}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.statValue,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {d.balance.toLocaleString()}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                ]}>
                Gems
              </Text>
            </View>

            <View
              style={[
                styles.statBox,
                {
                  backgroundColor: t.mintSoft,
                  borderColor: hexAlpha(t.mint, t.dark ? 0.36 : 0.25),
                },
              ]}>
              <Trophy size={18} color={t.mint} strokeWidth={2.3} />
              <Text
                numberOfLines={1}
                style={[
                  styles.statValue,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {unlockedCount}/{BRIO_TROPHIES.length}
              </Text>
              <Text
                style={[
                  styles.statLabel,
                  { color: t.mintText, fontFamily: BrioFonts.sans },
                ]}>
                Trophies
              </Text>
            </View>
          </View>
        </TactileCard>

        {/* 3. 3D Collectible Trophy Case */}
        <View style={styles.sectionHeaderRow}>
          <Text
            style={[
              styles.sectionTitle,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Trophy Case
          </Text>
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: unlockedCount > 0 ? t.mintSoft : t.surfaceAlt,
                borderColor: unlockedCount > 0
                  ? hexAlpha(t.mint, t.dark ? 0.42 : 0.28)
                  : t.border,
              },
            ]}
            testID="brio-trophies-unlocked-pill">
            <Text
              style={[
                styles.countPillText,
                {
                  color: unlockedCount > 0 ? t.mintText : t.inkSecondary,
                  fontFamily: BrioFonts.sans,
                },
              ]}>
              {unlockedCount} unlocked
            </Text>
          </View>
        </View>

        <View style={styles.trophyGrid} testID="brio-trophy-grid">
          {evaluatedTrophies.map((entry) => {
            const { trophy, unlocked } = entry;
            const artHaloBg = unlocked
              ? t.dark
                ? hexAlpha(trophy.accent, 0.22)
                : trophy.pastelBg
              : t.surfaceAlt;
            const artBorderColor = unlocked
              ? hexAlpha(trophy.accent, t.dark ? 0.56 : 0.36)
              : t.border;

            return (
              <View key={trophy.id} style={styles.trophyCell}>
                <TactileCard
                  onPress={() => openTrophy(entry)}
                  padding={14}
                  radius={22}
                  borderColor={
                    unlocked
                      ? hexAlpha(trophy.accent, t.dark ? 0.48 : 0.32)
                      : t.border
                  }
                  lipColor={
                    unlocked
                      ? hexAlpha(trophy.accent, t.dark ? 0.34 : 0.26)
                      : t.cardLip
                  }
                  testID={`brio-trophy-${trophy.id}`}
                  accessibilityLabel={`${trophy.title}, ${unlocked ? 'Unlocked' : entry.status}`}
                  style={styles.trophyCard}>
                  {/* Top-right unlocked checkmark */}
                  {unlocked ? (
                    <View
                      style={[
                        styles.trophyCheckBadge,
                        {
                          backgroundColor: t.mint,
                          borderColor: t.surface,
                        },
                      ]}>
                      <Check size={12} color="#FFFFFF" strokeWidth={3} />
                    </View>
                  ) : null}

                  {/* 72x72 3D Trophy Artwork Stage */}
                  <View
                    style={[
                      styles.trophyArtHalo,
                      {
                        backgroundColor: artHaloBg,
                        borderColor: artBorderColor,
                      },
                    ]}>
                    <Image
                      source={trophy.art}
                      style={[
                        styles.trophyArtImg,
                        { opacity: unlocked ? 1 : 0.55 },
                      ]}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  </View>

                  <Text
                    numberOfLines={1}
                    style={[
                      styles.trophyTitle,
                      {
                        color: unlocked ? t.ink : t.inkSecondary,
                        fontFamily: BrioFonts.display,
                      },
                    ]}>
                    {trophy.title}
                  </Text>

                  {unlocked ? (
                    <View style={styles.trophyUnlockedRow}>
                      <Sparkles size={11} color={t.mint} strokeWidth={2.5} />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.trophyUnlockedLabel,
                          { color: t.mintText, fontFamily: BrioFonts.sans },
                        ]}>
                        Unlocked
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.trophyProgressWrap}>
                      <ShinyProgressBar
                        progress={entry.progress}
                        color={trophy.accent}
                        height={6}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.trophyProgressText,
                          { color: t.inkMuted, fontFamily: BrioFonts.mono },
                        ]}>
                        {entry.status}
                      </Text>
                    </View>
                  )}
                </TactileCard>
              </View>
            );
          })}
        </View>

        {/* 4. Rewards & Quests Banner */}
        <TactileCard
          onPress={() => navigateTo('/rewards')}
          padding={16}
          radius={24}
          backgroundColor={t.dark ? '#211B3B' : '#FFF7E8'}
          borderColor={t.dark ? '#4B3E85' : '#FCD9A0'}
          lipColor={t.dark ? '#130F26' : '#E8B668'}
          testID="brio-rewards-banner"
          accessibilityLabel={`Rewards and Streak Shields, ${d.balance} Gems`}
          style={styles.rewardsBanner}>
          <View style={styles.rewardsRow}>
            <View
              style={[
                styles.chestFrame,
                {
                  borderColor: t.dark
                    ? hexAlpha(t.amber, 0.45)
                    : hexAlpha(t.amber, 0.35),
                },
              ]}>
              <Image
                source={BRIO_ART.heroVictoryChest}
                style={styles.chestImg}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            </View>

            <View style={styles.rewardsCopy}>
              <Text
                numberOfLines={1}
                style={[
                  styles.rewardsTitle,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Rewards & Streak Shields
              </Text>
              <View
                style={[
                  styles.gemsPill,
                  {
                    backgroundColor: t.dark
                      ? hexAlpha(t.amber, 0.18)
                      : '#FFFFFF',
                    borderColor: hexAlpha(t.amber, t.dark ? 0.42 : 0.34),
                  },
                ]}>
                <Gem size={13} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.gemsPillText,
                    { color: t.amberText, fontFamily: BrioFonts.mono },
                  ]}>
                  {d.balance.toLocaleString()} Gems
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.bannerChevronCircle,
                {
                  backgroundColor: t.dark
                    ? 'rgba(255, 255, 255, 0.1)'
                    : 'rgba(255, 149, 0, 0.14)',
                },
              ]}>
              <ChevronRight size={18} color={t.amber} strokeWidth={2.6} />
            </View>
          </View>
        </TactileCard>

        {/* 5. Clean Consumer Studio Settings */}
        <View style={styles.sectionHeaderRow}>
          <Text
            style={[
              styles.sectionTitle,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Settings
          </Text>
        </View>

        <TactileCard
          padding={0}
          radius={24}
          testID="brio-studio-settings"
          style={styles.settingsCard}>
          {/* Appearance 3-way tactile segmented selector */}
          <View
            style={[
              styles.settingsBlock,
              { borderBottomColor: t.border },
            ]}>
            <Text
              style={[
                styles.settingsRowTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Appearance
            </Text>

            <View
              style={[
                styles.segmentTrack,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}
              testID="brio-appearance-picker">
              {APPEARANCE_SEGMENTS.map((seg) => {
                const active = activeThemeChoice === seg.id;
                return (
                  <Pressable
                    key={seg.id}
                    onPress={() => selectAppearance(seg.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${seg.label} appearance`}
                    testID={`brio-appearance-${seg.id}`}
                    style={[
                      styles.segmentPill,
                      active && {
                        backgroundColor: t.primary,
                        borderBottomWidth: 2,
                        borderBottomColor: t.primaryLip,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.segmentLabel,
                        {
                          color: active ? t.primaryOn : t.inkSecondary,
                          fontFamily: BrioFonts.display,
                          fontWeight: active ? '800' : '600',
                        },
                      ]}>
                      {seg.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Sound Effects */}
          <View
            style={[
              styles.settingsRow,
              { borderBottomColor: t.border },
            ]}>
            <View
              style={[
                styles.settingsIconBadge,
                { backgroundColor: t.primarySoft },
              ]}>
              <Volume2 size={17} color={t.primary} strokeWidth={2.3} />
            </View>
            <Text
              style={[
                styles.settingsRowTitle,
                styles.flex1,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}>
              Sound Effects
            </Text>
            <BrioToggle
              value={settings.sfx}
              onToggle={toggleSound}
              accessibilityLabel="Sound Effects"
              testID="settings-sfx"
            />
          </View>

          {/* Haptic Feedback */}
          <View
            style={[
              styles.settingsRow,
              { borderBottomColor: t.border },
            ]}>
            <View
              style={[
                styles.settingsIconBadge,
                { backgroundColor: t.violetSoft },
              ]}>
              <Vibrate size={17} color={t.violet} strokeWidth={2.3} />
            </View>
            <Text
              style={[
                styles.settingsRowTitle,
                styles.flex1,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}>
              Haptic Feedback
            </Text>
            <BrioToggle
              value={settings.haptics}
              onToggle={toggleHaptics}
              accessibilityLabel="Haptic Feedback"
              testID="settings-haptics"
            />
          </View>

          {/* Reduce Motion */}
          <View
            style={[
              styles.settingsRow,
              { borderBottomColor: t.border },
            ]}>
            <View
              style={[
                styles.settingsIconBadge,
                { backgroundColor: t.skySoft },
              ]}>
              <SlidersHorizontal size={17} color={t.sky} strokeWidth={2.3} />
            </View>
            <Text
              style={[
                styles.settingsRowTitle,
                styles.flex1,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}>
              Reduce Motion
            </Text>
            <BrioToggle
              value={reduceMotionEnabled}
              onToggle={toggleReduceMotion}
              accessibilityLabel="Reduce Motion"
              testID="settings-reduceAnimations"
            />
          </View>

          {/* Backups & Data */}
          <Pressable
            onPress={() => navigateTo('/data-management')}
            accessibilityRole="button"
            accessibilityLabel="Backups and Data"
            testID="profile-data-management"
            style={({ pressed }) => [
              styles.settingsRow,
              {
                borderBottomColor: t.border,
                backgroundColor: pressed ? t.surfaceAlt : 'transparent',
              },
            ]}>
            <View
              style={[
                styles.settingsIconBadge,
                { backgroundColor: t.mintSoft },
              ]}>
              <Database size={17} color={t.mint} strokeWidth={2.3} />
            </View>
            <Text
              style={[
                styles.settingsRowTitle,
                styles.flex1,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}>
              Backups & Data
            </Text>
            <ChevronRight size={18} color={t.inkMuted} strokeWidth={2.2} />
          </Pressable>

          {/* About Brio */}
          <Pressable
            onPress={() => navigateTo('/about')}
            accessibilityRole="button"
            accessibilityLabel="About Brio"
            testID="profile-about"
            style={({ pressed }) => [
              styles.settingsRow,
              styles.settingsRowLast,
              {
                backgroundColor: pressed ? t.surfaceAlt : 'transparent',
              },
            ]}>
            <View
              style={[
                styles.settingsIconBadge,
                { backgroundColor: t.amberSoft },
              ]}>
              <Info size={17} color={t.amber} strokeWidth={2.3} />
            </View>
            <Text
              style={[
                styles.settingsRowTitle,
                styles.flex1,
                { color: t.ink, fontFamily: BrioFonts.sans },
              ]}>
              About Brio
            </Text>
            <ChevronRight size={18} color={t.inkMuted} strokeWidth={2.2} />
          </Pressable>
        </TactileCard>
      </ScrollView>

      {/* Full-Screen Trophy Inspection Modal */}
      <Modal
        visible={inspected !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeTrophy}>
        <View
          style={[
            styles.modalRoot,
            { backgroundColor: t.canvas },
          ]}
          testID="brio-trophy-modal">
          {inspected ? (
            <>
              {/* Top-Right Close Pill */}
              <View
                style={[
                  styles.modalTopBar,
                  { paddingTop: Math.max(insets.top + 12, 24) },
                ]}>
                <BrioPressable
                  onPress={closeTrophy}
                  haptic="selection"
                  accessibilityLabel="Close trophy details"
                  testID="brio-trophy-modal-x"
                  style={[
                    styles.modalCloseBtn,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                      borderBottomColor: t.cardLip,
                    },
                  ]}>
                  <X size={20} color={t.ink} strokeWidth={2.4} />
                </BrioPressable>
              </View>

              {/* Centered 3D Trophy Showcase */}
              <View style={styles.modalStage}>
                <View style={styles.modalArtHost}>
                  {/* Ambient radial accent glow */}
                  <View
                    pointerEvents="none"
                    style={[
                      styles.modalGlowHalo,
                      {
                        backgroundColor: hexAlpha(
                          inspected.trophy.accent,
                          inspected.unlocked
                            ? t.dark
                              ? 0.24
                              : 0.16
                            : t.dark
                              ? 0.08
                              : 0.06,
                        ),
                      },
                    ]}
                  />

                  {inspected.unlocked ? (
                    <ConfettiBurst trigger={confettiTrigger} count={22} radius={122} />
                  ) : null}

                  <BrioPressable
                    onPress={celebrateInspectedTrophy}
                    disabled={!inspected.unlocked}
                    haptic="none"
                    accessibilityLabel={inspected.trophy.title}>
                    <FloatingBob amplitude={6} duration={2600}>
                      <View
                        style={[
                          styles.modalTrophyFrame,
                          {
                            backgroundColor: t.dark
                              ? hexAlpha(inspected.trophy.accent, 0.2)
                              : inspected.trophy.pastelBg,
                            borderColor: inspected.unlocked
                              ? hexAlpha(inspected.trophy.accent, t.dark ? 0.65 : 0.45)
                              : t.border,
                          },
                        ]}>
                        <Image
                          source={inspected.trophy.art}
                          style={[
                            styles.modalTrophyImg,
                            { opacity: inspected.unlocked ? 1 : 0.55 },
                          ]}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      </View>
                    </FloatingBob>
                  </BrioPressable>
                </View>

                {/* Status Badge */}
                <View
                  style={[
                    styles.modalStatusBadge,
                    {
                      backgroundColor: inspected.unlocked ? t.mintSoft : t.surfaceAlt,
                      borderColor: inspected.unlocked
                        ? hexAlpha(t.mint, t.dark ? 0.48 : 0.34)
                        : t.border,
                    },
                  ]}>
                  {inspected.unlocked ? (
                    <Sparkles size={14} color={t.mint} strokeWidth={2.5} />
                  ) : (
                    <Lock size={13} color={t.inkSecondary} strokeWidth={2.3} />
                  )}
                  <Text
                    style={[
                      styles.modalStatusText,
                      {
                        color: inspected.unlocked ? t.mintText : t.inkSecondary,
                        fontFamily: BrioFonts.display,
                      },
                    ]}>
                    {inspected.unlocked ? 'Unlocked!' : 'In Progress'}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.modalTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  {inspected.trophy.title}
                </Text>

                <Text
                  style={[
                    styles.modalCriterion,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {inspected.trophy.criterion}
                </Text>

                {/* Glossy Progress Card */}
                <TactileCard
                  padding={16}
                  radius={20}
                  style={styles.modalProgressCard}>
                  <View style={styles.modalProgressHeader}>
                    <Text
                      style={[
                        styles.modalProgressCaption,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      {inspected.trophy.targetLabel}
                    </Text>
                    <Text
                      style={[
                        styles.modalProgressValue,
                        {
                          color: inspected.unlocked ? t.mintText : t.ink,
                          fontFamily: BrioFonts.mono,
                        },
                      ]}>
                      {inspected.status}
                    </Text>
                  </View>
                  <ShinyProgressBar
                    progress={inspected.progress}
                    color={inspected.unlocked ? t.mint : inspected.trophy.accent}
                    height={14}
                  />
                </TactileCard>
              </View>

              {/* Bottom Chunky Tactile Close Button */}
              <View
                style={[
                  styles.modalFooter,
                  { paddingBottom: Math.max(insets.bottom + 20, 28) },
                ]}>
                <TactileButton
                  label="Close"
                  tone={inspected.unlocked ? 'mint' : 'primary'}
                  onPress={closeTrophy}
                  testID="brio-trophy-modal-close"
                />
              </View>
            </>
          ) : null}
        </View>
      </Modal>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  heroCard: {
    gap: 18,
  },
  heroCenter: {
    alignItems: 'center',
  },
  pipFrameOuter: {
    width: 108,
    height: 108,
    borderRadius: 34,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  pipPortrait: {
    width: 96,
    height: 96,
    borderRadius: 28,
  },
  rankTitle: {
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
    marginTop: 12,
    textAlign: 'center',
  },
  levelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
    marginTop: 8,
  },
  levelPillText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  xpMeterBlock: {
    width: '100%',
    marginTop: 16,
    gap: 7,
  },
  xpLabel: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 18,
    borderWidth: 1.5,
    gap: 4,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 4,
    marginBottom: -6,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  countPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  countPillText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  trophyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
  },
  trophyCell: {
    width: '50%',
    padding: 6,
  },
  trophyCard: {
    alignItems: 'center',
    position: 'relative',
    minHeight: 162,
    justifyContent: 'space-between',
    gap: 8,
  },
  trophyCheckBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  trophyArtHalo: {
    width: 82,
    height: 82,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trophyArtImg: {
    width: 72,
    height: 72,
    borderRadius: 18,
  },
  trophyTitle: {
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  trophyUnlockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 24,
  },
  trophyUnlockedLabel: {
    fontSize: 12,
    fontWeight: '800',
  },
  trophyProgressWrap: {
    width: '100%',
    gap: 4,
    minHeight: 24,
    justifyContent: 'center',
  },
  trophyProgressText: {
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  rewardsBanner: {
    marginTop: 2,
  },
  rewardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  chestFrame: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  chestImg: {
    width: 54,
    height: 54,
    borderRadius: 16,
  },
  rewardsCopy: {
    flex: 1,
    gap: 6,
    alignItems: 'flex-start',
  },
  rewardsTitle: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: -0.2,
  },
  gemsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  gemsPillText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  bannerChevronCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsCard: {
    overflow: 'hidden',
  },
  settingsBlock: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
    gap: 12,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 15,
    borderWidth: 1.5,
    gap: 4,
  },
  segmentPill: {
    flex: 1,
    minHeight: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentLabel: {
    fontSize: 13,
    letterSpacing: 0.1,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    minHeight: 58,
  },
  settingsRowLast: {
    borderBottomWidth: 0,
  },
  settingsIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsRowTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  flex1: {
    flex: 1,
  },
  toggleTrack: {
    width: 52,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  modalRoot: {
    flex: 1,
    paddingHorizontal: 24,
  },
  modalTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  modalCloseBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalArtHost: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  modalGlowHalo: {
    position: 'absolute',
    width: 232,
    height: 232,
    borderRadius: 116,
  },
  modalTrophyFrame: {
    width: 176,
    height: 176,
    borderRadius: 42,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTrophyImg: {
    width: 160,
    height: 160,
    borderRadius: 34,
  },
  modalStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    marginTop: 12,
  },
  modalStatusText: {
    fontSize: 13,
    fontWeight: '800',
  },
  modalTitle: {
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginTop: 14,
  },
  modalCriterion: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 8,
    maxWidth: 300,
  },
  modalProgressCard: {
    width: '100%',
    maxWidth: 320,
    marginTop: 24,
    gap: 10,
  },
  modalProgressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalProgressCaption: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalProgressValue: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  modalFooter: {
    width: '100%',
  },
});
