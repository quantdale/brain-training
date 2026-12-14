/**
 * WorkoutCompletionCard — PRISM Ritual Complete ceremony.
 *
 * Floating `PRISM_HERO_ART.apexRelic` inside a golden-prismatic AuraHalo with
 * radial ParticleBurst, Instrument Serif "Ritual Complete" headline, live
 * streak pill, open-style monumental tabular stats (Games, XP, Coins, Avg %),
 * clean hairline per-leg summary rows, and a LuminousButton "Return to Today".
 * Preserves all props, celebration guard semantics, and testIDs.
 */
import { ArrowRight, ChevronDown, ChevronRight, Flame } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { performanceBand } from '@/components/shell';
import { ThemedText } from '@/components/themed-text';
import { ProgressBar } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, type DomainName } from '@/constants/theme';
import { PRISM_HERO_ART } from '@/prism/artwork';
import { AuraHalo, LevitatingFloat, ParticleBurst } from '@/prism/juice';
import { LuminousButton, QuietLabel, SerifHeading } from '@/prism/primitives';
import { PrismFonts, usePrismTheme } from '@/prism/theme';
import { celebrateReward } from '@/rewards/celebration';
import { liveAudioHaptics } from '@/sdk';
import { parseInstanceKey } from '@/workout/metadata';
import type { WorkoutCompletionSummary } from '@/workout/summary';
import { getWorkoutTemplate } from '@/workout/templates';
import { formatDurationMs } from './format';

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
  /** Total coins earned during this workout (unified summary). */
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
  const p = usePrismTheme();
  const isUnified = mode === 'unified';
  const [breakdownExpanded, setBreakdownExpanded] = useState(false);
  // Performance band over matched sessions; null average (no matched
  // session records) degrades to the neutral "Session complete" band.
  const band = performanceBand(summary.avgNormalized ?? -1);
  const parsed = parseInstanceKey(summary.key);
  const workoutName =
    (parsed.templateId ? getWorkoutTemplate(parsed.templateId)?.name : null) ??
    "Today's Ritual";
  const playedOutcomes = summary.outcomes.flatMap((outcome) =>
    outcome.played && outcome.session
      ? [{ gameId: outcome.gameId, session: outcome.session }]
      : [],
  );
  const avgPercent =
    summary.avgNormalized !== null
      ? `${Math.round(summary.avgNormalized * 100)}%`
      : '—';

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
        title: 'Ritual complete!',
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
            backgroundColor: isUnified ? '#000000' : p.surface,
            borderColor: isUnified
              ? p.dark
                ? 'transparent'
                : 'rgba(12, 13, 17, 0.08)'
              : p.hairline,
            borderWidth: isUnified && p.dark ? 0 : 1,
          },
        ]}>
        {isUnified ? (
          <View style={styles.unifiedHero}>
            <ParticleBurst trigger={burstTick} color="#F5C953" radius={142} />

            <QuietLabel color="rgba(247, 248, 250, 0.56)" size={11}>
              {workoutName}
            </QuietLabel>

            <View style={styles.relicStage}>
              <AuraHalo
                color="#F5C953"
                secondaryColor="#A5B4FC"
                size={270}
                intensity={0.46}
                style={StyleSheet.absoluteFill}
              />
              <LevitatingFloat amplitude={6} duration={3600}>
                <Image
                  source={PRISM_HERO_ART.apexRelic}
                  style={styles.relicImage}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                  testID={`${testID}-emblem`}
                />
              </LevitatingFloat>
            </View>

            <SerifHeading size={40} color="#F7F8FA" align="center">
              <Text testID={`${testID}-headline`}>Ritual Complete</Text>
            </SerifHeading>

            {streakDays !== null && streakDays !== undefined && streakDays > 0 ? (
              <View
                testID={`${testID}-streak`}
                style={[
                  styles.streakPill,
                  {
                    backgroundColor: 'rgba(251, 191, 36, 0.14)',
                    borderColor: 'rgba(251, 191, 36, 0.34)',
                  },
                ]}>
                <Flame size={14} color="#FBBF24" strokeWidth={2.3} />
                <Text
                  style={[
                    styles.streakText,
                    { color: '#F7F8FA', fontFamily: PrismFonts.mono },
                  ]}>
                  {streakDays}-day streak
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.compactHero}>
            <View style={styles.compactRelicStage}>
              <AuraHalo
                color="#F5C953"
                secondaryColor="#A5B4FC"
                size={88}
                intensity={0.4}
                style={StyleSheet.absoluteFill}
              />
              <Image
                source={PRISM_HERO_ART.apexRelic}
                style={styles.compactRelicImage}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
            </View>
            <View style={styles.titleText}>
              <QuietLabel color={p.inkMuted} size={10}>
                {workoutName}
              </QuietLabel>
              <SerifHeading size={26} color={p.ink}>
                Ritual Complete
              </SerifHeading>
            </View>
          </View>
        )}

        <View style={styles.body}>
          <ThemedText
            type="bodySmall"
            themeColor={band.tone}
            testID={`${testID}-band`}
            style={[
              styles.bandLabel,
              isUnified ? styles.centeredText : undefined,
              isUnified ? { color: 'rgba(247, 248, 250, 0.7)' } : null,
            ]}>
            {band.label}
            {summary.avgNormalized !== null
              ? ` · ${Math.round(summary.avgNormalized * 100)}% avg`
              : ''}
          </ThemedText>

          <ProgressBar
            value={summary.completionRatio}
            height={4}
            tone="success"
            trackColor={
              isUnified
                ? 'rgba(255, 255, 255, 0.14)'
                : p.dark
                  ? 'rgba(255, 255, 255, 0.12)'
                  : 'rgba(12, 13, 17, 0.08)'
            }
            accessibilityLabel={`Workout progress, ${summary.completedGames} of ${summary.totalGames} games`}
            testID={`${testID}-bar`}
          />

          {/* Open-style Monumental Stats Strip */}
          <View
            style={[
              styles.statStrip,
              {
                borderTopColor: isUnified ? 'rgba(255, 255, 255, 0.1)' : p.hairline,
                borderBottomColor: isUnified ? 'rgba(255, 255, 255, 0.1)' : p.hairline,
              },
            ]}
            testID={`${testID}-stats`}>
            <View style={styles.statColumn}>
              <Text
                style={[
                  styles.statNumeral,
                  {
                    color: isUnified ? '#F7F8FA' : p.ink,
                    fontFamily: PrismFonts.mono,
                  },
                ]}>
                {summary.completedGames}/{summary.totalGames}
              </Text>
              <QuietLabel
                color={isUnified ? 'rgba(247, 248, 250, 0.5)' : p.inkMuted}
                size={10}>
                Games
              </QuietLabel>
            </View>

            <View
              style={[
                styles.statDivider,
                { backgroundColor: isUnified ? 'rgba(255, 255, 255, 0.1)' : p.hairline },
              ]}
            />

            <View style={styles.statColumn}>
              <Text
                style={[
                  styles.statNumeral,
                  {
                    color: isUnified ? '#34D399' : p.emerald,
                    fontFamily: PrismFonts.mono,
                  },
                ]}>
                +{summary.totalXp}
              </Text>
              <QuietLabel
                color={isUnified ? 'rgba(247, 248, 250, 0.5)' : p.inkMuted}
                size={10}>
                XP
              </QuietLabel>
            </View>

            <View
              style={[
                styles.statDivider,
                { backgroundColor: isUnified ? 'rgba(255, 255, 255, 0.1)' : p.hairline },
              ]}
            />

            {isUnified && totalCoins !== undefined ? (
              <View testID={`${testID}-coins`} style={styles.statColumn}>
                <Text
                  style={[
                    styles.statNumeral,
                    { color: '#FBBF24', fontFamily: PrismFonts.mono },
                  ]}>
                  +{totalCoins}
                </Text>
                <QuietLabel color="rgba(247, 248, 250, 0.5)" size={10}>
                  Coins
                </QuietLabel>
              </View>
            ) : (
              <View style={styles.statColumn}>
                <Text
                  style={[
                    styles.statNumeral,
                    {
                      color: isUnified ? '#F7F8FA' : p.ink,
                      fontFamily: PrismFonts.mono,
                    },
                  ]}>
                  {formatDurationMs(summary.totalDurationMs)}
                </Text>
                <QuietLabel
                  color={isUnified ? 'rgba(247, 248, 250, 0.5)' : p.inkMuted}
                  size={10}>
                  Time
                </QuietLabel>
              </View>
            )}

            {isUnified ? (
              <>
                <View
                  style={[
                    styles.statDivider,
                    { backgroundColor: 'rgba(255, 255, 255, 0.1)' },
                  ]}
                />
                <View style={styles.statColumn}>
                  <Text
                    style={[
                      styles.statNumeral,
                      { color: '#F7F8FA', fontFamily: PrismFonts.mono },
                    ]}>
                    {avgPercent}
                  </Text>
                  <QuietLabel color="rgba(247, 248, 250, 0.5)" size={10}>
                    Avg
                  </QuietLabel>
                </View>
              </>
            ) : null}
          </View>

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
                    backgroundColor: pressed
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'rgba(255, 255, 255, 0.04)',
                    borderColor: 'rgba(255, 255, 255, 0.1)',
                  },
                ]}>
                <Text
                  style={[
                    styles.breakdownLabel,
                    { color: '#F7F8FA', fontFamily: PrismFonts.sans },
                  ]}>
                  Session breakdown ({summary.completedGames}/{summary.totalGames})
                </Text>
                {breakdownExpanded ? (
                  <ChevronDown size={16} color="rgba(247, 248, 250, 0.65)" strokeWidth={2} />
                ) : (
                  <ChevronRight size={16} color="rgba(247, 248, 250, 0.65)" strokeWidth={2} />
                )}
              </Pressable>

              {breakdownExpanded ? (
                <View testID={`${testID}-outcomes`} style={styles.outcomes}>
                  {summary.outcomes.map((outcome, idx) => {
                    const name = resolveGameName?.(outcome.gameId) ?? outcome.gameId;
                    const domain = resolveGameDomain?.(outcome.gameId) ?? null;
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
                          idx < summary.outcomes.length - 1
                            ? {
                                borderBottomWidth: StyleSheet.hairlineWidth,
                                borderBottomColor: 'rgba(255, 255, 255, 0.1)',
                              }
                            : null,
                        ]}>
                        <View style={styles.outcomeLeft}>
                          <Text
                            style={[
                              styles.outcomeName,
                              { color: '#F7F8FA', fontFamily: PrismFonts.sans },
                            ]}>
                            {name}
                          </Text>
                          {domain ? (
                            <Text
                              style={[
                                styles.outcomeDomain,
                                {
                                  color: 'rgba(247, 248, 250, 0.5)',
                                  fontFamily: PrismFonts.sans,
                                },
                              ]}>
                              {domain.label}
                            </Text>
                          ) : null}
                        </View>
                        <Text
                          testID={`${testID}-outcome-result-${outcome.gameId}`}
                          style={[
                            styles.outcomeDetail,
                            {
                              color: outcome.skipped
                                ? 'rgba(247, 248, 250, 0.45)'
                                : '#34D399',
                              fontFamily: PrismFonts.mono,
                            },
                          ]}>
                          {detail}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : resolveGameName && playedOutcomes.length > 0 ? (
            <View testID={`${testID}-outcomes`} style={styles.compactOutcomes}>
              {playedOutcomes.map(({ gameId, session }, idx) => {
                const name = resolveGameName(gameId) ?? gameId;
                return (
                  <View
                    key={gameId}
                    testID={`${testID}-outcome-${gameId}`}
                    style={[
                      styles.outcomeRow,
                      idx < playedOutcomes.length - 1
                        ? {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: p.hairline,
                          }
                        : null,
                    ]}>
                    <Text
                      style={[
                        styles.outcomeName,
                        { color: p.ink, fontFamily: PrismFonts.sans },
                      ]}>
                      {name}
                    </Text>
                    <Text
                      testID={`${testID}-outcome-result-${gameId}`}
                      style={[
                        styles.outcomeDetail,
                        { color: p.emerald, fontFamily: PrismFonts.mono },
                      ]}>
                      {`${Math.round(session.normalizedResult * 100)}% · +${session.xp} XP`}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}

          {onDone ? (
            <View style={styles.doneRow}>
              <LuminousButton
                testID="workout-summary-done"
                label="Return to Today"
                variant={isUnified ? 'accent' : 'luminous'}
                accentColor={isUnified ? '#FFFFFF' : undefined}
                trailing={
                  <ArrowRight
                    size={18}
                    color={isUnified ? '#050608' : p.ctaInk}
                    strokeWidth={2.2}
                  />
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
    borderRadius: 32,
    overflow: 'hidden',
  },
  unifiedHero: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 14,
    gap: 10,
  },
  relicStage: {
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  relicImage: {
    width: 186,
    height: 186,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 4,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  compactHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  compactRelicStage: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: '#050608',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  compactRelicImage: {
    width: 52,
    height: 52,
  },
  titleText: {
    flex: 1,
    gap: 2,
  },
  body: {
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 16,
  },
  bandLabel: {
    fontWeight: '600',
  },
  centeredText: {
    textAlign: 'center',
  },
  statStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  statColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  statNumeral: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  breakdownSection: {
    gap: 8,
  },
  breakdownToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  breakdownLabel: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  outcomes: {
    paddingHorizontal: 6,
  },
  compactOutcomes: {
    paddingHorizontal: 2,
  },
  outcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
  },
  outcomeLeft: {
    flex: 1,
    gap: 2,
  },
  outcomeName: {
    fontSize: 14,
    fontWeight: '600',
  },
  outcomeDomain: {
    fontSize: 12,
    fontWeight: '500',
  },
  outcomeDetail: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  doneRow: {
    marginTop: 6,
  },
});
