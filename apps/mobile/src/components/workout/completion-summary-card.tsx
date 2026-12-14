/**
 * WorkoutCompletionCard — BRIO Daily Workout Complete Treasure Chest Reveal.
 *
 * Floating bespoke `BRIO_ART.heroVictoryChest` (132×132 rounded hero) with
 * celebratory `<ConfettiBurst count={22} radius={110} />`, bold "Workout
 * Complete!" Manrope headline, crisp 3-tile summary strip (Games Played /
 * Total XP / Average Score), per-leg tactile breakdown rows with 3D domain
 * mini-icons & scores, and a chunky 3D emerald `<TactileButton label="Back to Today" tone="mint" />`.
 * Preserves all exported props, celebration-once guard, accessibility labels, and testIDs.
 */
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  Gem,
  SkipForward,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BRIO_ART, getBrioWorldByKey } from '@/brio/artwork';
import {
  ConfettiBurst,
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
} from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { performanceBand } from '@/components/shell';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, type DomainName } from '@/constants/theme';
import { celebrateReward } from '@/rewards/celebration';
import { liveAudioHaptics } from '@/sdk';
import { parseInstanceKey } from '@/workout/metadata';
import type { WorkoutCompletionSummary } from '@/workout/summary';
import { getWorkoutTemplate } from '@/workout/templates';

export interface WorkoutCompletionDomainInfo {
  readonly label: string;
  readonly tone?: DomainName;
}

export interface WorkoutCompletionCardProps {
  readonly summary: WorkoutCompletionSummary;
  /** Optional game-id → display-name resolver (registry injected by caller). */
  readonly resolveGameName?: (gameId: string) => string | null;
  /** Optional game-id → domain badge resolver for unified breakdown rows. */
  readonly resolveGameDomain?: (gameId: string) => WorkoutCompletionDomainInfo | null;
  /** `'compact'` (default, Home card) or `'unified'` (continuous runner finish). */
  readonly mode?: 'compact' | 'unified';
  /** Total coins/gems earned during this workout (unified summary). */
  readonly totalCoins?: number;
  /** Current active streak length in days, when known (unified summary). */
  readonly streakDays?: number | null;
  /** Primary "Done" CTA callback (unified summary). */
  readonly onDone?: () => void;
  readonly testID?: string;
}

/**
 * Workout keys already celebrated on this JS session. Prevents replaying the
 * celebration every time Home re-focuses and remounts the card; a fresh app
 * launch re-celebrates the latest completion once, which is the desired
 * post-workout moment.
 */
const celebratedKeys = new Set<string>();

