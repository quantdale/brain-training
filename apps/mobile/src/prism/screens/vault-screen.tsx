/**
 * PRISM — Vault Screen (Living Identity Stage, Collectible 3D Relics Gallery,
 * Opal-Style Full-Screen Relic Inspection Modal & Whisper-Clean Studio Settings).
 *
 * Art direction: Opal Gem Unlock Showcase & Apple iOS Settings — pure Obsidian
 * museum vitrines, radical breathing space, tactile switches, and zero clutter.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ChevronRight,
  Database,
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
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  enqueuePreferenceWrite,
  preferenceChangesBlocked,
} from '@/components/settings/profile-preferences';
import { useSettings } from '@/components/settings/settings-provider';
import { getDb } from '@/db';
import { levelForXp, levelProgress, xpForNextLevel, xpIntoLevel } from '@/rating';
import { useCortexJournal } from '@/reboot/data';
import { liveAudioHaptics } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { localDateString } from '@/workout/today';
import {
  PRISM_HERO_ART,
  PRISM_RELICS,
  PRISM_WORLDS,
  type PrismRelic,
} from '../artwork';
import { AuraHalo, SpringPressable } from '../juice';
import {
  FloatingArtifact,
  LuminousButton,
  PrismRule,
  PrismScreen,
  SerifHeading,
  ThemeOrb,
  mindTitleForLevel,
} from '../primitives';
import { hexAlpha, PrismFonts, usePrismTheme } from '../theme';

type AppearanceOptionId = 'dark' | 'light' | 'system';

const APPEARANCE_SEGMENTS: readonly { id: AppearanceOptionId; label: string }[] = [
  { id: 'dark', label: 'Obsidian' },
  { id: 'light', label: 'Alabaster' },
  { id: 'system', label: 'System' },
];

/**
 * Whisper-clean Apple-grade tactile pill switch with native-driver spring knob.
 */
function PrismToggle({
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
  const p = usePrismTheme();
  const { reduceAnimationsOverride } = useSettings();
  const knob = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) {
      knob.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(knob, {
      toValue: value ? 1 : 0,
      speed: 28,
      bounciness: 5,
      useNativeDriver: true,
    }).start();
  }, [knob, reduceAnimationsOverride, value]);

  const translateX = knob.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 22],
  });

  const activeTrack = p.dark ? '#FFFFFF' : '#0C0D11';
  const idleTrack = p.dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(12, 13, 17, 0.14)';
  const activeThumb = p.dark ? '#050608' : '#FFFFFF';
  const idleThumb = p.dark ? '#9CA3B5' : '#FFFFFF';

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
        { backgroundColor: value ? activeTrack : idleTrack },
      ]}>
      <Animated.View
        style={[
          styles.toggleThumb,
          {
            backgroundColor: value ? activeThumb : idleThumb,
            transform: [{ translateX }],
          },
        ]}
      />
    </Pressable>
  );
}

