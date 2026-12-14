/**
 * CORTEX — 04 / STUDIO (Explorer Crest, Live Atmosphere Picker, Sensory Deck & Observatory Portals).
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ChevronRight,
  Coins,
  Database,
  FlaskConical,
  Moon,
  Monitor,
  Sliders,
  Sun,
  Trophy,
  Vibrate,
  Volume2,
} from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { Animated, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  enqueuePreferenceWrite,
  preferenceChangesBlocked,
} from '@/components/settings/profile-preferences';
import { useSettings } from '@/components/settings/settings-provider';
import { getDb } from '@/db';
import { levelForXp, levelProgress, xpForNextLevel, xpIntoLevel } from '@/rating';
import { liveAudioHaptics } from '@/sdk';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { Fonts } from '@/theme/tokens';
import { CORTEX_HERO_ART } from '../artwork';
import { useCortexJournal } from '../data';
import {
  CortexFrame,
  CortexMasthead,
  EditorialRule,
  MonoLabel,
  rankForLevel,
  ThemeQuickToggle,
} from '../primitives';
import { CORTEX_DARK, CORTEX_LIGHT, useCortexTheme } from '../theme';

interface AtmosphereOption {
  readonly id: 'system' | 'light' | 'dark';
  readonly name: string;
  readonly tag: string;
  readonly swatches: readonly [string, string, string, string];
}

const ATMOSPHERE_OPTIONS: readonly AtmosphereOption[] = [
  {
    id: 'system',
    name: 'System',
    tag: 'AUTO',
    swatches: [CORTEX_LIGHT.paper, CORTEX_DARK.paper, CORTEX_LIGHT.ctaBg, CORTEX_DARK.phosphor],
  },
  {
    id: 'light',
    name: 'Sunlit Linen',
    tag: 'DAY',
    swatches: [CORTEX_LIGHT.paper, CORTEX_LIGHT.field, CORTEX_LIGHT.ink, CORTEX_LIGHT.phosphor],
  },
  {
    id: 'dark',
    name: 'Nocturnal Brass',
    tag: 'NIGHT',
    swatches: [CORTEX_DARK.paper, CORTEX_DARK.field, CORTEX_DARK.ink, CORTEX_DARK.phosphor],
  },
] as const;

function TactilePillSwitch({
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
  const p = useCortexTheme();
  const { reduceAnimationsOverride } = useSettings();
  const knob = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) {
      knob.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(knob, {
      toValue: value ? 1 : 0,
      speed: 26,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
  }, [knob, reduceAnimationsOverride, value]);

  const translateX = knob.interpolate({
    inputRange: [0, 1],
    outputRange: [3, 25],
  });

  const activeTrack = p.dark ? p.phosphor : p.ctaBg;
  const activeThumb = p.dark ? p.phosphorInk : p.ctaInk;

  return (
    <Pressable
      onPress={() => onToggle(!value)}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      testID={testID}
      hitSlop={8}
      style={[
        styles.switchTrack,
        {
          backgroundColor: value ? activeTrack : p.field,
          borderColor: value ? activeTrack : p.ruleStrong,
        },
      ]}>
      <Animated.View
        style={[
          styles.switchThumb,
          {
            backgroundColor: value ? activeThumb : p.vellum,
            transform: [{ translateX }],
          },
        ]}
      />
    </Pressable>
  );
}

export default function StudioScreen() {
  const p = useCortexTheme();
  const {
    themeId,
    setThemeId,
    settings,
    setSetting,
    reduceAnimationsOverride,
    setReduceAnimations,
  } = useSettings();
  const { data: d } = useCortexJournal();

  const level = levelForXp(d.xp);
  const rank = rankForLevel(level);
  const progress = Math.max(0, Math.min(1, levelProgress(d.xp)));
  const xpInto = xpIntoLevel(d.xp);
  const xpNeeded = xpForNextLevel(d.xp);
  const reduceMotionEnabled = Boolean(reduceAnimationsOverride);

  const selectAtmosphere = (id: 'system' | 'light' | 'dark') => {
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

  const portals = [
    {
      id: 'rewards',
      route: '/rewards' as const,
      title: 'Trophy & Achievement Vault',
      code: 'VAULT',
      icon: Trophy,
      tint: p.brass,
      soft: p.brassSoft,
    },
    {
      id: 'data',
      route: '/data-management' as const,
      title: 'Local Backups & Ownership',
      code: 'LOCAL DB',
      icon: Database,
      tint: p.emerald,
      soft: p.emeraldSoft,
    },
    {
      id: 'lab',
      route: '/cortex-lab' as const,
      title: 'Signal Lab Playground',
      code: 'SANDBOX',
      icon: FlaskConical,
      tint: p.dark ? p.phosphor : p.ctaBg,
      soft: p.dark ? 'rgba(216, 255, 90, 0.14)' : p.field,
    },
  ];

  return (
    <CortexFrame>
      <CortexMasthead
        chapter="04 / STUDIO"
        title={'Your space.\nYour pace.'}
        right={<ThemeQuickToggle />}
      />

      {/* Explorer Crest Hero Card */}
      <View
        style={[
          styles.crestCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}
        testID="studio-explorer-crest">
        <View style={styles.crestTopRow}>
          <View style={[styles.crestFrame, { borderColor: p.brass, backgroundColor: p.stage }]}>
            <Image
              source={CORTEX_HERO_ART.studioCrest}
              style={styles.crestImage}
              resizeMode="cover"
            />
          </View>

          <View style={styles.crestMeta}>
            <View style={styles.crestBadgeRow}>
              <View
                style={[
                  styles.tierPill,
                  { backgroundColor: p.stage, borderColor: p.stageBorder },
                ]}>
                <MonoLabel color={p.phosphor} size={9}>
                  {rank.badge}
                </MonoLabel>
              </View>
              <View
                style={[
                  styles.coinPill,
                  { backgroundColor: p.brassSoft, borderColor: p.brass },
                ]}
                testID="studio-coin-treasury">
                <Coins size={12} color={p.brass} strokeWidth={2.4} />
                <Text
                  style={{
                    color: p.brassInk,
                    fontFamily: Fonts.mono,
                    fontSize: 11,
                    fontWeight: '800',
                    fontVariant: ['tabular-nums'],
                  }}>
                  {d.balance.toLocaleString()}
                </Text>
              </View>
            </View>

            <Text
              style={[styles.rankTitle, { color: p.ink, fontFamily: Fonts.sans }]}
              numberOfLines={1}>
              {rank.title}
            </Text>

            <Text
              style={[styles.levelLine, { color: p.inkSecondary, fontFamily: Fonts.mono }]}
              testID="studio-level-display">
              LEVEL {level} · {d.xp.toLocaleString()} XP
            </Text>
          </View>
        </View>

        {/* XP Progress Bar */}
        <View style={styles.xpMeterWrap}>
          <View style={styles.xpLabelRow}>
            <MonoLabel size={9} color={p.muted}>
              NEXT LEVEL PROGRESS
            </MonoLabel>
            <MonoLabel size={9} color={p.ink}>
              {xpInto.toLocaleString()} / {xpNeeded.toLocaleString()} XP
            </MonoLabel>
          </View>
          <View style={[styles.xpTrack, { backgroundColor: p.field }]}>
            <View
              style={[
                styles.xpFill,
                {
                  width: `${Math.max(4, Math.round(progress * 100))}%`,
                  backgroundColor: p.dark ? p.phosphor : p.ctaBg,
                },
              ]}
            />
          </View>
        </View>
      </View>

      <EditorialRule marginVertical={22} />

      {/* Live Atmosphere Picker */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel size={11}>LIVE ATMOSPHERE</MonoLabel>
        <MonoLabel size={10} color={p.muted}>
          {themeId.toUpperCase()}
        </MonoLabel>
      </View>

      <View style={styles.atmosphereRow} testID="studio-atmosphere-picker">
        {ATMOSPHERE_OPTIONS.map((opt) => {
          const active = themeId === opt.id;
          const Icon = opt.id === 'system' ? Monitor : opt.id === 'light' ? Sun : Moon;
          return (
            <Pressable
              key={opt.id}
              onPress={() => selectAtmosphere(opt.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${opt.name} atmosphere`}
              testID={`studio-atmosphere-${opt.id}`}
              style={({ pressed }) => [
                styles.atmosphereCard,
                {
                  backgroundColor: p.vellum,
                  borderColor: active ? (p.dark ? p.phosphor : p.ctaBg) : p.rule,
                  borderWidth: active ? 2 : 1,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}>
              <View style={styles.atmosphereTop}>
                <Icon
                  size={15}
                  color={active ? (p.dark ? p.phosphor : p.ctaBg) : p.muted}
                  strokeWidth={2.3}
                />
                <MonoLabel
                  size={9}
                  color={active ? (p.dark ? p.phosphor : p.ctaBg) : p.muted}>
                  {opt.tag}
                </MonoLabel>
              </View>

              <Text
                style={[
                  styles.atmosphereName,
                  { color: p.ink, fontFamily: Fonts.sans },
                ]}
                numberOfLines={1}>
                {opt.name}
              </Text>

              {/* Miniature palette color-chip bar */}
              <View style={[styles.swatchBar, { borderColor: p.rule }]}>
                {opt.swatches.map((hex, i) => (
                  <View key={`${opt.id}-${i}`} style={[styles.swatchSlice, { backgroundColor: hex }]} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>

      <EditorialRule marginVertical={22} />

      {/* Sensory Instrument Deck */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel size={11}>SENSORY INSTRUMENT DECK</MonoLabel>
        <MonoLabel size={10} color={p.muted}>
          LIVE CONTROLS
        </MonoLabel>
      </View>

      <View
        style={[
          styles.deckCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}
        testID="studio-sensory-deck">
        <View
          style={[
            styles.deckRow,
            { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.rule },
          ]}>
          <View style={[styles.deckIconBox, { backgroundColor: p.field }]}>
            <Volume2 size={17} color={p.ink} strokeWidth={2.2} />
          </View>
          <View style={styles.deckLabelCol}>
            <Text style={[styles.deckTitle, { color: p.ink, fontFamily: Fonts.sans }]}>
              Sound effects
            </Text>
          </View>
          <TactilePillSwitch
            value={settings.sfx}
            onToggle={toggleSound}
            accessibilityLabel="Sound effects"
            testID="studio-switch-sfx"
          />
        </View>

        <View
          style={[
            styles.deckRow,
            { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: p.rule },
          ]}>
          <View style={[styles.deckIconBox, { backgroundColor: p.field }]}>
            <Vibrate size={17} color={p.ink} strokeWidth={2.2} />
          </View>
          <View style={styles.deckLabelCol}>
            <Text style={[styles.deckTitle, { color: p.ink, fontFamily: Fonts.sans }]}>
              Haptics
            </Text>
          </View>
          <TactilePillSwitch
            value={settings.haptics}
            onToggle={toggleHaptics}
            accessibilityLabel="Haptics"
            testID="studio-switch-haptics"
          />
        </View>

        <View style={styles.deckRow}>
          <View style={[styles.deckIconBox, { backgroundColor: p.field }]}>
            <Sliders size={17} color={p.ink} strokeWidth={2.2} />
          </View>
          <View style={styles.deckLabelCol}>
            <Text style={[styles.deckTitle, { color: p.ink, fontFamily: Fonts.sans }]}>
              Reduce motion
            </Text>
          </View>
          <TactilePillSwitch
            value={reduceMotionEnabled}
            onToggle={toggleReduceMotion}
            accessibilityLabel="Reduce motion"
            testID="studio-switch-reduce-motion"
          />
        </View>
      </View>

      <EditorialRule marginVertical={22} />

      {/* Observatory Portals */}
      <View style={styles.sectionHeaderRow}>
        <MonoLabel size={11}>OBSERVATORY PORTALS</MonoLabel>
      </View>

      <View
        style={[
          styles.deckCard,
          { backgroundColor: p.vellum, borderColor: p.rule },
        ]}
        testID="studio-portals">
        {portals.map((portal, idx) => {
          const Icon = portal.icon;
          return (
            <Pressable
              key={portal.id}
              onPress={() => {
                if (settings.haptics && Platform.OS !== 'web') {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                }
                router.push(portal.route);
              }}
              accessibilityRole="button"
              accessibilityLabel={portal.title}
              testID={`studio-portal-${portal.id}`}
              style={({ pressed }) => [
                styles.portalRow,
                idx < portals.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: p.rule,
                },
                { opacity: pressed ? 0.72 : 1 },
              ]}>
              <View style={[styles.portalIconBox, { backgroundColor: portal.soft }]}>
                <Icon size={18} color={portal.tint} strokeWidth={2.2} />
              </View>
              <View style={styles.portalTextCol}>
                <MonoLabel size={9} color={p.muted}>
                  {portal.code}
                </MonoLabel>
                <Text style={[styles.portalTitle, { color: p.ink, fontFamily: Fonts.sans }]}>
                  {portal.title}
                </Text>
              </View>
              <ChevronRight size={18} color={p.muted} strokeWidth={2.2} />
            </Pressable>
          );
        })}
      </View>
    </CortexFrame>
  );
}

const styles = StyleSheet.create({
  crestCard: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    gap: 16,
  },
  crestTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  crestFrame: {
    width: 88,
    height: 88,
    borderRadius: 20,
    borderWidth: 2,
    overflow: 'hidden',
  },
  crestImage: {
    width: '100%',
    height: '100%',
  },
  crestMeta: {
    flex: 1,
    gap: 5,
  },
  crestBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  tierPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  coinPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  rankTitle: {
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  levelLine: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  xpMeterWrap: {
    gap: 6,
  },
  xpLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  xpTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    borderRadius: 999,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  atmosphereRow: {
    flexDirection: 'row',
    gap: 10,
  },
  atmosphereCard: {
    flex: 1,
    borderRadius: 18,
    padding: 12,
    gap: 10,
  },
  atmosphereTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  atmosphereName: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  swatchBar: {
    flexDirection: 'row',
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  swatchSlice: {
    flex: 1,
  },
  deckCard: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  deckIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckLabelCol: {
    flex: 1,
  },
  deckTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  switchTrack: {
    width: 50,
    height: 28,
    borderRadius: 999,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  portalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  portalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalTextCol: {
    flex: 1,
    gap: 2,
  },
  portalTitle: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
});
