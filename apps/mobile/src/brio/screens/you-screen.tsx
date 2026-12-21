/**
 * Brain Training — Adventurer's Camp & Relic Vault.
 *
 * Handcrafted Monument Valley × Two Dots camp screen resting over the living
 * Starlit Observatory (Dark) and Sunlit Botanical Sanctuary (Light) backdrops,
 * with full SQLite preference persistence.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  Check,
  ChevronRight,
  Coins,
  Database,
  Flame,
  Gamepad2,
  Info,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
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

import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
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
import { localDateString } from '@/workout/today';
import { DEFAULT_THEME_ID, THEME_SETTINGS_KEY } from '@/theme/registry';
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
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
  ThemeSwitchPill,
  WorldBackdrop,
} from '../components';
import { useBrioJournal } from '../data';
import { BrioJournalReadState } from '../journal-read-state';
import { BrioFonts, hexAlpha, useBrioTheme } from '../theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const DISPLAY_WEIGHT = Platform.OS === 'web' ? '400' : '800';
const DISPLAY_WEIGHT_SEMI = Platform.OS === 'web' ? '400' : '700';

type AppearanceOptionId = 'light' | 'dark' | 'system';

const APPEARANCE_SEGMENTS: readonly { id: AppearanceOptionId; label: string }[] = [
  { id: 'light', label: 'Daylight' },
  { id: 'dark', label: 'Starlight' },
  { id: 'system', label: 'Auto' },
];

interface EvaluatedMilestone {
  readonly trophy: BrioTrophy;
  readonly unlocked: boolean;
  readonly progress: number;
  readonly status: string;
}

/**
 * Tactile spring-animated toggle switch (zero web-console warnings).
 */
