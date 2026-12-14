/**
 * BRIO — Profile Screen (Composed Identity, Ceramic Milestones & Studio Settings).
 *
 * Calm, mature, neutral-first editorial profile inspired by Elevate Performance
 * and Apple Health, with full SQLite preference persistence.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Check,
  ChevronRight,
  Database,
  Info,
  SlidersHorizontal,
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
import { showToast } from '@/components/ui/toast';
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
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
} from '../components';
import { useBrioJournal } from '../data';
import { BrioFonts, useBrioTheme } from '../theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type AppearanceOptionId = 'light' | 'dark' | 'system';

const APPEARANCE_SEGMENTS: readonly { id: AppearanceOptionId; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

interface EvaluatedMilestone {
  readonly trophy: BrioTrophy;
  readonly unlocked: boolean;
  readonly progress: number;
  readonly status: string;
}

/**
 * Calm spring-animated toggle switch (zero web-console warnings).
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
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [knob, reduced, value]);

  const translateX = knob.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 22],
  });

  return (
    <Pressable
      onPress={() => onToggle(!value)}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      testID={testID}
      hitSlop={10}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? t.primary : t.track,
          borderColor: value ? t.primary : t.border,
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

  const [inspectedId, setInspectedId] = useState<string | null>(null);

  const nowMs = d.loadedAt && d.loadedAt > 0 ? d.loadedAt : Date.now();
  const todayKey = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);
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

  const evaluatedMilestones = useMemo<readonly EvaluatedMilestone[]>(() => {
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
    () => evaluatedMilestones.filter((item) => item.unlocked).length,
    [evaluatedMilestones],
  );

  const inspected = useMemo(
    () =>
      inspectedId
        ? evaluatedMilestones.find((item) => item.trophy.id === inspectedId) ?? null
        : null,
    [evaluatedMilestones, inspectedId],
  );

  const activeThemeChoice: AppearanceOptionId =
    themeId === 'light' || themeId === 'dark' || themeId === 'system' ? themeId : 'light';

  const inv = d.streakInventory;
  const protectionCount = inv.freeze + inv.shield + inv.recovery;
  const rewardsSubtitle = useMemo(() => {
    if (d.claimableCount > 0 && protectionCount > 0) {
      return `${d.claimableCount} ready to claim · ${protectionCount} protection ${
        protectionCount === 1 ? 'item' : 'items'
      }`;
    }
    if (d.claimableCount > 0) {
      return `${d.claimableCount} ready to claim`;
    }
    if (protectionCount > 0) {
      return `${protectionCount} protection ${protectionCount === 1 ? 'item' : 'items'}`;
    }
    return `${d.balance.toLocaleString()} coins`;
  }, [d.balance, d.claimableCount, protectionCount]);

  const openMilestone = (entry: EvaluatedMilestone) => {
    setInspectedId(entry.trophy.id);
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  const closeMilestone = () => {
    setInspectedId(null);
  };

  const selectAppearance = (next: AppearanceOptionId) => {
    if (!settingsCtx || preferenceChangesBlocked()) return;
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    settingsCtx.setThemeId(next);
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({ settings: { [THEME_SETTINGS_KEY]: next } }),
    ).catch(() => {
      showToast({ title: "Couldn't save appearance", tone: 'danger' });
    });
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
              ]}>
              Profile
            </Text>
            <ThemeSwitchPill />
          </View>

          {/* 2. Composed Identity Card */}
          <TactileCard
            padding={20}
            radius={16}
            testID="brio-you-hero"
            style={styles.heroCard}>
            <View style={styles.heroCenter}>
              <View
                style={[
                  styles.emblemFrame,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Image
                  source={BRIO_ART.appIcon}
                  style={styles.emblemImage}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              </View>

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
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.levelPillText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  Level {level}
                </Text>
              </View>

              <View style={styles.xpMeterBlock}>
                <ShinyProgressBar progress={progress} color={t.primary} height={6} />
                <Text
                  style={[
                    styles.xpLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.mono },
                  ]}>
                  {xpInto.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                </Text>
              </View>
            </View>

            {/* 3 Clean Neutral Stat Cells */}
            <View style={styles.statsRow} testID="brio-you-stats">
              <View
                style={[
                  styles.statCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.statValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {currentStreak}d
                </Text>
                <Text
                  style={[
                    styles.statLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Streak
                </Text>
              </View>

              <View
                style={[
                  styles.statCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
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
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Coins
                </Text>
              </View>

              <View
                style={[
                  styles.statCell,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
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
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  Milestones
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* 3. Milestones Grid */}
          <View style={styles.sectionHeaderRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Milestones
            </Text>
            <Text
              style={[
                styles.sectionCount,
                { color: t.inkMuted, fontFamily: BrioFonts.mono },
              ]}
              testID="brio-trophies-unlocked-pill">
              {unlockedCount} / {BRIO_TROPHIES.length}
            </Text>
          </View>

          <View style={styles.milestoneGrid} testID="brio-trophy-grid">
            {evaluatedMilestones.map((entry) => {
              const { trophy, unlocked } = entry;

              return (
                <View key={trophy.id} style={styles.milestoneCell}>
                  <TactileCard
                    onPress={() => openMilestone(entry)}
                    padding={14}
                    radius={16}
                    testID={`brio-trophy-${trophy.id}`}
                    accessibilityLabel={`${trophy.title}, ${unlocked ? 'Unlocked' : entry.status}`}
                    style={styles.milestoneCard}>
                    {unlocked ? (
                      <View
                        style={[
                          styles.milestoneCheckBadge,
                          {
                            backgroundColor: t.mintSoft,
                            borderColor: t.border,
                          },
                        ]}>
                        <Check size={12} color={t.mint} strokeWidth={2.6} />
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.milestoneArtFrame,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}>
                      <Image
                        source={trophy.art}
                        style={[
                          styles.milestoneArtImg,
                          { opacity: unlocked ? 1 : 0.48 },
                        ]}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>

                    <Text
                      numberOfLines={1}
                      style={[
                        styles.milestoneTitle,
                        {
                          color: unlocked ? t.ink : t.inkSecondary,
                          fontFamily: BrioFonts.display,
                        },
                      ]}>
                      {trophy.title}
                    </Text>

                    <View style={styles.milestoneProgressWrap}>
                      <ShinyProgressBar
                        progress={entry.progress}
                        color={unlocked ? t.mint : t.primary}
                        height={4}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.milestoneStatus,
                          {
                            color: unlocked ? t.mintText : t.inkMuted,
                            fontFamily: BrioFonts.mono,
                          },
                        ]}>
                        {unlocked ? 'Completed' : entry.status}
                      </Text>
                    </View>
                  </TactileCard>
                </View>
              );
            })}
          </View>

          {/* 4. Rewards & Streak Protection Row */}
          <TactileCard
            onPress={() => navigateTo('/rewards')}
            padding={14}
            radius={16}
            testID="brio-rewards-banner"
            accessibilityLabel={`Rewards and Streak Protection, ${rewardsSubtitle}`}>
            <View style={styles.rewardsRow}>
              <View
                style={[
                  styles.rewardsThumbWrap,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Image
                  source={BRIO_ART.heroVictoryChest}
                  style={styles.rewardsThumb}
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
                  Rewards & Streak Protection
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rewardsSubtitle,
                    {
                      color: d.claimableCount > 0 ? t.primarySoftText : t.inkSecondary,
                      fontFamily: BrioFonts.sans,
                    },
                  ]}>
                  {rewardsSubtitle}
                </Text>
              </View>

              <ChevronRight size={18} color={t.inkMuted} strokeWidth={2} />
            </View>
          </TactileCard>

          {/* 5. Clean Studio Settings */}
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
            radius={16}
            testID="brio-studio-settings"
            style={styles.settingsCard}>
            {/* Appearance 3-way clean hairline segmented control */}
            <View
              style={[
                styles.settingsBlock,
                { borderBottomColor: t.border },
              ]}>
              <Text
                style={[
                  styles.settingsRowTitle,
                  { color: t.ink, fontFamily: BrioFonts.sans },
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
                          backgroundColor: t.surface,
                          borderColor: t.border,
                          borderWidth: 1,
                        },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.segmentLabel,
                          {
                            color: active ? t.ink : t.inkSecondary,
                            fontFamily: BrioFonts.sans,
                            fontWeight: active ? '700' : '500',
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
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <Volume2 size={16} color={t.inkSecondary} strokeWidth={2} />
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
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <Vibrate size={16} color={t.inkSecondary} strokeWidth={2} />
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
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <SlidersHorizontal size={16} color={t.inkSecondary} strokeWidth={2} />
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
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <Database size={16} color={t.inkSecondary} strokeWidth={2} />
              </View>
              <Text
                style={[
                  styles.settingsRowTitle,
                  styles.flex1,
                  { color: t.ink, fontFamily: BrioFonts.sans },
                ]}>
                Backups & Data
              </Text>
              <ChevronRight size={17} color={t.inkMuted} strokeWidth={2} />
            </Pressable>

            {/* About */}
            <Pressable
              onPress={() => navigateTo('/about')}
              accessibilityRole="button"
              accessibilityLabel="About"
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
                  { backgroundColor: t.surfaceAlt, borderColor: t.border },
                ]}>
                <Info size={16} color={t.inkSecondary} strokeWidth={2} />
              </View>
              <Text
                style={[
                  styles.settingsRowTitle,
                  styles.flex1,
                  { color: t.ink, fontFamily: BrioFonts.sans },
                ]}>
                About
              </Text>
              <ChevronRight size={17} color={t.inkMuted} strokeWidth={2} />
            </Pressable>
          </TactileCard>
        </View>
      </ScrollView>

      {/* Calm Full-Screen Milestone Inspection Modal */}
      <Modal
        visible={inspected !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeMilestone}>
        <View
          style={[styles.modalRoot, { backgroundColor: t.canvas }]}
          testID="brio-trophy-modal">
          {inspected ? (
            <View style={styles.modalColumn}>
              {/* Top-Right Close Button */}
              <View
                style={[
                  styles.modalTopBar,
                  { paddingTop: Math.max(insets.top + 12, 24) },
                ]}>
                <BrioPressable
                  onPress={closeMilestone}
                  haptic="selection"
                  accessibilityLabel="Close milestone details"
                  testID="brio-trophy-modal-x"
                  style={[
                    styles.modalCloseBtn,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                    },
                  ]}>
                  <X size={18} color={t.inkSecondary} strokeWidth={2.2} />
                </BrioPressable>
              </View>

              {/* Centered Ceramic Emblem Showcase */}
              <View style={styles.modalStage}>
                <View
                  style={[
                    styles.modalEmblemFrame,
                    {
                      backgroundColor: t.surface,
                      borderColor: t.border,
                    },
                  ]}>
                  <Image
                    source={inspected.trophy.art}
                    style={[
                      styles.modalEmblemImg,
                      { opacity: inspected.unlocked ? 1 : 0.48 },
                    ]}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>

                <View
                  style={[
                    styles.modalStatusPill,
                    {
                      backgroundColor: inspected.unlocked ? t.mintSoft : t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  {inspected.unlocked ? (
                    <Check size={13} color={t.mint} strokeWidth={2.6} />
                  ) : null}
                  <Text
                    style={[
                      styles.modalStatusText,
                      {
                        color: inspected.unlocked ? t.mintText : t.inkSecondary,
                        fontFamily: BrioFonts.sans,
                      },
                    ]}>
                    {inspected.unlocked ? 'Completed' : 'In Progress'}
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

                <TactileCard
                  padding={16}
                  radius={16}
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
                    color={inspected.unlocked ? t.mint : t.primary}
                    height={6}
                  />
                </TactileCard>
              </View>

              {/* Footer Close Action */}
              <View
                style={[
                  styles.modalFooter,
                  { paddingBottom: Math.max(insets.bottom + 20, 28) },
                ]}>
                <TactileButton
                  label="Close"
                  tone="primary"
                  onPress={closeMilestone}
                  testID="brio-trophy-modal-close"
                />
              </View>
            </View>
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
    paddingVertical: 2,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },

  /* Composed Identity Card */
  heroCard: {
    gap: 18,
  },
  heroCenter: {
    alignItems: 'center',
  },
  emblemFrame: {
    width: 80,
    height: 80,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emblemImage: {
    width: '100%',
    height: '100%',
  },
  rankTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.35,
    marginTop: 12,
    textAlign: 'center',
  },
  levelPill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 6,
  },
  levelPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  xpMeterBlock: {
    width: '100%',
    marginTop: 16,
    gap: 7,
  },
  xpLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },

  /* Section Header */
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 4,
    marginBottom: -4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  sectionCount: {
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  /* Milestones 2-Column Grid */
  milestoneGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -5,
  },
  milestoneCell: {
    width: '50%',
    padding: 5,
  },
  milestoneCard: {
    alignItems: 'center',
    position: 'relative',
    minHeight: 150,
    justifyContent: 'space-between',
    gap: 10,
  },
  milestoneCheckBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  milestoneArtFrame: {
    width: 60,
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  milestoneArtImg: {
    width: '100%',
    height: '100%',
  },
  milestoneTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.15,
  },
  milestoneProgressWrap: {
    width: '100%',
    gap: 5,
  },
  milestoneStatus: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },

  /* Rewards & Streak Protection Row */
  rewardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rewardsThumbWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 0,
  },
  rewardsThumb: {
    width: '100%',
    height: '100%',
  },
  rewardsCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rewardsTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  rewardsSubtitle: {
    fontSize: 12.5,
    fontWeight: '500',
  },

  /* Clean Studio Settings */
  settingsCard: {
    overflow: 'hidden',
  },
  settingsBlock: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  segmentTrack: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  segmentPill: {
    flex: 1,
    minHeight: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentLabel: {
    fontSize: 13,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    minHeight: 54,
  },
  settingsRowLast: {
    borderBottomWidth: 0,
  },
  settingsIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsRowTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  flex1: {
    flex: 1,
  },
  toggleTrack: {
    width: 46,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    justifyContent: 'center',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.18)',
  },

  /* Full-Screen Milestone Inspection Modal */
  modalRoot: {
    flex: 1,
    paddingHorizontal: 24,
  },
  modalColumn: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  modalTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  modalCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalEmblemFrame: {
    width: 136,
    height: 136,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalEmblemImg: {
    width: '100%',
    height: '100%',
  },
  modalStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 18,
  },
  modalStatusText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginTop: 12,
  },
  modalCriterion: {
    fontSize: 14.5,
    fontWeight: '500',
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 290,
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
    fontWeight: '600',
  },
  modalProgressValue: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  modalFooter: {
    width: '100%',
  },
});