export default function PrismVaultScreen() {
  const p = usePrismTheme();
  const insets = useSafeAreaInsets();
  const {
    themeId,
    setThemeId,
    settings,
    setSetting,
    reduceAnimationsOverride,
    setReduceAnimations,
  } = useSettings();
  const { data: d } = useCortexJournal();

  const [inspectedRelic, setInspectedRelic] = useState<PrismRelic | null>(null);

  const todayKey = useMemo(() => localDateString(new Date()), []);
  const level = levelForXp(d.xp);
  const rank = mindTitleForLevel(level);
  const progress = Math.max(0, Math.min(1, levelProgress(d.xp)));
  const xpInto = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);
  const reduceMotionEnabled = Boolean(reduceAnimationsOverride);

  const currentStreak = useMemo(() => {
    const state = reconstructStreak(d.dates, todayKey, d.covered);
    return effectiveCurrent(state, todayKey);
  }, [d.dates, d.covered, todayKey]);

  const ratedDomains = useMemo(() => {
    const ratedCategories = new Set(
      d.ratings.filter((r) => r.sessions > 0).map((r) => r.domain),
    );
    return PRISM_WORLDS.filter((w) => ratedCategories.has(w.category)).length;
  }, [d.ratings]);

  const relicStates = useMemo(() => {
    const stats = {
      totalSessions: d.totalSessions,
      streak: currentStreak,
      level,
      ratedDomains,
      xp: d.xp,
    };
    return PRISM_RELICS.map((relic) => ({
      relic,
      unlocked: relic.checkUnlocked(stats),
    }));
  }, [currentStreak, d.totalSessions, d.xp, level, ratedDomains]);

  const awakenedCount = useMemo(
    () => relicStates.filter((entry) => entry.unlocked).length,
    [relicStates],
  );

  const inspectedState = useMemo(() => {
    if (!inspectedRelic) return null;
    return relicStates.find((entry) => entry.relic.id === inspectedRelic.id) ?? null;
  }, [inspectedRelic, relicStates]);

  const selectAppearance = (id: AppearanceOptionId) => {
    if (preferenceChangesBlocked()) return;
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    setThemeId(id);
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({ settings: { [THEME_SETTINGS_KEY]: id } }),
    ).catch(() => {});
  };

  const toggleSound = (next: boolean) => {
    setSetting('sfx', next);
    if (next) {
      liveAudioHaptics.feedback('tap');
    }
  };

  const toggleHaptics = (next: boolean) => {
    setSetting('haptics', next);
    if (next && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  };

  const toggleReduceMotion = (next: boolean) => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    setReduceAnimations(next);
  };

  const navigateWithHaptic = (route: '/rewards' | '/data-management') => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    router.push(route);
  };

  const activeThemeChoice: AppearanceOptionId =
    themeId === 'dark' || themeId === 'light' || themeId === 'system' ? themeId : 'system';

  return (
    <PrismScreen>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <SerifHeading size={42}>Vault</SerifHeading>
        <ThemeOrb />
      </View>

      {/* Living Identity Stage */}
      <View style={styles.identityStage} testID="prism-vault-identity">
        <FloatingArtifact
          source={PRISM_HERO_ART.core}
          size={168}
          glowColor={p.prismGlow}
          secondaryGlow={p.violet}
          levitate
        />

        <SerifHeading size={34} align="center" style={styles.rankHeading}>
          {rank.title}
        </SerifHeading>

        <Text
          style={[
            styles.rankTierLine,
            { color: p.inkSecondary, fontFamily: PrismFonts.sans },
          ]}>
          {rank.tier} · Level {level}
        </Text>

        {/* Clean Hairline Level Progress Bar */}
        <View style={styles.levelMeterWrap}>
          <View style={[styles.levelTrack, { backgroundColor: p.well }]}>
            <View
              style={[
                styles.levelFill,
                {
                  width: `${Math.max(4, Math.round(progress * 100))}%`,
                  backgroundColor: p.ink,
                },
              ]}
            />
          </View>
          <Text
            style={[
              styles.levelXpCaption,
              { color: p.inkMuted, fontFamily: PrismFonts.sans },
            ]}>
            {xpInto.toLocaleString()} / {xpNeeded.toLocaleString()} XP to Level {level + 1}
          </Text>
        </View>

        {/* Quiet Borderless 4-Column Stats Strip */}
        <View style={styles.statsStrip} testID="prism-vault-stats">
          <View style={styles.statCell}>
            <Text style={[styles.statNum, { color: p.ink, fontFamily: PrismFonts.sans }]}>
              {level}
            </Text>
            <Text style={[styles.statName, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              Level
            </Text>
          </View>

          <View style={[styles.statHairline, { backgroundColor: p.hairline }]} />

          <View style={styles.statCell}>
            <Text style={[styles.statNum, { color: p.ink, fontFamily: PrismFonts.sans }]}>
              {d.xp.toLocaleString()}
            </Text>
            <Text style={[styles.statName, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              XP
            </Text>
          </View>

          <View style={[styles.statHairline, { backgroundColor: p.hairline }]} />

          <View style={styles.statCell}>
            <Text style={[styles.statNum, { color: p.ink, fontFamily: PrismFonts.sans }]}>
              {d.balance.toLocaleString()}
            </Text>
            <Text style={[styles.statName, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              Coins
            </Text>
          </View>

          <View style={[styles.statHairline, { backgroundColor: p.hairline }]} />

          <View style={styles.statCell}>
            <Text style={[styles.statNum, { color: p.ink, fontFamily: PrismFonts.sans }]}>
              {currentStreak}d
            </Text>
            <Text style={[styles.statName, { color: p.inkMuted, fontFamily: PrismFonts.sans }]}>
              Streak
            </Text>
          </View>
        </View>
      </View>

      <PrismRule vertical={26} />

      {/* Collectible 3D Relics Gallery */}
      <View style={styles.sectionHeader}>
        <SerifHeading size={26}>Relics</SerifHeading>
        <Text
          style={[
            styles.sectionMeta,
            { color: p.inkMuted, fontFamily: PrismFonts.sans },
          ]}
          testID="prism-relics-counter">
          {awakenedCount} of {PRISM_RELICS.length} awakened
        </Text>
      </View>

      <View style={styles.relicGrid} testID="prism-relics-gallery">
        {relicStates.map(({ relic, unlocked }) => (
          <View key={relic.id} style={styles.relicCell}>
            <SpringPressable
              onPress={() => setInspectedRelic(relic)}
              haptic="light"
              scaleTo={0.96}
              testID={`prism-relic-${relic.id}`}
              accessibilityLabel={`${relic.name}, ${unlocked ? 'Awakened' : 'Locked'}`}
              contentStyle={[
                styles.plinthCard,
                {
                  borderColor: unlocked
                    ? hexAlpha(relic.glow, 0.24)
                    : 'rgba(255, 255, 255, 0.09)',
                },
              ]}>
              {/* Top-right status emblem */}
              <View style={styles.plinthStatusCorner}>
                {unlocked ? (
                  <View
                    style={[
                      styles.awakenedDot,
                      { backgroundColor: relic.glow },
                    ]}
                  />
                ) : (
                  <Lock size={13} color="rgba(255, 255, 255, 0.36)" strokeWidth={2} />
                )}
              </View>

              {/* 3D Sculpture Stage */}
              <View style={styles.plinthArtStage}>
                {unlocked ? (
                  <AuraHalo
                    color={relic.glow}
                    size={112}
                    intensity={0.36}
                    style={StyleSheet.absoluteFill}
                  />
                ) : null}
                <Image
                  source={relic.artwork}
                  style={[
                    styles.plinthArtImage,
                    { opacity: unlocked ? 1 : 0.24 },
                  ]}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
              </View>

              {/* Museum Plinth Typography */}
              <View style={styles.plinthCopy}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.plinthName,
                    {
                      color: unlocked ? '#F7F8FA' : 'rgba(247, 248, 250, 0.44)',
                      fontFamily: PrismFonts.sans,
                    },
                  ]}>
                  {relic.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.plinthSub,
                    {
                      color: unlocked
                        ? 'rgba(247, 248, 250, 0.54)'
                        : 'rgba(247, 248, 250, 0.32)',
                      fontFamily: PrismFonts.sans,
                    },
                  ]}>
                  {unlocked ? relic.subtitle : relic.requirementLabel}
                </Text>
              </View>
            </SpringPressable>
          </View>
        ))}
      </View>

      <PrismRule vertical={28} />

      {/* Whisper-Clean Studio Preferences */}
      <View style={styles.sectionHeader}>
        <SerifHeading size={26}>Studio</SerifHeading>
      </View>

      <View testID="prism-studio-preferences">
        {/* Appearance 3-way segmented pill */}
        <View
          style={[
            styles.prefBlockRow,
            { borderBottomColor: p.hairline },
          ]}>
          <View style={styles.prefLabelLine}>
            <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans }]}>
              Appearance
            </Text>
          </View>

          <View
            style={[
              styles.segmentTrack,
              {
                backgroundColor: p.dark
                  ? 'rgba(255, 255, 255, 0.07)'
                  : 'rgba(12, 13, 17, 0.06)',
              },
            ]}
            testID="prism-appearance-picker">
            {APPEARANCE_SEGMENTS.map((seg) => {
              const active = activeThemeChoice === seg.id;
              return (
                <Pressable
                  key={seg.id}
                  onPress={() => selectAppearance(seg.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${seg.label} appearance`}
                  testID={`prism-appearance-${seg.id}`}
                  style={[
                    styles.segmentPill,
                    active && {
                      backgroundColor: p.ctaFill,
                    },
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentLabel,
                      {
                        color: active ? p.ctaInk : p.inkSecondary,
                        fontFamily: PrismFonts.sans,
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
        <View style={[styles.prefRow, { borderBottomColor: p.hairline }]}>
          <Volume2 size={18} color={p.inkSecondary} strokeWidth={1.8} />
          <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans, flex: 1 }]}>
            Sound Effects
          </Text>
          <PrismToggle
            value={settings.sfx}
            onToggle={toggleSound}
            accessibilityLabel="Sound Effects"
            testID="prism-switch-sfx"
          />
        </View>

        {/* Tactile Haptics */}
        <View style={[styles.prefRow, { borderBottomColor: p.hairline }]}>
          <Vibrate size={18} color={p.inkSecondary} strokeWidth={1.8} />
          <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans, flex: 1 }]}>
            Tactile Haptics
          </Text>
          <PrismToggle
            value={settings.haptics}
            onToggle={toggleHaptics}
            accessibilityLabel="Tactile Haptics"
            testID="prism-switch-haptics"
          />
        </View>

        {/* Reduce Motion */}
        <View style={[styles.prefRow, { borderBottomColor: p.hairline }]}>
          <SlidersHorizontal size={18} color={p.inkSecondary} strokeWidth={1.8} />
          <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans, flex: 1 }]}>
            Reduce Motion
          </Text>
          <PrismToggle
            value={reduceMotionEnabled}
            onToggle={toggleReduceMotion}
            accessibilityLabel="Reduce Motion"
            testID="prism-switch-reduce-motion"
          />
        </View>

        {/* Rewards & Quests */}
        <Pressable
          onPress={() => navigateWithHaptic('/rewards')}
          accessibilityRole="button"
          accessibilityLabel="Rewards and Quests"
          testID="prism-nav-rewards"
          style={({ pressed }) => [
            styles.prefRow,
            {
              borderBottomColor: p.hairline,
              opacity: pressed ? 0.62 : 1,
            },
          ]}>
          <Trophy size={18} color={p.inkSecondary} strokeWidth={1.8} />
          <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans, flex: 1 }]}>
            Rewards & Quests
          </Text>
          <ChevronRight size={17} color={p.inkMuted} strokeWidth={1.8} />
        </Pressable>

        {/* Backup & Data Safety */}
        <Pressable
          onPress={() => navigateWithHaptic('/data-management')}
          accessibilityRole="button"
          accessibilityLabel="Backup and Data Safety"
          testID="prism-nav-data-management"
          style={({ pressed }) => [
            styles.prefRow,
            styles.prefRowLast,
            { opacity: pressed ? 0.62 : 1 },
          ]}>
          <Database size={18} color={p.inkSecondary} strokeWidth={1.8} />
          <Text style={[styles.prefTitle, { color: p.ink, fontFamily: PrismFonts.sans, flex: 1 }]}>
            Backup & Data Safety
          </Text>
          <ChevronRight size={17} color={p.inkMuted} strokeWidth={1.8} />
        </Pressable>
      </View>

      {/* Opal-Style Full-Screen Relic Inspection Modal */}
      <Modal
        visible={inspectedState !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setInspectedRelic(null)}>
        <View style={styles.modalBackdrop} testID="prism-relic-modal">
          {inspectedState ? (
            <>
              {/* Atmospheric ambient glow behind sculpture */}
              <AuraHalo
                color={inspectedState.relic.glow}
                size={420}
                intensity={inspectedState.unlocked ? 0.28 : 0.1}
                style={styles.modalAmbientAura}
              />

              {/* Top-Right Close Orb */}
              <Pressable
                onPress={() => setInspectedRelic(null)}
                accessibilityRole="button"
                accessibilityLabel="Close relic inspection"
                testID="prism-relic-modal-close"
                hitSlop={12}
                style={({ pressed }) => [
                  styles.modalCloseOrb,
                  {
                    top: Math.max(insets.top + 14, 28),
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}>
                <X size={18} color="#F7F8FA" strokeWidth={2} />
              </Pressable>

              {/* Center Showcase */}
              <View style={styles.modalCenter}>
                <View style={{ opacity: inspectedState.unlocked ? 1 : 0.26 }}>
                  <FloatingArtifact
                    source={inspectedState.relic.artwork}
                    size={220}
                    glowColor={inspectedState.relic.glow}
                    levitate={inspectedState.unlocked}
                  />
                </View>

                {/* Status Pill */}
                <View
                  style={[
                    styles.modalStatusPill,
                    {
                      backgroundColor: inspectedState.unlocked
                        ? 'rgba(52, 211, 153, 0.14)'
                        : 'rgba(255, 255, 255, 0.08)',
                      borderColor: inspectedState.unlocked
                        ? 'rgba(52, 211, 153, 0.34)'
                        : 'rgba(255, 255, 255, 0.14)',
                    },
                  ]}>
                  {inspectedState.unlocked ? (
                    <Sparkles size={12} color="#34D399" strokeWidth={2.2} />
                  ) : (
                    <Lock size={12} color="rgba(247, 248, 250, 0.6)" strokeWidth={2} />
                  )}
                  <Text
                    style={[
                      styles.modalStatusText,
                      {
                        color: inspectedState.unlocked
                          ? '#34D399'
                          : 'rgba(247, 248, 250, 0.72)',
                        fontFamily: PrismFonts.sans,
                      },
                    ]}>
                    {inspectedState.unlocked
                      ? 'Awakened'
                      : inspectedState.relic.requirementLabel}
                  </Text>
                </View>

                <SerifHeading
                  size={36}
                  color="#F7F8FA"
                  align="center"
                  style={styles.modalRelicName}>
                  {inspectedState.relic.name}
                </SerifHeading>

                <Text
                  style={[
                    styles.modalStory,
                    { fontFamily: PrismFonts.sans },
                  ]}>
                  {inspectedState.relic.story}
                </Text>
              </View>

              {/* Bottom Luminous CTA */}
              <View
                style={[
                  styles.modalFooter,
                  { paddingBottom: Math.max(insets.bottom + 20, 32) },
                ]}>
                <LuminousButton
                  label={inspectedState.unlocked ? 'Continue' : 'Close'}
                  variant="accent"
                  accentColor="#FFFFFF"
                  onPress={() => setInspectedRelic(null)}
                  testID="prism-relic-modal-continue"
                />
              </View>
            </>
          ) : null}
        </View>
      </Modal>
    </PrismScreen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  identityStage: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
  },
  rankHeading: {
    marginTop: 14,
  },
  rankTierLine: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 4,
    letterSpacing: 0.2,
  },
  levelMeterWrap: {
    width: '100%',
    maxWidth: 236,
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
  },
  levelTrack: {
    width: '100%',
    height: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  levelFill: {
    height: '100%',
    borderRadius: 999,
  },
  levelXpCaption: {
    fontSize: 11,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginTop: 26,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
  },
  statHairline: {
    width: StyleSheet.hairlineWidth,
    height: 24,
  },
  statNum: {
    fontSize: 18,
    fontWeight: '500',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  statName: {
    fontSize: 11,
    fontWeight: '500',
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
  relicGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
  },
  relicCell: {
    width: '50%',
    padding: 6,
  },
  plinthCard: {
    backgroundColor: '#000000',
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 16,
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  plinthStatusCorner: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 4,
  },
  awakenedDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  plinthArtStage: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  plinthArtImage: {
    width: 102,
    height: 102,
  },
  plinthCopy: {
    width: '100%',
    alignItems: 'center',
    gap: 3,
  },
  plinthName: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  plinthSub: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  prefBlockRow: {
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  prefLabelLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  segmentTrack: {
    flexDirection: 'row',
    borderRadius: 999,
    padding: 3,
    gap: 3,
  },
  segmentPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentLabel: {
    fontSize: 13,
    letterSpacing: -0.1,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 17,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  prefRowLast: {
    borderBottomWidth: 0,
  },
  prefTitle: {
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: -0.15,
  },
  toggleTrack: {
    width: 48,
    height: 28,
    borderRadius: 999,
    justifyContent: 'center',
  },
  toggleThumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'space-between',
    paddingHorizontal: 26,
  },
  modalAmbientAura: {
    position: 'absolute',
    top: '14%',
    alignSelf: 'center',
  },
  modalCloseOrb: {
    position: 'absolute',
    right: 22,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  modalCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 44,
  },
  modalStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 22,
  },
  modalStatusText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  modalRelicName: {
    marginTop: 14,
  },
  modalStory: {
    marginTop: 12,
    maxWidth: 300,
    fontSize: 15,
    lineHeight: 22,
    color: 'rgba(247, 248, 250, 0.72)',
    textAlign: 'center',
    fontWeight: '400',
  },
  modalFooter: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
});