function BrioToggle({
  value,
  onToggle,
  accessibilityLabel,
  testID,
  disabled = false,
}: {
  value: boolean;
  onToggle: (next: boolean) => void;
  accessibilityLabel: string;
  testID?: string;
  disabled?: boolean;
}) {
  const t = useBrioTheme();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [knob] = useState(() => new Animated.Value(value ? 1 : 0));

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
      disabled={disabled}
      onPress={() => onToggle(!value)}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      testID={testID}
      hitSlop={10}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? t.primary : t.track,
          borderColor: value ? t.primaryLip : t.border,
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
  const journal = useBrioJournal();
  const d = journal.data;

  const settings = settingsCtx?.settings ?? DEFAULT_SETTINGS;
  const themeId = settingsCtx?.themeId ?? DEFAULT_THEME_ID;
  const {
    reduceAnimations: reduceMotionEnabled,
    isOsDefault: isReduceMotionOsDefault,
  } = useReducedMotionSetting();
  const preferencesUnavailable = Boolean(
    settingsCtx?.preferenceHydrationError || settingsCtx?.preferenceHydrationBusy,
  );

  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [mountedAt] = useState(Date.now);

  const nowMs = d.loadedAt && d.loadedAt > 0 ? d.loadedAt : mountedAt;
  const todayKey = useMemo(() => localDateString(new Date(nowMs)), [nowMs]);
  const level = levelForXp(d.xp);
  const rank = playerRankForLevel(level);
  const progress = Math.max(0, Math.min(1, levelProgress(d.xp)));
  const xpInto = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);

  const streakState = useMemo(
    () => reconstructStreak(d.dates, todayKey, d.covered),
    [d.dates, d.covered, todayKey],
  );
  const currentStreak = useMemo(
    () => effectiveCurrent(streakState, todayKey),
    [streakState, todayKey],
  );
  const longestStreak = streakState.longest;

  const domainsRated = useMemo(() => {
    return new Set(d.ratings.filter((r) => r.sessions > 0).map((r) => r.domain)).size;
  }, [d.ratings]);

  const evaluatedMilestones = useMemo<readonly EvaluatedMilestone[]>(() => {
    // Lantern Keeper is a permanent honor keyed off `longestStreak` (>= 3),
    // never revoked if a player later breaks their active streak.
    const stats: BrioTrophyProgress = {
      totalSessions: d.totalSessions,
      streak: longestStreak,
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
  }, [d.blitzBest, d.totalSessions, domainsRated, level, longestStreak]);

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
      return `${d.claimableCount} ready to claim · ${protectionCount} ${
        protectionCount === 1 ? 'shield' : 'shields'
      }`;
    }
    if (d.claimableCount > 0) {
      return `${d.claimableCount} ready to claim`;
    }
    if (protectionCount > 0) {
      return `${protectionCount} streak ${protectionCount === 1 ? 'shield' : 'shields'}`;
    }
    return `${d.balance.toLocaleString()} coins in vault`;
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
    if (!settingsCtx || preferencesUnavailable || preferenceChangesBlocked()) return;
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
    if (!settingsCtx || preferencesUnavailable || preferenceChangesBlocked()) return;
    settingsCtx.setSetting('sfx', next);
    if (next) {
      // Enable synchronously before playing sample feedback so the tap cue is heard immediately.
      liveAudioHaptics.setSfxEnabled(true);
      liveAudioHaptics.playSfx('tap');
    }
  };

  const toggleHaptics = (next: boolean) => {
    if (!settingsCtx || preferencesUnavailable || preferenceChangesBlocked()) return;
    settingsCtx.setSetting('haptics', next);
    if (next && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  };

  const toggleReduceMotion = (next: boolean) => {
    if (!settingsCtx || preferencesUnavailable || preferenceChangesBlocked()) return;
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

  const goldRim = t.dark ? '#F5C45E' : '#D99A2E';
  const goldRimInner = t.dark ? 'rgba(255, 224, 138, 0.42)' : 'rgba(255, 240, 194, 0.9)';
  const vaultBorder =
    d.claimableCount > 0
      ? hexAlpha(t.primary, t.dark ? 0.72 : 0.62)
      : hexAlpha(t.amber, t.dark ? 0.52 : 0.46);
  const vaultGlow =
    d.claimableCount > 0
      ? t.dark
        ? '0 10px 28px rgba(230, 94, 71, 0.24)'
        : '0 10px 24px rgba(222, 84, 62, 0.14)'
      : t.dark
        ? '0 10px 28px rgba(207, 129, 33, 0.20)'
        : '0 10px 24px rgba(212, 126, 30, 0.12)';

  return (
    <BrioScreen scene="observatory">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 100, 118) },
        ]}>
        <View style={styles.column}>
          {/* 1. Camp Header */}
          <View style={styles.headerRow}>
            <Text
              style={[
                styles.headerTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Adventurer&apos;s Camp
            </Text>
            <ThemeSwitchPill />
          </View>

          <BrioJournalReadState state={journal} testIDPrefix="profile">
          {/* 2. Hero Explorer Pavilion Card */}
          <TactileCard
            padding={22}
            radius={24}
            backgroundColor={t.cardGlassStrong}
            borderColor={t.dark ? 'rgba(255, 214, 130, 0.24)' : 'rgba(217, 174, 112, 0.56)'}
            testID="brio-you-hero"
            style={styles.heroCard}>
            {/* Top specular pavilion rim highlight */}
            <View
              style={[
                styles.pavilionRim,
                { backgroundColor: t.rimHighlight, pointerEvents: 'none' },
              ]}
            />

            <View style={styles.heroCenter}>
              <FloatingBob amplitude={4} duration={3600}>
                <View
                  style={[
                    styles.crestHalo,
                    {
                      borderColor: goldRim,
                      backgroundColor: t.dark
                        ? 'rgba(245, 196, 94, 0.14)'
                        : 'rgba(255, 236, 192, 0.65)',
                      boxShadow: t.dark
                        ? '0 10px 26px rgba(245, 196, 94, 0.28)'
                        : '0 10px 22px rgba(217, 154, 46, 0.22)',
                    },
                  ]}>
                  <View
                    style={[
                      styles.emblemFrame,
                      {
                        borderColor: goldRimInner,
                        backgroundColor: t.surfaceAlt,
                      },
                    ]}>
                    <Image
                      source={BRIO_ART.appIcon}
                      style={styles.emblemImage}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                    />
                  </View>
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
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, t.dark ? 0.48 : 0.36),
                  },
                ]}>
                <Sparkles size={12} color={t.amberText} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.levelPillText,
                    { color: t.amberText, fontFamily: BrioFonts.mono },
                  ]}>
                  Level {level}
                </Text>
              </View>

              <View style={styles.xpMeterBlock}>
                <ShinyProgressBar progress={progress} color={t.primary} height={8} />
                <Text
                  style={[
                    styles.xpLabel,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  {xpInto.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                </Text>
              </View>
            </View>

            {/* 3 Gleaming Stat Crystals */}
            <View style={styles.statsRow} testID="brio-you-stats">
              <View
                style={[
                  styles.crystalCell,
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, t.dark ? 0.38 : 0.28),
                    borderBottomColor: hexAlpha(t.primaryLip, t.dark ? 0.65 : 0.38),
                  },
                ]}>
                <View
                  style={[
                    styles.crystalGleam,
                    {
                      backgroundColor: t.dark
                        ? 'rgba(255, 255, 255, 0.16)'
                        : 'rgba(255, 255, 255, 0.72)',
                      pointerEvents: 'none',
                    },
                  ]}
                />
                <Flame size={16} color={t.primary} strokeWidth={2.3} />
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
                    { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                  ]}>
                  Streak
                </Text>
              </View>

              <View
                style={[
                  styles.crystalCell,
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, t.dark ? 0.38 : 0.28),
                    borderBottomColor: hexAlpha(t.amberLip, t.dark ? 0.65 : 0.38),
                  },
                ]}>
                <View
                  style={[
                    styles.crystalGleam,
                    {
                      backgroundColor: t.dark
                        ? 'rgba(255, 255, 255, 0.16)'
                        : 'rgba(255, 255, 255, 0.72)',
                      pointerEvents: 'none',
                    },
                  ]}
                />
                <Coins size={16} color={t.amber} strokeWidth={2.3} />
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
                    { color: t.amberText, fontFamily: BrioFonts.sans },
                  ]}>
                  Coins
                </Text>
              </View>

              <View
                style={[
                  styles.crystalCell,
                  {
                    backgroundColor: t.skySoft,
                    borderColor: hexAlpha(t.sky, t.dark ? 0.38 : 0.28),
                    borderBottomColor: hexAlpha(t.skyLip, t.dark ? 0.65 : 0.38),
                  },
                ]}>
                <View
                  style={[
                    styles.crystalGleam,
                    {
                      backgroundColor: t.dark
                        ? 'rgba(255, 255, 255, 0.16)'
                        : 'rgba(255, 255, 255, 0.72)',
                      pointerEvents: 'none',
                    },
                  ]}
                />
                <Gamepad2 size={16} color={t.sky} strokeWidth={2.3} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.statValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {d.totalSessions.toLocaleString()}
                </Text>
                <Text
                  style={[
                    styles.statLabel,
                    { color: t.skyText, fontFamily: BrioFonts.sans },
                  ]}>
                  Games
                </Text>
              </View>
            </View>
          </TactileCard>

          {/* 3. Relic Trophy Vault */}
          <View style={styles.sectionHeaderRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Relic Vault
            </Text>
            <View
              style={[
                styles.sectionCountPill,
                {
                  backgroundColor: unlockedCount > 0 ? t.mintSoft : t.cardGlass,
                  borderColor:
                    unlockedCount > 0
                      ? hexAlpha(t.mint, t.dark ? 0.42 : 0.34)
                      : t.border,
                },
              ]}>
              <Text
                style={[
                  styles.sectionCount,
                  {
                    color: unlockedCount > 0 ? t.mintText : t.inkSecondary,
                    fontFamily: BrioFonts.mono,
                  },
                ]}
                testID="brio-trophies-unlocked-pill">
                {unlockedCount} / {BRIO_TROPHIES.length}
              </Text>
            </View>
          </View>

          <View style={styles.milestoneGrid} testID="brio-trophy-grid">
            {evaluatedMilestones.map((entry) => {
              const { trophy, unlocked } = entry;

              return (
                <View key={trophy.id} style={styles.milestoneCell}>
                  <TactileCard
                    onPress={() => openMilestone(entry)}
                    padding={14}
                    radius={20}
                    backgroundColor={unlocked ? t.cardGlassStrong : t.cardGlass}
                    borderColor={
                      unlocked
                        ? hexAlpha(t.mint, t.dark ? 0.52 : 0.42)
                        : t.border
                    }
                    lipColor={unlocked ? hexAlpha(t.mintLip, t.dark ? 0.8 : 0.45) : t.cardLip}
                    testID={`brio-trophy-${trophy.id}`}
                    accessibilityLabel={`${trophy.title}, ${unlocked ? 'Unlocked' : entry.status}`}
                    style={styles.milestoneCard}>
                    {unlocked ? (
                      <View
                        style={[
                          styles.milestoneCheckBadge,
                          {
                            backgroundColor: t.mint,
                            borderColor: t.mintLip,
                            boxShadow: '0 3px 10px rgba(25, 148, 110, 0.38)',
                          },
                        ]}>
                        <Check size={12} color={t.mintOn} strokeWidth={3} />
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.medallionRing,
                        {
                          borderColor: unlocked
                            ? hexAlpha(trophy.accent, t.dark ? 0.85 : 0.72)
                            : hexAlpha(trophy.accent, t.dark ? 0.32 : 0.28),
                          backgroundColor: t.dark
                            ? hexAlpha(trophy.accent, 0.16)
                            : trophy.pastelBg,
                        },
                      ]}>
                      <View style={styles.milestoneArtFrame}>
                        <Image
                          source={trophy.art}
                          style={[
                            styles.milestoneArtImg,
                            { opacity: unlocked ? 1 : 0.54 },
                          ]}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      </View>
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
                        color={unlocked ? t.mint : trophy.accent}
                        height={6}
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
                        {unlocked ? 'Unlocked' : entry.status}
                      </Text>
                    </View>
                  </TactileCard>
                </View>
              );
            })}
          </View>

          {/* 4. Treasure Vault & Streak Shields Portal */}
          <TactileCard
            onPress={() => navigateTo('/rewards')}
            padding={16}
            radius={22}
            backgroundColor={t.cardGlassStrong}
            borderColor={vaultBorder}
            lipColor={d.claimableCount > 0 ? t.primaryLip : t.amberLip}
            testID="brio-rewards-banner"
            accessibilityLabel={`Rewards and Streak Vault, ${rewardsSubtitle}`}
            style={{ boxShadow: vaultGlow }}>
            <View style={styles.rewardsRow}>
              <View style={styles.rewardsChestAnchor}>
                <View
                  style={[
                    styles.rewardsThumbWrap,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: goldRim,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.heroVictoryChest}
                    style={styles.rewardsThumb}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                </View>
                {d.claimableCount > 0 ? (
                  <View
                    style={[
                      styles.rewardsBadgePip,
                      {
                        backgroundColor: t.primary,
                        borderColor: t.surface,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.rewardsBadgePipText,
                        { color: t.primaryOn, fontFamily: BrioFonts.mono },
                      ]}>
                      {d.claimableCount}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.rewardsCopy}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rewardsTitle,
                    { color: t.ink, fontFamily: BrioFonts.display },
                  ]}>
                  Rewards &amp; Streak Vault
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.rewardsSubtitle,
                    {
                      color: d.claimableCount > 0 ? t.primarySoftText : t.inkSecondary,
                      fontFamily: BrioFonts.sans,
                      fontWeight: d.claimableCount > 0 ? '700' : '500',
                    },
                  ]}>
                  {rewardsSubtitle}
                </Text>
              </View>

              <View
                style={[
                  styles.rewardsArrowPill,
                  {
                    backgroundColor: d.claimableCount > 0 ? t.primarySoft : t.amberSoft,
                    borderColor:
                      d.claimableCount > 0
                        ? hexAlpha(t.primary, 0.36)
                        : hexAlpha(t.amber, 0.34),
                  },
                ]}>
                <ChevronRight
                  size={17}
                  color={d.claimableCount > 0 ? t.primarySoftText : t.amberText}
                  strokeWidth={2.4}
                />
              </View>
            </View>
          </TactileCard>

          </BrioJournalReadState>
          {/* 5. Game World Settings */}
          <View style={styles.sectionHeaderRow}>
            <Text
              style={[
                styles.sectionTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Settings
            </Text>
          </View>

          {settingsCtx?.preferenceHydrationError ? (
            <TactileCard padding={16} testID="profile-preferences-error">
              <Text style={[styles.preferenceRecoveryCopy, { color: t.ink, fontFamily: BrioFonts.sans }]}>
                Preferences could not be reloaded. Reload them before making changes.
              </Text>
              <TactileButton
                label="Reload preferences"
                testID="profile-preferences-retry"
                disabled={settingsCtx.preferenceHydrationBusy}
                onPress={() => void settingsCtx.retryPreferenceHydration()}
              />
            </TactileCard>
          ) : null}

          <TactileCard
            padding={0}
            radius={22}
            backgroundColor={t.cardGlassStrong}
            testID="brio-studio-settings"
            style={styles.settingsCard}>
            {/* World Sky (Appearance) 3-way tactile segmented pill */}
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
                World Sky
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
                  const activeIconColor =
                    seg.id === 'light'
                      ? t.amber
                      : seg.id === 'dark'
                        ? t.violet
                        : t.sky;

                  return (
                    <Pressable
                      key={seg.id}
                      disabled={preferencesUnavailable}
                      onPress={() => selectAppearance(seg.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active, disabled: preferencesUnavailable }}
                      accessibilityLabel={`${seg.label} appearance`}
                      testID={`brio-appearance-${seg.id}`}
                      style={[
                        styles.segmentPill,
                        active && {
                          backgroundColor: t.surface,
                          borderColor: t.border,
                          borderBottomColor: t.cardLip,
                          borderWidth: 1,
                          borderBottomWidth: 2,
                        },
                      ]}>
                      {seg.id === 'light' ? (
                        <Sun
                          size={14}
                          color={active ? activeIconColor : t.inkMuted}
                          strokeWidth={2.2}
                        />
                      ) : seg.id === 'dark' ? (
                        <Moon
                          size={14}
                          color={active ? activeIconColor : t.inkMuted}
                          strokeWidth={2.2}
                        />
                      ) : (
                        <Sparkles
                          size={14}
                          color={active ? activeIconColor : t.inkMuted}
                          strokeWidth={2.2}
                        />
                      )}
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
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, 0.28),
                  },
                ]}>
                <Volume2 size={16} color={t.primarySoftText} strokeWidth={2.1} />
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
                disabled={preferencesUnavailable}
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
                  {
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, 0.28),
                  },
                ]}>
                <Vibrate size={16} color={t.amberText} strokeWidth={2.1} />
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
                disabled={preferencesUnavailable}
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
                  {
                    backgroundColor: t.violetSoft,
                    borderColor: hexAlpha(t.violet, 0.28),
                  },
                ]}>
                <SlidersHorizontal size={16} color={t.violetText} strokeWidth={2.1} />
              </View>
              <View style={styles.flex1}>
                <Text
                  style={[
                    styles.settingsRowTitle,
                    { color: t.ink, fontFamily: BrioFonts.sans },
                  ]}>
                  Reduce Motion
                </Text>
                {isReduceMotionOsDefault && reduceMotionEnabled ? (
                  <Text
                    testID="settings-reduceAnimations-source"
                    style={[
                      styles.settingsRowStatus,
                      { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                    ]}>
                    System setting
                  </Text>
                ) : null}
              </View>
              <BrioToggle
                value={reduceMotionEnabled}
                onToggle={toggleReduceMotion}
                accessibilityLabel={
                  isReduceMotionOsDefault && reduceMotionEnabled
                    ? 'Reduce Motion, following system setting'
                    : 'Reduce Motion'
                }
                testID="settings-reduceAnimations"
                disabled={preferencesUnavailable}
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
                  {
                    backgroundColor: t.skySoft,
                    borderColor: hexAlpha(t.sky, 0.28),
                  },
                ]}>
                <Database size={16} color={t.skyText} strokeWidth={2.1} />
              </View>
              <Text
                style={[
                  styles.settingsRowTitle,
                  styles.flex1,
                  { color: t.ink, fontFamily: BrioFonts.sans },
                ]}>
                Backups &amp; Data
              </Text>
              <ChevronRight size={17} color={t.inkMuted} strokeWidth={2} />
            </Pressable>

            {/* About Brain Training */}
            <Pressable
              onPress={() => navigateTo('/about')}
              accessibilityRole="button"
              accessibilityLabel="About Brain Training"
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
                  {
                    backgroundColor: t.mintSoft,
                    borderColor: hexAlpha(t.mint, 0.28),
                  },
                ]}>
                <Info size={16} color={t.mintText} strokeWidth={2.1} />
              </View>
              <Text
                style={[
                  styles.settingsRowTitle,
                  styles.flex1,
                  { color: t.ink, fontFamily: BrioFonts.sans },
                ]}>
                About Brain Training
              </Text>
              <ChevronRight size={17} color={t.inkMuted} strokeWidth={2} />
            </Pressable>
          </TactileCard>
        </View>
      </ScrollView>

      {/* Relic Inspection Modal */}
      <Modal
        visible={inspected !== null}
        transparent
        animationType={reduceMotionEnabled ? 'none' : 'fade'}
        statusBarTranslucent
        onRequestClose={closeMilestone}>
        <View
          style={[styles.modalRoot, { backgroundColor: t.canvas }]}
          testID="brio-trophy-modal">
          <WorldBackdrop
            scene="observatory"
            veilOpacity={t.dark ? 0.44 : 0.26}
          />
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
                  accessibilityLabel="Close relic details"
                  testID="brio-trophy-modal-x"
                  style={[
                    styles.modalCloseBtn,
                    {
                      backgroundColor: t.cardGlassStrong,
                      borderColor: t.border,
                      borderBottomColor: t.cardLip,
                    },
                  ]}>
                  <X size={18} color={t.ink} strokeWidth={2.2} />
                </BrioPressable>
              </View>

              {/* Centered Floating Relic Showcase */}
              <View style={styles.modalStage}>
                <FloatingBob amplitude={4} duration={3400}>
                  <View
                    style={[
                      styles.modalMedallionOuter,
                      {
                        borderColor: inspected.unlocked
                          ? t.mint
                          : inspected.trophy.accent,
                        backgroundColor: t.dark
                          ? hexAlpha(
                              inspected.unlocked ? t.mint : inspected.trophy.accent,
                              0.18,
                            )
                          : inspected.trophy.pastelBg,
                        boxShadow: inspected.unlocked
                          ? '0 14px 36px rgba(25, 148, 110, 0.34)'
                          : `0 12px 30px ${hexAlpha(inspected.trophy.accent, 0.24)}`,
                      },
                    ]}>
                    <View style={styles.modalEmblemFrame}>
                      <Image
                        source={inspected.trophy.art}
                        style={[
                          styles.modalEmblemImg,
                          { opacity: inspected.unlocked ? 1 : 0.56 },
                        ]}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                  </View>
                </FloatingBob>

                <View
                  style={[
                    styles.modalStatusPill,
                    {
                      backgroundColor: inspected.unlocked ? t.mintSoft : t.cardGlassStrong,
                      borderColor: inspected.unlocked
                        ? hexAlpha(t.mint, 0.45)
                        : t.border,
                    },
                  ]}>
                  {inspected.unlocked ? (
                    <Check size={13} color={t.mint} strokeWidth={2.8} />
                  ) : null}
                  <Text
                    style={[
                      styles.modalStatusText,
                      {
                        color: inspected.unlocked ? t.mintText : t.inkSecondary,
                        fontFamily: BrioFonts.sans,
                      },
                    ]}>
                    {inspected.unlocked ? 'Unlocked' : 'In Progress'}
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
                  radius={18}
                  backgroundColor={t.cardGlassStrong}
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
                    height={8}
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
  preferenceRecoveryCopy: { fontSize: 16, lineHeight: 24, marginBottom: 12 },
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

  /* Camp Header */
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.5,
  },

  /* Hero Explorer Pavilion Card */
  heroCard: {
    gap: 18,
    position: 'relative',
    overflow: 'hidden',
  },
  pavilionRim: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1.5,
    borderRadius: 999,
  },
  heroCenter: {
    alignItems: 'center',
  },
  crestHalo: {
    width: 96,
    height: 96,
    borderRadius: 28,
    borderWidth: 2.5,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemFrame: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emblemImage: {
    width: '100%',
    height: '100%',
  },
  rankTitle: {
    fontSize: 24,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.4,
    marginTop: 14,
    textAlign: 'center',
  },
  levelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 7,
  },
  levelPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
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
  crystalCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    gap: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  crystalGleam: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    height: 2,
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
  },
  statValue: {
    fontSize: 16.5,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '600',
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
    fontSize: 19,
    fontWeight: DISPLAY_WEIGHT_SEMI,
    letterSpacing: -0.3,
  },
  sectionCountPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionCount: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },

  /* Relic Trophy Vault 2-Column Grid */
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
    minHeight: 160,
    justifyContent: 'space-between',
    gap: 10,
  },
  milestoneCheckBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  medallionRing: {
    width: 68,
    height: 68,
    borderRadius: 22,
    borderWidth: 2,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milestoneArtFrame: {
    width: '100%',
    height: '100%',
    borderRadius: 17,
    overflow: 'hidden',
  },
  milestoneArtImg: {
    width: '100%',
    height: '100%',
  },
  milestoneTitle: {
    fontSize: 14,
    fontWeight: DISPLAY_WEIGHT_SEMI,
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

  /* Treasure Vault & Streak Shields Portal */
  rewardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  rewardsChestAnchor: {
    position: 'relative',
    flexShrink: 0,
  },
  rewardsThumbWrap: {
    width: 60,
    height: 60,
    borderRadius: 17,
    borderWidth: 2,
    overflow: 'hidden',
  },
  rewardsThumb: {
    width: '100%',
    height: '100%',
  },
  rewardsBadgePip: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewardsBadgePipText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  rewardsCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  rewardsTitle: {
    fontSize: 16,
    fontWeight: DISPLAY_WEIGHT_SEMI,
    letterSpacing: -0.2,
  },
  rewardsSubtitle: {
    fontSize: 13,
  },
  rewardsArrowPill: {
    width: 32,
    height: 32,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  /* Game World Settings */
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
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  segmentPill: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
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
    minHeight: 56,
  },
  settingsRowLast: {
    borderBottomWidth: 0,
  },
  settingsIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsRowTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  settingsRowStatus: {
    fontSize: 12,
    fontWeight: '400',
    marginTop: 1,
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

  /* Relic Inspection Modal */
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
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalMedallionOuter: {
    width: 148,
    height: 148,
    borderRadius: 36,
    borderWidth: 3,
    padding: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalEmblemFrame: {
    width: '100%',
    height: '100%',
    borderRadius: 29,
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
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 20,
  },
  modalStatusText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalTitle: {
    fontSize: 26,
    fontWeight: DISPLAY_WEIGHT,
    letterSpacing: -0.4,
    textAlign: 'center',
    marginTop: 12,
  },
  modalCriterion: {
    fontSize: 14.5,
    fontWeight: '400',
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 6,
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
