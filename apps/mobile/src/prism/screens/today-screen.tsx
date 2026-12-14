/**
 * PRISM — Today Sanctuary.
 *
 * Pure Apple Design Award × Opal × Brilliant opening viewport:
 *  - Floating interactive 3D Obsidian-Crystal Prism emerging from #000000 void
 *  - Tap-to-refract physics with prismatic particle burst & domain aura cycling
 *  - Monumental Instrument Serif headline & whisper-quiet 7-day luminous ribbon
 *  - One unmistakable luminous pill CTA to launch Today's Ritual
 *  - Horizontal sculptural sequence cards + PRISM Flow gateway below the fold
 */
import * as Haptics from 'expo-haptics';
import { router, type Href } from 'expo-router';
import {
  ArrowRight,
  Check,
  Flame,
  Play,
  Shuffle,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useSettings } from '@/components/settings/settings-provider';
import {
  PRISM_HERO_ART,
  PRISM_WORLDS,
  getPrismWorldByCategory,
} from '@/prism/artwork';
import {
  AuraHalo,
  LevitatingFloat,
  ParticleBurst,
  SpringPressable,
} from '@/prism/juice';
import {
  FloatingArtifact,
  LuminousButton,
  PrismRule,
  PrismScreen,
  QuietLabel,
  SerifHeading,
  ThemeOrb,
} from '@/prism/primitives';
import { PrismFonts, hexAlpha, usePrismTheme } from '@/prism/theme';
import { useCortexJournal } from '@/reboot/data';
import { getAllGameDefinitions } from '@/registry/registry';
import type { GameDefinition } from '@/sdk';
import { effectiveCurrent, reconstructStreak } from '@/streaks';
import { localDateString } from '@/workout/today';
import { useWorkout } from '@/workout/use-workout';

const REFRACTION_WHISPERS = [
  'Refracting focus',
  'Memory resonance',
  'Optical clarity',
  'Neural velocity',
  'Deep architecture',
  'Fluid adaptation',
  'Spatial poise',
  'Quiet mastery',
] as const;

interface WeekDot {
  readonly key: string;
  readonly letter: string;
  readonly practiced: boolean;
  readonly covered: boolean;
  readonly isToday: boolean;
}

function buildWeekRibbon(
  practicedDates: readonly string[],
  coveredDates: readonly string[],
  todayStr: string,
): WeekDot[] {
  const practicedSet = new Set(practicedDates);
  const coveredSet = new Set(coveredDates);
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const now = new Date();
  const out: WeekDot[] = [];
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

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Morning clarity.';
  if (h < 18) return 'Sharp mind,\nquiet focus.';
  return 'Evening stillness.';
}

