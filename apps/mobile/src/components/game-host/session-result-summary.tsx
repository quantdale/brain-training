/**
 * `<SessionResultSummary>` — shared session outcome summary (change 083, task 1.5).
 *
 * Unifies the duplicated score/accuracy/XP/rating-delta/personal-best
 * presentation between `<GameResults>` (`src/components/game-host/results.tsx`)
 * and `/results` (`src/app/results.tsx`). Both surfaces keep their distinct
 * outer chrome and action slots while sharing one Atelier visual contract.
 */
import type { ReactNode } from 'react';
import {
  Animated,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { GameWorldArt } from '@/components/discovery/game-identity';
import { ThemedText } from '@/components/themed-text';
import {
  AnimatedNumber,
  AppIcon,
  Badge,
  Card,
  Confetti,
  Report,
  ReportRow,
} from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GameDefinition } from '@/sdk';

export interface SessionResultMetric {
  readonly label: string;
  readonly value: string;
  readonly testID?: string;
  readonly valueTestID?: string;
}

export interface SessionResultRatingDelta {
  readonly domain: string;
  readonly delta: number;
  readonly ratingAfter: number;
  readonly testID?: string;
}

export interface SessionResultReward {
  readonly xp?: number;
  readonly coins?: number;
  readonly caption?: string;
  /** Optional tone for the reward card border/surface. */
  readonly tone?: 'neutral' | 'success';
  /** Optional animated wrapper style (used by GameResults entrance). */
  readonly animatedStyle?: StyleProp<ViewStyle>;
  /** Optional confetti burst rendered with the reward card. */
  readonly celebrate?: boolean;
  readonly confettiSeed?: string;
  readonly confettiCount?: number;
}

export interface SessionResultSummaryTestIds {
  readonly container?: string;
  readonly world?: string;
  readonly gameName?: string;
  readonly headline?: string;
  readonly ring?: string;
  readonly score?: string;
  readonly personalBest?: string;
  readonly timestamp?: string;
  readonly reward?: string;
  readonly xp?: string;
  readonly coins?: string;
  readonly rating?: string;
}

export interface SessionResultSummaryProps {
  readonly game?: GameDefinition;
  /** Optional player-facing game name shown above the headline. */
  readonly gameName?: string;
  /** Primary outcome headline (e.g. "Strong run", "Session complete"). */
  readonly headline: string;
  /** Normalized session outcome (0..1); renders animated percentage when finite. */
  readonly normalizedResult?: number;
  /** True when the session earned a qualifying personal best. */
  readonly isPersonalBest?: boolean;
  /** True when the hero card should render a bounded confetti celebration. */
  readonly celebrate?: boolean;
  readonly confettiSeed?: string;
  readonly confettiCount?: number;
  /** Optional relative-day timestamp line (e.g. "Played Today"). */
  readonly timestampLabel?: string;
  /** Optional extra badges (retired notice, forced-session badge, game notice). */
  readonly badges?: ReactNode;
  /** Optional reward block (XP and/or coins). */
  readonly reward?: SessionResultReward | null;
  /** Optional content rendered between the hero/reward and metrics (e.g. CTAs). */
  readonly between?: ReactNode;
  /** Optional structured metric rows (Score, Accuracy, Time, Difficulty). */
  readonly metrics?: readonly SessionResultMetric[];
  readonly metricsTitle?: string;
  /** Optional domain rating movements. */
  readonly ratingDeltas?: readonly SessionResultRatingDelta[];
  /** When true and `ratingDeltas` is empty, renders the quiet empty-rating row. */
  readonly showEmptyRatingNotice?: boolean;
  readonly testIDs?: SessionResultSummaryTestIds;
}

/**
 * Shared reward card for XP and coin deltas. Exported so `<GameResults>` can
 * also mount it at its exact persistence-gated slot when needed.
 */
export function SessionResultRewardCard({
  reward,
  testID,
  xpTestID,
  coinsTestID,
}: {
  readonly reward: SessionResultReward;
  readonly testID?: string;
  readonly xpTestID?: string;
  readonly coinsTestID?: string;
}) {
  const theme = useTheme();
  const xp = reward.xp ?? 0;
  const coins = reward.coins ?? 0;
  const tone = reward.tone === 'success' ? 'successSoft' : undefined;
  const caption = reward.caption ?? 'Saved on this device';

  const card = (
    <Card
      variant="outlined"
      tone={tone}
      testID={testID}
      accessibilityLiveRegion="polite">
      {reward.celebrate && reward.confettiSeed ? (
        <Confetti
          seed={reward.confettiSeed}
          count={reward.confettiCount ?? 14}
          height={180}
        />
      ) : null}
      <ThemedText
        type="eyebrow"
        themeColor={tone ? 'successSoftText' : 'textMuted'}>
        Reward
      </ThemedText>
      <View style={styles.rewardRow}>
        {xp > 0 || coins === 0 ? (
          <View style={styles.rewardMetric}>
            <AppIcon
              name="sparkles"
              size={16}
              color={tone ? theme.successSoftText : theme.xpText}
            />
            <AnimatedNumber
              value={xp}
              format={(n) => `+${Math.round(n)} XP`}
              type="numeral"
              themeColor={tone ? 'successSoftText' : 'xpText'}
              testID={xpTestID}
            />
          </View>
        ) : null}
        {coins > 0 ? (
          <View style={styles.rewardMetric}>
            <AppIcon
              name="coins"
              size={16}
              color={tone ? theme.successSoftText : theme.currencyText}
            />
            <AnimatedNumber
              value={coins}
              format={(n) => `+${Math.round(n)} coin${Math.round(n) === 1 ? '' : 's'}`}
              type="numeral"
              themeColor={tone ? 'successSoftText' : 'currencyText'}
              testID={coinsTestID}
            />
          </View>
        ) : null}
        <ThemedText
          type="caption"
          themeColor={tone ? 'successSoftText' : 'textMuted'}>
          {caption}
        </ThemedText>
      </View>
    </Card>
  );

  if (reward.animatedStyle) {
    return <Animated.View style={reward.animatedStyle}>{card}</Animated.View>;
  }
  return card;
}

