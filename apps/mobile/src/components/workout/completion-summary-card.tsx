/**
 * WorkoutCompletionCard — post-workout summary (campaign 010 / W24, extended
 * campaign 012 / W07; campaign 023 celebration; campaign 026 identity).
 *
 * Presents a `WorkoutCompletionSummary` (Workout V2, `src/workout/summary.ts`)
 * after a workout finishes: the completion beat (mark + headline + band),
 * a kit `ProgressBar` meter, the meaningful metrics from constitution §16
 * (games, XP, play time) as equal `StatBlock` columns, and — when a game-name
 * resolver is injected — a per-game outcome feed of `ListRow`s straight from
 * the engine's `outcomes` list. Purely presentational: no clock, db or
 * registry access; unknown game ids degrade to their raw id.
 *
 * Campaign 023: the card enters with a short bounded animation (skipped under
 * reduced motion) and celebrates exactly once per workout instance key
 * (canonical success feedback via the global sensory service). Campaign 026
 * replaces the emoji trophy with the code-native `Spark` mark and the legacy
 * shell `ProgressTrack` with the kit meter; all testIDs are unchanged.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';

import { performanceBand } from '@/components/shell';
import { ThemedText } from '@/components/themed-text';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { AppIcon, Badge, Button, Card, ListRow, ProgressBar, StatBlock } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, Radii, Spacing, type DomainName } from '@/constants/theme';
import { liveAudioHaptics } from '@/sdk';
import { parseInstanceKey } from '@/workout/metadata';
import type { WorkoutCompletionSummary } from '@/workout/summary';
import { getWorkoutTemplate } from '@/workout/templates';
import { celebrateReward } from '@/rewards/celebration';
import { formatDurationMs } from './format';

const WORKOUT_ASSEMBLY_EMBLEM = require('../../../assets/artwork/workout-assembly.png');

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
    // 061: launchAnimation stops the driver on unmount (fast Next-game
    // taps orphan it).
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
      <Card
        variant="raised"
        padding="lg"
        style={styles.card}
        testID={testID}
        accessibilityLiveRegion="polite">
        {isUnified ? (
          <View style={styles.unifiedHero}>
            <Image
              source={WORKOUT_ASSEMBLY_EMBLEM}
              style={styles.emblem}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
              testID={`${testID}-emblem`}
            />
            <ThemedText type="eyebrow" themeColor="textSecondary">
              {workoutName}
            </ThemedText>
            <ThemedText type="headline" testID={`${testID}-headline`}>
              Workout complete!
            </ThemedText>
            {streakDays !== null && streakDays !== undefined && streakDays > 0 ? (
              <Badge
                label={`${streakDays} day streak`}
                tone="streak"
                size="md"
                icon={<AppIcon name="streak" size={14} color={theme.streakSoftText} />}
                testID={`${testID}-streak`}
              />
            ) : null}
          </View>
        ) : (
          <View style={styles.titleRow}>
            <View style={[styles.mark, { backgroundColor: theme.xpSoft }]}>
              <AppIcon name="sparkles" size={20} color={theme.xpSoftText} />
            </View>
            <View style={styles.titleText}>
              <ThemedText type="eyebrow" themeColor="textSecondary">
                {workoutName}
              </ThemedText>
              <ThemedText type="headline">Workout complete!</ThemedText>
            </View>
          </View>
        )}
        <ThemedText
          type="bodySmall"
          themeColor={band.tone}
          testID={`${testID}-band`}
          style={isUnified ? styles.centeredText : undefined}>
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
        <View style={styles.metrics} testID={`${testID}-stats`}>
          <View style={styles.metric}>
            <StatBlock
              label="Games"
              value={`${summary.completedGames}/${summary.totalGames}`}
              metric="score"
              valueType="numeral"
            />
          </View>
          <View style={styles.metric}>
            <StatBlock
              label="XP"
              value={`+${summary.totalXp}`}
              metric="xp"
              valueType="numeral"
            />
          </View>
          {isUnified && totalCoins !== undefined ? (
            <View style={styles.metric} testID={`${testID}-coins`}>
              <StatBlock
                label="Coins"
                value={`+${totalCoins}`}
                metric="currency"
                valueType="numeral"
              />
            </View>
          ) : (
            <View style={styles.metric}>
              <StatBlock
                label="Time"
                value={formatDurationMs(summary.totalDurationMs)}
                metric="time"
                valueType="numeral"
              />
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
                  backgroundColor: theme.surfaceSunken,
                  borderColor: theme.border,
                },
              ]}>
              <ThemedText type="label" themeColor="text">
                Leg breakdown ({summary.completedGames}/{summary.totalGames})
              </ThemedText>
              <AppIcon
                name={breakdownExpanded ? 'expand' : 'chevron'}
                size={16}
                color={theme.textSecondary}
              />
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
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                        },
                      ]}>
                      <View style={styles.unifiedOutcomeLeft}>
                        <ThemedText type="label" themeColor="text">
                          {name}
                        </ThemedText>
                        {domain ? (
                          <Badge
                            label={domain.label}
                            tone={domain.tone ?? 'accent'}
                            size="sm"
                          />
                        ) : null}
                      </View>
                      <ThemedText
                        type="caption"
                        themeColor={outcome.skipped ? 'textMuted' : 'successText'}
                        testID={`${testID}-outcome-result-${outcome.gameId}`}
                        style={styles.tabular}>
                        {detail}
                      </ThemedText>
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
            <Button
              testID="workout-summary-done"
              label="Done"
              size="lg"
              onPress={onDone}
              accessibilityHint="Return to Today"
            />
          </View>
        ) : null}
      </Card>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
  },
  unifiedHero: {
    alignItems: 'center',
    gap: Spacing.oneHalf,
    paddingBottom: Spacing.one,
  },
  emblem: {
    width: 88,
    height: 88,
  },
  centeredText: {
    textAlign: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  // Reward mark tile: code-native Spark on the XP soft fill (no image asset).
  mark: {
    width: 40,
    height: 40,
    borderRadius: Spacing.five,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: {
    flex: 1,
    gap: Spacing.half,
  },
  metrics: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    gap: Spacing.three,
    marginTop: Spacing.half,
  },
  metric: {
    flex: 1,
  },
  breakdownSection: {
    gap: Spacing.oneHalf,
    marginTop: Spacing.one,
  },
  breakdownToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.twoHalf,
    paddingVertical: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  unifiedOutcomeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.twoHalf,
    paddingVertical: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  unifiedOutcomeLeft: {
    flex: 1,
    gap: Spacing.half,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  outcomes: {
    gap: Spacing.one,
    marginTop: Spacing.half,
  },
  doneRow: {
    marginTop: Spacing.two,
  },
});
