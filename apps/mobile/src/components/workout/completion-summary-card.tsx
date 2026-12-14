/**
 * WorkoutCompletionCard — CORTEX Expedition Complete summary.
 *
 * Replaces the legacy flat clipart emblem with the bespoke Nano Banana
 * `CORTEX_HERO_ART.workoutVictory` framed inside a nocturnal observatory
 * medallion, oversized editorial "Expedition Complete" headline, live streak
 * flame badge, crisp stat triptych, and sleek collapsible leg breakdown.
 * All existing props, celebration semantics, and testIDs are preserved.
 */
import { ChevronDown, ChevronRight, Flame } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { performanceBand } from '@/components/shell';
import { ThemedText } from '@/components/themed-text';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { AppIcon, Badge, ListRow, ProgressBar } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, Radii, Spacing, type DomainName } from '@/constants/theme';
import { CORTEX_HERO_ART } from '@/reboot/artwork';
import { DisplayHead, LiveSparkPulse, MonoLabel, TactileKey } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { liveAudioHaptics } from '@/sdk';
import { Fonts } from '@/theme/tokens';
import { parseInstanceKey } from '@/workout/metadata';
import type { WorkoutCompletionSummary } from '@/workout/summary';
import { getWorkoutTemplate } from '@/workout/templates';
import { celebrateReward } from '@/rewards/celebration';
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
  const theme = useTheme();
  const p = useCortexTheme();
  const isUnified = mode === 'unified';
  const [breakdownExpanded, setBreakdownExpanded] = useState(false);
  // Performance band over matched sessions; null average (no matched
  // session records) degrades to the neutral "Session complete" band.
  const band = performanceBand(summary.avgNormalized ?? -1);
  const parsed = parseInstanceKey(summary.key);
  const workoutName =
    (parsed.templateId ? getWorkoutTemplate(parsed.templateId)?.name : null) ??
    "Today's Workout";
  const playedOutcomes = summary.outcomes.flatMap((outcome) =>
    outcome.played && outcome.session
      ? [{ gameId: outcome.gameId, session: outcome.session }]
      : [],
  );

  // ---- Campaign 023 celebration (once per workout instance key).
  const prefersReducedMotion = usePrefersReducedMotion();
  const entrance = useMemo(() => new Animated.Value(0), []);
  const firedRef = useRef(false);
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
        emoji: '🏆',
      });
    }
    if (prefersReducedMotion || !firstTime) {
      entrance.setValue(1);
      return;
    }
    return launchAnimation(
      Animated.timing(entrance, {
        toValue: 1,
        duration: Motion.entrance,
        easing: Easing.out(Easing.back(1.4)),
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
            backgroundColor: p.vellum,
            borderColor: p.rule,
          },
        ]}>
        {isUnified ? (
          <View
            style={[
              styles.unifiedHero,
              {
                backgroundColor: p.stage,
                borderBottomColor: p.stageBorder,
              },
            ]}>
            <View style={styles.heroPlateRow}>
              <LiveSparkPulse color={p.phosphor} size={6} />
              <MonoLabel color={p.phosphor} size={10}>
                {workoutName}
              </MonoLabel>
            </View>

            <View
              style={[
                styles.medallionRing,
                {
                  borderColor: p.brass,
                  backgroundColor: p.stageRaised,
                },
              ]}>
              <Image
                source={CORTEX_HERO_ART.workoutVictory}
                style={styles.medallionImage}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
                testID={`${testID}-emblem`}
              />
            </View>

            <DisplayHead
              size={32}
              color={p.stageInk}
              style={styles.centeredText}>
              <Text testID={`${testID}-headline`}>Expedition Complete</Text>
            </DisplayHead>

            {streakDays !== null && streakDays !== undefined && streakDays > 0 ? (
              <View
                testID={`${testID}-streak`}
                style={[
                  styles.streakPill,
                  {
                    backgroundColor: 'rgba(255, 138, 84, 0.16)',
                    borderColor: 'rgba(255, 138, 84, 0.4)',
                  },
                ]}>
                <Flame size={14} color={p.coral} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.streakText,
                    { color: p.stageInk, fontFamily: Fonts.mono },
                  ]}>
                  {streakDays} DAY STREAK
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View
            style={[
              styles.compactHero,
              {
                backgroundColor: p.stage,
                borderBottomColor: p.stageBorder,
              },
            ]}>
            <View
              style={[
                styles.compactMedallion,
                { borderColor: p.brass },
              ]}>
              <Image
                source={CORTEX_HERO_ART.workoutVictory}
                style={styles.medallionImage}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            </View>
            <View style={styles.titleText}>
              <MonoLabel color={p.phosphor} size={10}>
                {workoutName}
              </MonoLabel>
              <Text
                style={[
                  styles.compactHeadline,
                  { color: p.stageInk, fontFamily: Fonts.sans },
                ]}>
                Expedition Complete
              </Text>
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
            ]}>
            {band.label}
            {summary.avgNormalized !== null
              ? ` · ${Math.round(summary.avgNormalized * 100)}% avg`
              : ''}
          </ThemedText>

          <ProgressBar
            value={summary.completionRatio}
            tone="success"
            accessibilityLabel={`Workout progress, ${summary.completedGames} of ${summary.totalGames} games`}
            testID={`${testID}-bar`}
          />

          <View style={styles.triptych} testID={`${testID}-stats`}>
            <View
              style={[
                styles.statTile,
                { backgroundColor: p.field, borderColor: p.rule },
              ]}>
              <MonoLabel color={p.muted} size={9}>
                GAMES
              </MonoLabel>
              <Text
                style={[
                  styles.statNumeral,
                  { color: p.ink, fontFamily: Fonts.sans },
                ]}>
                {summary.completedGames}/{summary.totalGames}
              </Text>
            </View>

            <View
              style={[
                styles.statTile,
                { backgroundColor: p.field, borderColor: p.rule },
              ]}>
              <MonoLabel color={p.muted} size={9}>
                XP
              </MonoLabel>
              <Text
                style={[
                  styles.statNumeral,
                  { color: p.emerald, fontFamily: Fonts.sans },
                ]}>
                +{summary.totalXp}
              </Text>
            </View>

            {isUnified && totalCoins !== undefined ? (
              <View
                testID={`${testID}-coins`}
                style={[
                  styles.statTile,
                  { backgroundColor: p.field, borderColor: p.rule },
                ]}>
                <MonoLabel color={p.muted} size={9}>
                  COINS
                </MonoLabel>
                <Text
                  style={[
                    styles.statNumeral,
                    { color: p.brass, fontFamily: Fonts.sans },
                  ]}>
                  +{totalCoins}
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.statTile,
                  { backgroundColor: p.field, borderColor: p.rule },
                ]}>
                <MonoLabel color={p.muted} size={9}>
                  TIME
                </MonoLabel>
                <Text
                  style={[
                    styles.statNumeral,
                    { color: p.ink, fontFamily: Fonts.sans },
                  ]}>
                  {formatDurationMs(summary.totalDurationMs)}
                </Text>
              </View>
            )}
          </View>

          {isUnified && summary.outcomes.length > 0 ? (
            <View style={styles.breakdownSection}>
              <Pressable
                onPress={() => setBreakdownExpanded((prev) => !prev)}
                testID={`${testID}-breakdown-toggle`}
                accessibilityRole="button"
                accessibilityState={{ expanded: breakdownExpanded }}
                accessibilityLabel={`Leg breakdown, ${summary.outcomes.length} legs`}
                style={[
                  styles.breakdownToggle,
                  {
                    backgroundColor: p.field,
                    borderColor: p.rule,
                  },
                ]}>
                <MonoLabel color={p.ink} size={10}>
                  LEG BREAKDOWN ({summary.completedGames}/{summary.totalGames})
                </MonoLabel>
                {breakdownExpanded ? (
                  <ChevronDown size={16} color={p.inkSecondary} strokeWidth={2.2} />
                ) : (
                  <ChevronRight size={16} color={p.inkSecondary} strokeWidth={2.2} />
                )}
              </Pressable>

              {breakdownExpanded ? (
                <View testID={`${testID}-outcomes`} style={styles.outcomes}>
                  {summary.outcomes.map((outcome) => {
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
                          styles.unifiedOutcomeRow,
                          {
                            backgroundColor: p.vellum,
                            borderColor: p.rule,
                          },
                        ]}>
                        <View style={styles.unifiedOutcomeLeft}>
                          <Text
                            style={[
                              styles.outcomeName,
                              { color: p.ink, fontFamily: Fonts.sans },
                            ]}>
                            {name}
                          </Text>
                          {domain ? (
                            <Badge
                              label={domain.label}
                              tone={domain.tone ?? 'accent'}
                              size="sm"
                            />
                          ) : null}
                        </View>
                        <Text
                          testID={`${testID}-outcome-result-${outcome.gameId}`}
                          style={[
                            styles.outcomeDetail,
                            {
                              color: outcome.skipped ? p.muted : p.emerald,
                              fontFamily: Fonts.mono,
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
            <View testID={`${testID}-outcomes`} style={styles.outcomes}>
              {playedOutcomes.map(({ gameId, session }) => {
                const name = resolveGameName(gameId) ?? gameId;
                return (
                  <ListRow
                    key={gameId}
                    testID={`${testID}-outcome-${gameId}`}
                    title={name}
                    meta={`${Math.round(session.normalizedResult * 100)}% · +${session.xp} XP`}
                    metaTestID={`${testID}-outcome-result-${gameId}`}
                    icon={<AppIcon name="sparkles" size={12} color={theme.successSoftText} />}
                    tone="successSoft"
                  />
                );
              })}
            </View>
          ) : null}

          {onDone ? (
            <View style={styles.doneRow}>
              <TactileKey
                testID="workout-summary-done"
                label="Done"
                trailing="→"
                variant="primary"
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
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  unifiedHero: {
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 22,
    borderBottomWidth: 1,
    gap: 12,
  },
  heroPlateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  medallionRing: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 2.5,
    padding: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionImage: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
  compactHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  compactMedallion: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    padding: 2,
    overflow: 'hidden',
  },
  compactHeadline: {
    fontSize: 21,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  titleText: {
    flex: 1,
    gap: 4,
  },
  body: {
    padding: 20,
    gap: 14,
  },
  bandLabel: {
    fontWeight: '600',
  },
  centeredText: {
    textAlign: 'center',
  },
  triptych: {
    flexDirection: 'row',
    gap: 10,
  },
  statTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 4,
  },
  statNumeral: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  breakdownSection: {
    gap: 8,
    marginTop: 2,
  },
  breakdownToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radii.medium,
    borderWidth: 1,
  },
  unifiedOutcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radii.medium,
    borderWidth: 1,
  },
  unifiedOutcomeLeft: {
    flex: 1,
    gap: 4,
    alignItems: 'flex-start',
  },
  outcomeName: {
    fontSize: 14,
    fontWeight: '700',
  },
  outcomeDetail: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  outcomes: {
    gap: 8,
    marginTop: 4,
  },
  doneRow: {
    marginTop: 6,
  },
});