export function WorkoutCompletionCard({
  summary,
  resolveGameName,
  resolveGameDomain,
  mode = 'compact',
  totalCoins,
  streakDays,
  onDone,
  testID = 'workout-completion-card',
}: WorkoutCompletionCardProps) {
  const t = useBrioTheme();
  const isUnified = mode === 'unified';
  const [breakdownExpanded, setBreakdownExpanded] = useState(false);

  // Performance band over matched sessions; null average (no matched
  // session records) degrades to the neutral "Session complete" band.
  const band = performanceBand(summary.avgNormalized ?? -1);
  const parsed = parseInstanceKey(summary.key);
  const workoutName =
    (parsed.templateId ? getWorkoutTemplate(parsed.templateId)?.name : null) ??
    'Daily Workout';
  const playedOutcomes = summary.outcomes.flatMap((outcome) =>
    outcome.played && outcome.session
      ? [{ gameId: outcome.gameId, session: outcome.session }]
      : [],
  );
  const avgPercent =
    summary.avgNormalized !== null
      ? `${Math.round(summary.avgNormalized * 100)}%`
      : '—';

  const bandColors = useMemo(() => {
    switch (band.tone) {
      case 'success':
        return {
          bg: t.mintSoft,
          border: hexAlpha(t.mint, t.dark ? 0.42 : 0.28),
          text: t.mintText,
        };
      case 'accent':
        return {
          bg: t.primarySoft,
          border: hexAlpha(t.primary, t.dark ? 0.42 : 0.25),
          text: t.primarySoftText,
        };
      case 'warning':
        return {
          bg: t.amberSoft,
          border: hexAlpha(t.amber, t.dark ? 0.42 : 0.28),
          text: t.amberText,
        };
      case 'textSecondary':
      default:
        return {
          bg: t.surfaceAlt,
          border: t.border,
          text: t.inkSecondary,
        };
    }
  }, [band.tone, t]);

  // ---- Campaign 023 celebration (once per workout instance key).
  const prefersReducedMotion = usePrefersReducedMotion();
  const entrance = useMemo(() => new Animated.Value(0), []);
  const firedRef = useRef(false);
  const [burstTick, setBurstTick] = useState(0);

  useEffect(() => {
    if (firedRef.current) {
      return;
    }
    firedRef.current = true;
    const firstTime = !celebratedKeys.has(summary.key);
    if (firstTime) {
      celebratedKeys.add(summary.key);
      liveAudioHaptics.feedback('success');
      celebrateReward({
        title: 'Workout complete!',
        xp: summary.totalXp,
        emoji: '✦',
      });
      setBurstTick(1);
    }
    if (prefersReducedMotion || !firstTime) {
      entrance.setValue(1);
      return;
    }
    return launchAnimation(
      Animated.timing(entrance, {
        toValue: 1,
        duration: Motion.entrance,
        easing: Easing.out(Easing.back(1.3)),
        useNativeDriver: true,
      }),
    );
  }, [summary.key, summary.totalXp, prefersReducedMotion, entrance]);

  return (
    <Animated.View
      style={{
        opacity: entrance,
        transform: [
          {
            translateY: entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [14, 0],
            }),
          },
        ],
      }}>
      <View
        testID={testID}
        accessibilityLiveRegion="polite"
        style={[
          styles.card,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
          },
        ]}>
        {isUnified ? (
          <View
            style={[
              styles.unifiedHero,
              {
                backgroundColor: t.dark ? '#1C2240' : '#F3F5FF',
                borderBottomColor: t.border,
              },
            ]}>
            <View
              style={[
                styles.workoutTag,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.36 : 0.2),
                },
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.workoutTagText,
                  { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                ]}>
                {workoutName}
              </Text>
            </View>

            <View style={styles.chestStage}>
              <ConfettiBurst trigger={burstTick} count={22} radius={110} />
              <FloatingBob amplitude={6} duration={3000}>
                <View
                  style={[
                    styles.chestFrame,
                    {
                      backgroundColor: t.dark ? '#2B2012' : '#FFF6E0',
                      borderColor: hexAlpha(t.amber, t.dark ? 0.5 : 0.42),
                      borderBottomColor: t.amberLip,
                    },
                  ]}>
                  <Image
                    source={BRIO_ART.heroVictoryChest}
                    style={styles.chestImage}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                    testID={`${testID}-emblem`}
                  />
                </View>
              </FloatingBob>
            </View>

            <Text
              testID={`${testID}-headline`}
              style={[
                styles.unifiedHeadline,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              Workout Complete!
            </Text>

            <View style={styles.heroBadgesRow}>
              <View
                style={[
                  styles.heroBadge,
                  {
                    backgroundColor: bandColors.bg,
                    borderColor: bandColors.border,
                  },
                ]}>
                <Text
                  testID={`${testID}-band`}
                  style={[
                    styles.heroBadgeText,
                    { color: bandColors.text, fontFamily: BrioFonts.sans },
                  ]}>
                  {band.label}
                </Text>
              </View>

              {streakDays !== null && streakDays !== undefined && streakDays > 0 ? (
                <View
                  testID={`${testID}-streak`}
                  style={[
                    styles.heroBadge,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.45 : 0.32),
                    },
                  ]}>
                  <Flame size={14} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.heroBadgeMono,
                      { color: t.amberText, fontFamily: BrioFonts.mono },
                    ]}>
                    {streakDays}-day streak
                  </Text>
                </View>
              ) : null}

              {totalCoins !== undefined ? (
                <View
                  testID={`${testID}-coins`}
                  style={[
                    styles.heroBadge,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.45 : 0.32),
                    },
                  ]}>
                  <Gem size={13} color={t.amber} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.heroBadgeMono,
                      { color: t.amberText, fontFamily: BrioFonts.mono },
                    ]}>
                    +{totalCoins} Gems
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        ) : (
          <View style={styles.compactHero}>
            <View
              style={[
                styles.compactChestFrame,
                {
                  backgroundColor: t.dark ? '#2B2012' : '#FFF6E0',
                  borderColor: hexAlpha(t.amber, t.dark ? 0.48 : 0.38),
                  borderBottomColor: t.amberLip,
                },
              ]}>
              <Image
                source={BRIO_ART.heroVictoryChest}
                style={styles.compactChestImage}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            </View>
            <View style={styles.titleText}>
              <Text
                numberOfLines={1}
                style={[
                  styles.compactEyebrow,
                  { color: t.inkMuted, fontFamily: BrioFonts.sans },
                ]}>
                {workoutName}
              </Text>
              <Text
                style={[
                  styles.compactHeadline,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                Workout Complete!
              </Text>
            </View>
            <View
              style={[
                styles.heroBadge,
                {
                  backgroundColor: bandColors.bg,
                  borderColor: bandColors.border,
                },
              ]}>
              <Text
                testID={`${testID}-band`}
                style={[
                  styles.heroBadgeText,
                  { color: bandColors.text, fontFamily: BrioFonts.sans },
                ]}>
                {band.label}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.body}>
          <View
            testID={`${testID}-bar`}
            accessibilityLabel={`Workout progress, ${summary.completedGames} of ${summary.totalGames} games`}>
            <ShinyProgressBar
              progress={summary.completionRatio}
              color={t.mint}
              height={10}
            />
          </View>

          {/* Crisp 3-Tile Summary Strip: Games Played / Total XP / Average Score */}
          <View style={styles.statGrid} testID={`${testID}-stats`}>
            <View
              style={[
                styles.statTile,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
              ]}>
              <Text
                style={[
                  styles.statNumeral,
                  { color: t.ink, fontFamily: BrioFonts.mono },
                ]}>
                {summary.completedGames}/{summary.totalGames}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.statLabel,
                  { color: t.inkMuted, fontFamily: BrioFonts.sans },
                ]}>
                Games Played
              </Text>
            </View>

            <View
              style={[
                styles.statTile,
                {
                  backgroundColor: t.mintSoft,
                  borderColor: hexAlpha(t.mint, t.dark ? 0.4 : 0.26),
                  borderBottomColor: hexAlpha(t.mint, t.dark ? 0.55 : 0.42),
                },
              ]}>
              <Text
                style={[
                  styles.statNumeral,
                  { color: t.mintText, fontFamily: BrioFonts.mono },
                ]}>
                +{summary.totalXp}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.statLabel,
                  { color: t.mintText, fontFamily: BrioFonts.sans },
                ]}>
                Total XP
              </Text>
            </View>

            <View
              style={[
                styles.statTile,
                {
                  backgroundColor: t.primarySoft,
                  borderColor: hexAlpha(t.primary, t.dark ? 0.4 : 0.25),
                  borderBottomColor: hexAlpha(t.primary, t.dark ? 0.55 : 0.4),
                },
              ]}>
              <Text
                style={[
                  styles.statNumeral,
                  { color: t.primarySoftText, fontFamily: BrioFonts.mono },
                ]}>
                {avgPercent}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.statLabel,
                  { color: t.primarySoftText, fontFamily: BrioFonts.sans },
                ]}>
                Avg Score
              </Text>
            </View>
          </View>

          {/* Per-Leg Tactile Breakdown Rows with 3D Domain Mini-Icons & Scores */}
          {isUnified && summary.outcomes.length > 0 ? (
            <View style={styles.breakdownSection}>
              <Pressable
                onPress={() => setBreakdownExpanded((prev) => !prev)}
                testID={`${testID}-breakdown-toggle`}
                accessibilityRole="button"
                accessibilityState={{ expanded: breakdownExpanded }}
                accessibilityLabel={`Leg breakdown, ${summary.outcomes.length} legs`}
                style={({ pressed }) => [
                  styles.breakdownToggle,
                  {
                    backgroundColor: pressed ? t.track : t.surfaceAlt,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
                ]}>
                <View style={styles.breakdownToggleLeft}>
                  <View style={styles.miniPreviewStack}>
                    {summary.outcomes.slice(0, 4).map((outcome) => {
                      const domainTone =
                        resolveGameDomain?.(outcome.gameId)?.tone ?? 'memory';
                      const world = getBrioWorldByKey(domainTone);
                      return (
                        <Image
                          key={`${outcome.position}-${outcome.gameId}`}
                          source={world.art}
                          style={[
                            styles.miniPreviewIcon,
                            { borderColor: t.surface },
                          ]}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      );
                    })}
                  </View>
                  <Text
                    style={[
                      styles.breakdownLabel,
                      { color: t.ink, fontFamily: BrioFonts.sans },
                    ]}>
                    Leg breakdown ({summary.completedGames}/{summary.totalGames})
                  </Text>
                </View>
                {breakdownExpanded ? (
                  <ChevronDown size={17} color={t.inkSecondary} strokeWidth={2.4} />
                ) : (
                  <ChevronRight size={17} color={t.inkSecondary} strokeWidth={2.4} />
                )}
              </Pressable>

              {breakdownExpanded ? (
                <View testID={`${testID}-outcomes`} style={styles.outcomes}>
                  {summary.outcomes.map((outcome) => {
                    const name = resolveGameName?.(outcome.gameId) ?? outcome.gameId;
                    const domain = resolveGameDomain?.(outcome.gameId) ?? null;
                    const domainKey: DomainName = domain?.tone ?? 'memory';
                    const world = getBrioWorldByKey(domainKey);
                    const swatch = t.domains[domainKey];
                    const detail = outcome.skipped
                      ? 'Skipped'
                      : outcome.session
                        ? `${Math.round(outcome.session.normalizedResult * 100)}% · +${outcome.session.xp} XP`
                        : 'Unplayed';

                    return (
                      <View
                        key={`${outcome.position}-${outcome.gameId}`}
                        testID={`${testID}-outcome-${outcome.gameId}`}
                        style={[
                          styles.outcomeRow,
                          {
                            backgroundColor: t.surfaceAlt,
                            borderColor: t.border,
                            borderBottomColor: t.cardLip,
                          },
                        ]}>
                        <View style={styles.outcomeIconWrap}>
                          <View
                            style={[
                              styles.domainMiniFrame,
                              {
                                backgroundColor: t.dark
                                  ? world.darkBg
                                  : world.pastelBg,
                                borderColor: swatch.softBorder,
                              },
                            ]}>
                            <Image
                              source={world.art}
                              style={styles.domainMiniArt}
                              resizeMode="cover"
                              accessibilityIgnoresInvertColors
                            />
                          </View>
                          {outcome.played ? (
                            <View
                              style={[
                                styles.statusDot,
                                {
                                  backgroundColor: t.mint,
                                  borderColor: t.surfaceAlt,
                                },
                              ]}>
                              <Check size={9} color="#FFFFFF" strokeWidth={3.4} />
                            </View>
                          ) : outcome.skipped ? (
                            <View
                              style={[
                                styles.statusDot,
                                {
                                  backgroundColor: t.coral,
                                  borderColor: t.surfaceAlt,
                                },
                              ]}>
                              <SkipForward size={8} color="#FFFFFF" strokeWidth={3} />
                            </View>
                          ) : null}
                        </View>

                        <View style={styles.outcomeLeft}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.outcomeName,
                              { color: t.ink, fontFamily: BrioFonts.sans },
                            ]}>
                            {name}
                          </Text>
                          {domain ? (
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.outcomeDomain,
                                {
                                  color: swatch.softText,
                                  fontFamily: BrioFonts.sans,
                                },
                              ]}>
                              {domain.label}
                            </Text>
                          ) : null}
                        </View>

                        <View
                          style={[
                            styles.outcomeScorePill,
                            {
                              backgroundColor: outcome.skipped
                                ? t.coralSoft
                                : outcome.session
                                  ? t.mintSoft
                                  : t.track,
                              borderColor: outcome.skipped
                                ? hexAlpha(t.coral, 0.28)
                                : outcome.session
                                  ? hexAlpha(t.mint, 0.3)
                                  : t.border,
                            },
                          ]}>
                          <Text
                            testID={`${testID}-outcome-result-${outcome.gameId}`}
                            style={[
                              styles.outcomeDetail,
                              {
                                color: outcome.skipped
                                  ? t.coralText
                                  : outcome.session
                                    ? t.mintText
                                    : t.inkMuted,
                                fontFamily: BrioFonts.mono,
                              },
                            ]}>
                            {detail}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : resolveGameName && playedOutcomes.length > 0 ? (
            <View testID={`${testID}-outcomes`} style={styles.outcomes}>
              {playedOutcomes.map(({ gameId, session }) => {
                const name = resolveGameName(gameId) ?? gameId;
                const domain = resolveGameDomain?.(gameId) ?? null;
                const domainKey: DomainName = domain?.tone ?? 'memory';
                const world = getBrioWorldByKey(domainKey);
                const swatch = t.domains[domainKey];
                return (
                  <View
                    key={gameId}
                    testID={`${testID}-outcome-${gameId}`}
                    style={[
                      styles.outcomeRow,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                        borderBottomColor: t.cardLip,
                      },
                    ]}>
                    <View
                      style={[
                        styles.domainMiniFrame,
                        {
                          backgroundColor: t.dark ? world.darkBg : world.pastelBg,
                          borderColor: swatch.softBorder,
                        },
                      ]}>
                      <Image
                        source={world.art}
                        style={styles.domainMiniArt}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.outcomeName,
                        styles.compactOutcomeName,
                        { color: t.ink, fontFamily: BrioFonts.sans },
                      ]}>
                      {name}
                    </Text>
                    <View
                      style={[
                        styles.outcomeScorePill,
                        {
                          backgroundColor: t.mintSoft,
                          borderColor: hexAlpha(t.mint, 0.28),
                        },
                      ]}>
                      <Text
                        testID={`${testID}-outcome-result-${gameId}`}
                        style={[
                          styles.outcomeDetail,
                          { color: t.mintText, fontFamily: BrioFonts.mono },
                        ]}>
                        {`${Math.round(session.normalizedResult * 100)}% · +${session.xp} XP`}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          {onDone ? (
            <View style={styles.doneRow}>
              <TactileButton
                testID="workout-summary-done"
                label="Back to Today"
                tone="mint"
                rightIcon={
                  <ArrowRight size={19} color="#FFFFFF" strokeWidth={2.6} />
                }
                onPress={onDone}
              />
            </View>
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  unifiedHero: {
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 22,
    gap: 10,
    borderBottomWidth: 1,
  },
  workoutTag: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  workoutTagText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  chestStage: {
    width: 156,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
    position: 'relative',
  },
  chestFrame: {
    width: 132,
    height: 132,
    borderRadius: 32,
    borderWidth: 2,
    borderBottomWidth: 5,
    overflow: 'hidden',
  },
  chestImage: {
    width: '100%',
    height: '100%',
  },
  unifiedHeadline: {
    fontSize: 30,
    lineHeight: 35,
    fontWeight: '800',
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  heroBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  heroBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  heroBadgeMono: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  compactHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 8,
  },
  compactChestFrame: {
    width: 58,
    height: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    overflow: 'hidden',
  },
  compactChestImage: {
    width: '100%',
    height: '100%',
  },
  titleText: {
    flex: 1,
    gap: 2,
  },
  compactEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  compactHeadline: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
    gap: 16,
  },
  statGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    gap: 4,
  },
  statNumeral: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  breakdownSection: {
    gap: 10,
  },
  breakdownToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  breakdownToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  miniPreviewStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniPreviewIcon: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    marginRight: -6,
  },
  breakdownLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
    marginLeft: 8,
  },
  outcomes: {
    gap: 8,
  },
  outcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  outcomeIconWrap: {
    position: 'relative',
  },
  domainMiniFrame: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  domainMiniArt: {
    width: '100%',
    height: '100%',
  },
  statusDot: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outcomeLeft: {
    flex: 1,
    gap: 1,
  },
  outcomeName: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  compactOutcomeName: {
    flex: 1,
  },
  outcomeDomain: {
    fontSize: 12,
    fontWeight: '600',
  },
  outcomeScorePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  outcomeDetail: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  doneRow: {
    marginTop: 4,
  },
});