export default function PrismTodayScreen() {
  const p = usePrismTheme();
  const { settings } = useSettings();
  const today = useMemo(() => localDateString(), []);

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
    for (const g of allGames) map.set(g.id, g);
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

  const currentStreak = useMemo(() => {
    const streak = reconstructStreak(j.data.dates, today, j.data.covered);
    return effectiveCurrent(streak, today);
  }, [j.data.dates, j.data.covered, today]);

  const weekDots = useMemo(
    () => buildWeekRibbon(j.data.dates, j.data.covered, today),
    [j.data.dates, j.data.covered, today],
  );

  // Composite Mind Index from rated domains.
  const mindIndex = useMemo(() => {
    const active = j.data.ratings.filter((r) => r.sessions > 0);
    if (active.length === 0) return null;
    const sum = active.reduce((acc, r) => acc + r.rating, 0);
    return Math.round(sum / active.length);
  }, [j.data.ratings]);

  // Interactive Prism Tap-to-Refract state.
  const [spectrumIndex, setSpectrumIndex] = useState(0);
  const [burstCount, setBurstCount] = useState(0);
  const activeSpectrum = PRISM_WORLDS[spectrumIndex % PRISM_WORLDS.length];

  const handlePrismTap = useCallback(() => {
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    setSpectrumIndex((prev) => (prev + 1) % PRISM_WORLDS.length);
    setBurstCount((n) => n + 1);
  }, [settings.haptics]);

  const handleLaunchRitual = useCallback(() => {
    if (!inst) return;
    router.push(('/workout/' + encodeURIComponent(inst.date)) as Href);
  }, [inst]);

  const [rerolling, setRerolling] = useState(false);
  const handleReroll = useCallback(async () => {
    if (rerolling || !w.canReroll) return;
    setRerolling(true);
    try {
      await w.reroll();
    } catch {
      // useWorkout rolls back safely.
    } finally {
      setRerolling(false);
    }
  }, [rerolling, w]);

  const activeStop = stops[Math.min(currentIndex, Math.max(0, stops.length - 1))];
  const completedCount = isCompleted
    ? stops.length
    : Math.max(0, Math.min(currentIndex, stops.length));

  const heroTitle = isCompleted
    ? 'Ritual complete.'
    : currentIndex > 0
      ? 'Keep the rhythm.'
      : timeGreeting();

  const ctaLabel = isCompleted
    ? 'Review Today’s Ritual'
    : currentIndex > 0
      ? `Continue Ritual · ${currentIndex + 1} of ${Math.max(1, stops.length)}`
      : 'Begin Today’s Ritual';

  const ctaSublabel = isCompleted
    ? `${stops.length} sessions logged today`
    : activeStop
      ? `Next · ${activeStop.name}`
      : `${Math.max(3, stops.length)} curated exercises`;

  return (
    <PrismScreen>
      {/* ── Whisper-Quiet Top Header ────────────────────────────────────── */}
      <View style={styles.topBar}>
        <View style={styles.brandRow}>
          <View
            style={[
              styles.prismDiamond,
              { backgroundColor: activeSpectrum.glow },
            ]}
          />
          <Text
            style={[
              styles.wordmark,
              { color: p.ink, fontFamily: PrismFonts.serif },
            ]}>
            prism
          </Text>
        </View>

        <View style={styles.topRight}>
          <SpringPressable
            testID="home-streak-card"
            haptic="selection"
            onPress={() => router.push('/(tabs)/progress' as Href)}
            accessibilityLabel={`${currentStreak} day streak`}
            contentStyle={[
              styles.statPill,
              {
                backgroundColor: p.dark
                  ? 'rgba(255,255,255,0.07)'
                  : 'rgba(12,13,17,0.06)',
                borderColor: p.hairline,
              },
            ]}>
            <Flame
              size={14}
              color={currentStreak > 0 ? p.amber : p.inkMuted}
              strokeWidth={2.2}
            />
            <Text
              style={[
                styles.statPillNum,
                { color: p.ink, fontFamily: PrismFonts.mono },
              ]}>
              {currentStreak}
            </Text>
          </SpringPressable>

          <SpringPressable
            testID="home-stat-coins"
            haptic="selection"
            onPress={() => router.push('/(tabs)/profile' as Href)}
            accessibilityLabel={`${j.data.balance} sparks`}
            contentStyle={[
              styles.statPill,
              {
                backgroundColor: p.dark
                  ? 'rgba(255,255,255,0.07)'
                  : 'rgba(12,13,17,0.06)',
                borderColor: p.hairline,
              },
            ]}>
            <Sparkles size={13} color={p.prismGlow} strokeWidth={2.2} />
            <Text
              style={[
                styles.statPillNum,
                { color: p.ink, fontFamily: PrismFonts.mono },
              ]}>
              {j.data.balance}
            </Text>
          </SpringPressable>

          <ThemeOrb />
        </View>
      </View>

      {/* ── Centerpiece Floating 3D Living Prism Stage ──────────────────── */}
      <View style={styles.sanctuaryHero} testID="prism-living-hero">
        <View style={styles.artifactWrap}>
          <ParticleBurst
            trigger={burstCount}
            color={activeSpectrum.glow}
            radius={136}
          />
          <FloatingArtifact
            testID="prism-core-orb"
            source={PRISM_HERO_ART.core}
            size={246}
            glowColor={activeSpectrum.glow}
            secondaryGlow={activeSpectrum.secondaryGlow}
            levitate
            onPress={handlePrismTap}
          />
        </View>

        {/* Quiet live status whisper & stop orbit dots */}
        <View style={styles.refractStrip}>
          <View
            style={[
              styles.refractDot,
              { backgroundColor: activeSpectrum.glow },
            ]}
          />
          <Text
            style={[
              styles.refractText,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            {mindIndex !== null
              ? `Index ${mindIndex}  ·  ${REFRACTION_WHISPERS[spectrumIndex]}`
              : REFRACTION_WHISPERS[spectrumIndex]}
          </Text>
        </View>

        {/* Monumental Editorial Greeting */}
        <SerifHeading size={44} align="center" style={styles.heroTitle}>
          {heroTitle}
        </SerifHeading>

        {/* 7-Day Luminous Ritual Ribbon (borderless, Open/Brilliant inspired) */}
        <View style={styles.weekRibbon} testID="prism-week-ribbon">
          {weekDots.map((d) => {
            const lit = d.practiced || d.covered;
            return (
              <View key={d.key} style={styles.weekCol}>
                <View
                  style={[
                    styles.weekOrb,
                    {
                      backgroundColor: d.practiced
                        ? p.ink
                        : d.covered
                          ? p.amber
                          : p.dark
                            ? 'rgba(255,255,255,0.07)'
                            : 'rgba(12,13,17,0.06)',
                      borderColor: d.isToday
                        ? activeSpectrum.glow
                        : lit
                          ? 'transparent'
                          : p.hairline,
                      borderWidth: d.isToday ? 1.5 : 1,
                    },
                  ]}>
                  {d.practiced ? (
                    <Check
                      size={12}
                      color={p.dark ? '#050608' : '#FFFFFF'}
                      strokeWidth={3}
                    />
                  ) : d.isToday ? (
                    <View
                      style={[
                        styles.todayCoreDot,
                        { backgroundColor: activeSpectrum.glow },
                      ]}
                    />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.weekLetter,
                    {
                      color: d.isToday ? p.ink : p.inkMuted,
                      fontWeight: d.isToday ? '700' : '500',
                      fontFamily: PrismFonts.sans,
                    },
                  ]}>
                  {d.letter}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Unmistakable Primary Luminous Pill CTA */}
        <View style={styles.primaryCtaWrap}>
          <LuminousButton
            testID="home-hero-cta"
            label={ctaLabel}
            sublabel={ctaSublabel}
            disabled={!inst}
            onPress={handleLaunchRitual}
            leading={
              <Play
                size={16}
                color={p.ctaInk}
                fill={p.ctaInk}
                strokeWidth={2}
              />
            }
          />
        </View>
      </View>

      <PrismRule vertical={28} />

      {/* ── Today's Ritual Sequence — Full-Bleed Sculptural Deck ────────── */}
      <View style={styles.sectionHeaderRow}>
        <View>
          <SerifHeading size={28}>Today’s sequence</SerifHeading>
          <Text
            style={[
              styles.sectionSub,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            {isCompleted
              ? 'All sessions complete'
              : `${completedCount} of ${Math.max(1, stops.length)} completed`}
          </Text>
        </View>

        {!isCompleted && w.canReroll ? (
          <SpringPressable
            testID="home-reroll-button"
            disabled={rerolling}
            haptic="selection"
            onPress={handleReroll}
            contentStyle={[
              styles.shufflePill,
              {
                backgroundColor: p.dark
                  ? 'rgba(255,255,255,0.07)'
                  : 'rgba(12,13,17,0.06)',
                borderColor: p.hairline,
              },
            ]}>
            <Shuffle size={13} color={p.inkSecondary} strokeWidth={2.1} />
            <Text
              style={[
                styles.shuffleText,
                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
              ]}>
              {w.rerollCostNow === 0 ? 'Shuffle' : `${w.rerollCostNow}`}
            </Text>
          </SpringPressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.deckRow}
        style={styles.deckScroll}>
        {stops.map((stop, idx) => {
          const world = getPrismWorldByCategory(stop.primaryCategory);
          const done =
            isCompleted || (idx < currentIndex && !skippedSet.has(idx));
          const isCurrent = !isCompleted && idx === currentIndex;

          return (
            <SpringPressable
              key={`${stop.id}-${idx}`}
              testID={`prism-stop-card-${idx}`}
              haptic="light"
              scaleTo={0.97}
              onPress={() =>
                router.push(('/game-detail/' + stop.id) as Href)
              }
              contentStyle={[
                styles.stopCard,
                {
                  backgroundColor: '#050608',
                  borderColor: isCurrent
                    ? hexAlpha(world.glow, 0.55)
                    : 'rgba(255,255,255,0.1)',
                },
              ]}>
              {/* Ambient domain glow behind the 3D glass artifact */}
              <AuraHalo
                color={world.glow}
                secondaryColor={world.secondaryGlow}
                size={210}
                intensity={isCurrent ? 0.36 : 0.22}
                style={styles.stopHalo}
              />

              {/* Top quiet metadata */}
              <View style={styles.stopTop}>
                <Text
                  style={[
                    styles.stopIndex,
                    { color: world.glow, fontFamily: PrismFonts.mono },
                  ]}>
                  {String(idx + 1).padStart(2, '0')}
                </Text>
                {done ? (
                  <View
                    style={[
                      styles.stopBadge,
                      { backgroundColor: 'rgba(52, 211, 153, 0.2)' },
                    ]}>
                    <Check size={12} color="#34D399" strokeWidth={2.8} />
                  </View>
                ) : isCurrent ? (
                  <View
                    style={[
                      styles.stopNextPill,
                      { backgroundColor: hexAlpha(world.glow, 0.2) },
                    ]}>
                    <Text
                      style={[
                        styles.stopNextText,
                        { color: world.glow, fontFamily: PrismFonts.sans },
                      ]}>
                      Up next
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Floating 3D domain sculpture */}
              <View style={styles.stopArtBox}>
                <Image
                  source={world.artwork}
                  style={styles.stopArt}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
              </View>

              {/* Clean bottom typography */}
              <View style={styles.stopBottom}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.stopDomain,
                    { color: 'rgba(247,248,250,0.58)', fontFamily: PrismFonts.sans },
                  ]}>
                  {world.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.stopName,
                    { color: '#F7F8FA', fontFamily: PrismFonts.serif },
                  ]}>
                  {stop.name}
                </Text>
              </View>
            </SpringPressable>
          );
        })}
      </ScrollView>

      <PrismRule vertical={28} />

      {/* ── PRISM Flow Signature Gateway ────────────────────────────────── */}
      <SpringPressable
        testID="prism-flow-gateway"
        haptic="medium"
        scaleTo={0.98}
        onPress={() => router.push('/(tabs)/flow' as Href)}
        contentStyle={[
          styles.flowBanner,
          {
            backgroundColor: '#050608',
            borderColor: 'rgba(255,255,255,0.12)',
          },
        ]}>
        <AuraHalo
          color="#22D3EE"
          secondaryColor="#C084FC"
          size={240}
          intensity={0.28}
          style={styles.flowBannerHalo}
        />

        <View style={styles.flowBannerCopy}>
          <View style={styles.flowTagRow}>
            <Zap size={12} color="#22D3EE" strokeWidth={2.5} />
            <QuietLabel color="#22D3EE" size={11}>
              Endless Kinetic Mode
            </QuietLabel>
          </View>
          <SerifHeading size={30} color="#F7F8FA" style={{ marginTop: 6 }}>
            Enter Flow
          </SerifHeading>
          <Text
            style={[
              styles.flowBannerDesc,
              { fontFamily: PrismFonts.sans },
            ]}>
            Five shifting cognitive channels. Zero pauses. Build your multiplier.
          </Text>
          <View style={styles.flowCtaInline}>
            <Text
              style={[
                styles.flowCtaText,
                { fontFamily: PrismFonts.sans },
              ]}>
              Launch session
            </Text>
            <ArrowRight size={14} color="#FFFFFF" strokeWidth={2.2} />
          </View>
        </View>

        <LevitatingFloat amplitude={4} duration={3100}>
          <Image
            source={PRISM_HERO_ART.flowOrb}
            style={styles.flowBannerOrb}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
        </LevitatingFloat>
      </SpringPressable>
    </PrismScreen>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  prismDiamond: {
    width: 9,
    height: 9,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
  wordmark: {
    fontSize: 30,
    letterSpacing: -0.6,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statPill: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statPillNum: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sanctuaryHero: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 8,
  },
  artifactWrap: {
    width: 260,
    height: 256,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refractStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    marginBottom: 10,
  },
  refractDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  refractText: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 0.2,
  },
  heroTitle: {
    marginBottom: 22,
  },
  weekRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginBottom: 28,
  },
  weekCol: {
    alignItems: 'center',
    gap: 7,
  },
  weekOrb: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayCoreDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  weekLetter: {
    fontSize: 11,
    letterSpacing: 0.3,
  },
  primaryCtaWrap: {
    width: '100%',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  sectionSub: {
    fontSize: 14,
    marginTop: 3,
  },
  shufflePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  shuffleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deckScroll: {
    marginHorizontal: -22,
  },
  deckRow: {
    paddingHorizontal: 22,
    gap: 14,
  },
  stopCard: {
    width: 214,
    height: 266,
    borderRadius: 28,
    borderWidth: 1,
    padding: 18,
    overflow: 'hidden',
    justifyContent: 'space-between',
  },
  stopHalo: {
    position: 'absolute',
    top: -12,
    left: 2,
  },
  stopTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  stopIndex: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  stopBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNextPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stopNextText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stopArtBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopArt: {
    width: 134,
    height: 134,
  },
  stopBottom: {
    gap: 2,
    zIndex: 2,
  },
  stopDomain: {
    fontSize: 12,
    fontWeight: '600',
  },
  stopName: {
    fontSize: 23,
    letterSpacing: -0.3,
  },
  flowBanner: {
    borderRadius: 30,
    borderWidth: 1,
    padding: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  flowBannerHalo: {
    position: 'absolute',
    right: -40,
    top: -40,
  },
  flowBannerCopy: {
    flex: 1,
    zIndex: 2,
  },
  flowTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  flowBannerDesc: {
    color: 'rgba(247, 248, 250, 0.65)',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  flowCtaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
  },
  flowCtaText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  flowBannerOrb: {
    width: 108,
    height: 108,
  },
});