export function SessionResultSummary({
  game,
  gameName,
  headline,
  normalizedResult,
  isPersonalBest = false,
  celebrate = false,
  confettiSeed,
  confettiCount = 16,
  timestampLabel,
  badges,
  reward,
  between,
  metrics,
  metricsTitle = 'Session details',
  ratingDeltas,
  showEmptyRatingNotice = false,
  testIDs,
}: SessionResultSummaryProps) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const showArtwork = width >= 360 && fontScale < 1.5;
  const hasScore =
    normalizedResult !== undefined && Number.isFinite(normalizedResult);
  const scorePercent = hasScore ? Math.round(normalizedResult * 100) : 0;

  return (
    <View style={styles.root}>
      <Card
        variant="outlined"
        testID={testIDs?.container}
        accessibilityLiveRegion="polite">
        {celebrate && confettiSeed ? (
          <Confetti seed={confettiSeed} count={confettiCount} height={180} />
        ) : null}
        <View style={styles.summaryRow}>
          {game && showArtwork ? (
            <View style={styles.summaryArt}>
              <GameWorldArt
                game={game}
                size="thumbnail"
                testID={testIDs?.world}
              />
            </View>
          ) : null}
          <View style={styles.scoreMeta}>
            {gameName ? (
              <ThemedText
                type="bodySmall"
                themeColor="textSecondary"
                testID={testIDs?.gameName}>
                {gameName}
              </ThemedText>
            ) : null}
            <ThemedText type="resultHeadline" testID={testIDs?.headline}>
              {headline}
            </ThemedText>
            {hasScore ? (
              <View testID={testIDs?.ring}>
                <AnimatedNumber
                  value={scorePercent}
                  format={(n) => `${Math.round(n)}%`}
                  type="numeral"
                  testID={testIDs?.score}
                />
                <ThemedText type="caption" themeColor="textSecondary">
                  Session performance
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
        {isPersonalBest ? (
          <Badge
            label="New personal best"
            tone="streak"
            icon={
              <AppIcon name="sparkles" size={14} color={theme.streakSoftText} />
            }
            testID={testIDs?.personalBest}
          />
        ) : null}
        {badges}
        {timestampLabel ? (
          <ThemedText
            type="caption"
            themeColor="textSecondary"
            testID={testIDs?.timestamp}>
            {timestampLabel}
          </ThemedText>
        ) : null}
      </Card>

      {reward ? (
        <SessionResultRewardCard
          reward={reward}
          testID={testIDs?.reward}
          xpTestID={testIDs?.xp}
          coinsTestID={testIDs?.coins}
        />
      ) : null}

      {between}

      {metrics && metrics.length > 0 ? (
        <Report title={metricsTitle}>
          {metrics.map((metric, index) => (
            <ReportRow
              key={metric.label}
              label={metric.label}
              value={metric.value}
              testID={metric.testID}
              valueTestID={metric.valueTestID}
              divider={index < metrics.length - 1}
            />
          ))}
        </Report>
      ) : null}

      {ratingDeltas !== undefined &&
      (ratingDeltas.length > 0 || showEmptyRatingNotice) ? (
        <Report title="Rating movement" testID={testIDs?.rating}>
          {ratingDeltas.length > 0 ? (
            ratingDeltas.map((entry, index) => (
              <ReportRow
                key={entry.domain}
                label={entry.domain}
                value={`${entry.delta >= 0 ? '+' : ''}${entry.delta} → ${entry.ratingAfter}`}
                valueTone={
                  entry.delta > 0
                    ? 'success'
                    : entry.delta < 0
                      ? 'danger'
                      : 'textSecondary'
                }
                divider={index < ratingDeltas.length - 1}
                testID={entry.testID}
              />
            ))
          ) : (
            <ReportRow
              label="No rating movement recorded for this session"
              hint="Ratings update as you play more sessions"
              divider={false}
            />
          )}
        </Report>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.three,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  summaryArt: {
    width: 64,
    height: 64,
    overflow: 'hidden',
    borderRadius: Radii.medium,
    pointerEvents: 'none',
  },
  scoreMeta: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.one,
  },
  rewardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rewardMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
