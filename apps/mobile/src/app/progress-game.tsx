/**
 * Per-game analytics drill-down — `/progress-game?gameId=...` (Atelier Light & Dark).
 *
 * Surfaces personal records, available-metric trends, rolling average, personal
 * best milestones, and window-scoped recent-vs-lifetime comparisons without
 * statistical jargon (`±1σ`, `pp/day`, or `explainMetric` walls). Preserves
 * retired-game attribution via `resolveGameMetadata`.
 */

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import {
  buildDifficultyProgression,
  buildGameInsight,
  buildNormalizedBestHistory,
  buildRollingAverageSeries,
  buildScoreBestHistory,
  compareRecentVsLifetime,
  loadGameSessions,
  summarizePointTrend,
  trendImproved,
  type TimeWindowKey,
  WINDOW_LABELS,
  WINDOW_ORDER,
} from '@/analytics';
import {
  directionArrow,
  formatDayLabel,
  formatMs,
  formatPercent,
  formatSigned,
  plural,
  sparsePointLabels,
} from '@/analytics/format';
import { DomainArtwork } from '@/components/discovery/domain-artwork';
import { MiniBarChart } from '@/components/progress-charts';
import { ScreenShell } from '@/components/screen-shell';
import { StateCard } from '@/components/shell';
import { domainKeyFor } from '@/components/shell/domain';
import { ThemedText } from '@/components/themed-text';
import {
  BackLink,
  Badge,
  Card,
  Entrance,
  ListRow,
  SectionGrid,
  SegmentedControl,
  Skeleton,
  SkeletonText,
  useSafeBack,
} from '@/components/ui';
import { DomainColors, Radii, Spacing, type ThemeColor } from '@/constants/theme';
import type { AppDatabase, GameSessionRecord } from '@/db';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useDbData } from '@/hooks/use-db-data';
import { useTheme } from '@/hooks/use-theme';
import { getGameDefinition, resolveGameMetadata } from '@/registry/registry';
import { parseCanonicalGameId } from '@/routing/route-params';

const EMPTY: GameSessionRecord[] = [];

/** Rolling-average width (sessions) for the per-game smoothing view. */
const ROLLING_AVERAGE_SESSIONS = 5;

export default function ProgressGameScreen() {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stackedRecords = width < 360 || fontScale >= 1.5;
  const goBack = useSafeBack('/progress');
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const params = useLocalSearchParams<{ gameId?: string }>();
  const gameId = parseCanonicalGameId(params.gameId) ?? '';

  const [refreshKey, setRefreshKey] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setNowMs(Date.now());
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(
    useCallback((db: AppDatabase) => loadGameSessions(db, gameId, Date.now()), [gameId]),
    [refreshKey, gameId],
    EMPTY,
  );
  const retry = useCallback(() => setRefreshKey((k) => k + 1), []);
  const [windowKey, setWindowKey] = useState<TimeWindowKey>('30d');

  const insight = useMemo(() => buildGameInsight(gameId, data), [gameId, data]);

  const rvlWindow: '7d' | '30d' | '90d' = windowKey === 'all' ? '90d' : windowKey;
  const rvl = useMemo(
    () => compareRecentVsLifetime(data, rvlWindow, nowMs),
    [data, rvlWindow, nowMs],
  );

  const normalizedSummary = useMemo(
    () => summarizePointTrend(insight?.series.normalized ?? []),
    [insight],
  );
  const normalizedImproved = trendImproved(normalizedSummary, 'higher-better');
  const rollingSeries = useMemo(
    () => buildRollingAverageSeries(insight?.series.normalized ?? [], ROLLING_AVERAGE_SESSIONS),
    [insight],
  );

  const bestHistory = useMemo(() => buildNormalizedBestHistory(data, nowMs), [data, nowMs]);
  const scoreBestHistory = useMemo(() => buildScoreBestHistory(data, nowMs), [data, nowMs]);
  const difficultyProgression = useMemo(() => buildDifficultyProgression(data), [data]);

  const def = gameId ? resolveGameMetadata(gameId) : undefined;
  const successor =
    def?.retired && def.supersededByGameId
      ? getGameDefinition(def.supersededByGameId)
      : undefined;
  const emptyAction = !gameId
    ? undefined
    : def?.retired
      ? successor
        ? {
            label: `View ${successor.name}`,
            onPress: () => router.push(`/game-detail/${successor.id}`),
          }
        : undefined
      : {
          label: 'View game details',
          onPress: () => router.push(`/game-detail/${gameId}`),
        };

  if (!gameId || !insight) {
    return (
      <ScreenShell>
        <BackLink testID="progress-game-back" onPress={goBack} />
        <ThemedText type="title" style={styles.titleText} testID="progress-game-title">
          {def?.name || gameId || 'Game'}
        </ThemedText>
        {!loaded ? (
          <>
            <Skeleton height={120} testID="progress-game-loading" />
            <SkeletonText lines={2} testID="progress-game-loading-text" />
          </>
        ) : error ? (
          <StateCard
            variant="error"
            title="Couldn't load game history"
            message="This game's data is unavailable right now."
            testID="progress-game-error"
            action={{ label: 'Try again', onPress: retry }}
          />
        ) : (
          <StateCard
            variant="empty"
            title="No sessions yet"
            message="Complete a session to start tracking this game's results."
            testID="progress-game-empty"
            action={emptyAction}
          />
        )}
      </ScreenShell>
    );
  }

  const { available } = insight;
  const identityKey = def ? domainKeyFor(def.primaryCategory) : null;
  const family = identityKey ? DomainColors[scheme][identityKey] : null;
  const accentTextColor = family ? family.text : theme.accentText;

  return (
    <ScreenShell>
      <BackLink testID="progress-game-back" onPress={goBack} />

      <View style={styles.header}>
        <View style={styles.titleRow}>
          {identityKey ? (
            <View
              style={[
                styles.emblemFrame,
                { backgroundColor: family ? family.soft : theme.surfaceSunken },
              ]}>
              <DomainArtwork name={identityKey} size={28} />
            </View>
          ) : (
            <View
              style={[styles.domainDot, { backgroundColor: family ? family.base : theme.accent }]}
            />
          )}
          <ThemedText type="title" style={styles.titleText} testID="progress-game-title">
            {def?.name ?? gameId}
          </ThemedText>
        </View>
        <ThemedText type="bodySmall" themeColor="textSecondary">
          {plural(insight.count, 'session')} · last played {formatDayLabel(insight.lastCompletedAt)}
        </ThemedText>
      </View>

      {def?.retired ? (
        <Badge
          label={successor ? `Retired · succeeded by ${successor.name}` : 'Retired'}
          tone="info"
          size="sm"
          testID="progress-game-retired-badge"
        />
      ) : null}

      <View style={styles.scope}>
        <SegmentedControl
          compact
          testID="progress-game-window"
          value={windowKey}
          onChange={(next) => setWindowKey(next as TimeWindowKey)}
          options={WINDOW_ORDER.map((k) => ({
            value: k,
            label: WINDOW_LABELS[k],
            testID: `progress-game-window-${k}`,
          }))}
        />
        <ThemedText type="caption" themeColor="textSecondary" testID="progress-game-window-scope">
          {windowKey === 'all'
            ? 'Recent comparison uses the last 90 days vs all time.'
            : `Recent comparison uses the last ${WINDOW_LABELS[windowKey]} vs all time.`}
        </ThemedText>
      </View>

      <Entrance index={0}>
        <Card
          style={styles.evidenceCard}
          testID="progress-game-records"
          variant="outlined"
          padding="md">
          <View style={styles.cardHeader}>
            <ThemedText type="eyebrow" style={{ color: accentTextColor }}>
              {def?.primaryCategory ?? 'Game'}
            </ThemedText>
            <Badge label={plural(insight.count, 'session')} tone="info" size="sm" />
          </View>
          <View style={styles.heroMetric}>
            <ThemedText type="eyebrow" themeColor="textSecondary">
              Best performance
            </ThemedText>
            <ThemedText type="numeralXl" style={{ color: accentTextColor }}>
              {formatPercent(insight.bestNormalized)}
            </ThemedText>
          </View>
          <View
            testID="progress-game-records-layout"
            style={[styles.recordGrid, stackedRecords && styles.recordsStacked]}>
            <Record
              label="Best score"
              value={available.score ? String(insight.bestScore) : '—'}
              color={accentTextColor}
            />
            <Record
              label="Best accuracy"
              value={available.accuracy ? formatPercent(insight.bestAccuracy ?? 0) : '—'}
              color={accentTextColor}
            />
            <Record
              label="Fastest session"
              value={insight.fastestMs === null ? '—' : formatMs(insight.fastestMs)}
              color={accentTextColor}
            />
            <Record
              label="Best reaction"
              value={
                available.reaction && insight.bestReactionMs !== null
                  ? formatMs(insight.bestReactionMs)
                  : '—'
              }
              color={accentTextColor}
            />
            <Record
              label="Avg performance"
              value={formatPercent(insight.avgNormalized)}
              color={accentTextColor}
            />
            {insight.recentFormNormalized !== null ? (
              <Record
                label={`Last ${insight.recentFormCount} avg`}
                value={formatPercent(insight.recentFormNormalized)}
                color={accentTextColor}
              />
            ) : null}
          </View>
        </Card>
      </Entrance>

      <Card style={styles.evidenceCard} testID="progress-game-rvl">
        <ThemedText type="headline">Recent vs lifetime</ThemedText>
        {windowKey === 'all' ? (
          <ThemedText type="caption" themeColor="textSecondary">
            All uses a 90-day recent comparison.
          </ThemedText>
        ) : null}
        <View style={[styles.summaryRow, stackedRecords && styles.recordsStacked]}>
          <Record
            label={`Avg (${WINDOW_LABELS[rvlWindow]})`}
            value={rvl.recentAvgNormalized === null ? '—' : formatPercent(rvl.recentAvgNormalized)}
          />
          <Record label="Avg (all)" value={formatPercent(rvl.lifetimeAvgNormalized)} />
          <Record
            label="Change"
            value={
              rvl.deltaAvgNormalized === null
                ? '—'
                : `${formatSigned(Math.round((rvl.deltaAvgNormalized ?? 0) * 100))} pts`
            }
          />
        </View>
        {rvl.lifetimeAvgAccuracy !== null ? (
          <View style={[styles.summaryRow, stackedRecords && styles.recordsStacked]}>
            <Record
              label={`Acc (${WINDOW_LABELS[rvlWindow]})`}
              value={rvl.recentAvgAccuracy === null ? '—' : formatPercent(rvl.recentAvgAccuracy)}
            />
            <Record label="Acc (all)" value={formatPercent(rvl.lifetimeAvgAccuracy)} />
            <Record
              label="Change"
              value={
                rvl.deltaAvgAccuracy === null
                  ? '—'
                  : `${formatSigned(Math.round((rvl.deltaAvgAccuracy ?? 0) * 100))} pts`
              }
            />
          </View>
        ) : null}
        {rvl.lifetimeAvgReactionMs !== null ? (
          <View style={[styles.summaryRow, stackedRecords && styles.recordsStacked]}>
            <Record
              label={`React (${WINDOW_LABELS[rvlWindow]})`}
              value={rvl.recentAvgReactionMs === null ? '—' : formatMs(rvl.recentAvgReactionMs)}
            />
            <Record label="React (all)" value={formatMs(rvl.lifetimeAvgReactionMs)} />
            <Record
              label="Change (lower is better)"
              value={
                rvl.deltaAvgReactionMs === null
                  ? '—'
                  : `${formatSigned(Math.round(rvl.deltaAvgReactionMs))}ms`
              }
            />
          </View>
        ) : null}
        {rvl.lifetimeAvgDifficulty !== null ? (
          <View style={[styles.summaryRow, stackedRecords && styles.recordsStacked]}>
            <Record
              label={`Difficulty (${WINDOW_LABELS[rvlWindow]})`}
              value={rvl.recentAvgDifficulty === null ? '—' : formatPercent(rvl.recentAvgDifficulty)}
            />
            <Record label="Difficulty (all)" value={formatPercent(rvl.lifetimeAvgDifficulty)} />
            <Record
              label="Change"
              value={
                rvl.deltaAvgDifficulty === null
                  ? '—'
                  : `${formatSigned(Math.round((rvl.deltaAvgDifficulty ?? 0) * 100))}%`
              }
            />
          </View>
        ) : null}
      </Card>

      <Card style={styles.evidenceCard} testID="progress-game-trend-summary">
        <ThemedText type="headline">All-time series</ThemedText>
        <View style={[styles.recordGrid, stackedRecords && styles.recordsStacked]}>
          <Record label="Sessions" value={String(normalizedSummary.count)} />
          <Record
            label="Consistency"
            value={
              normalizedSummary.consistency === null
                ? '—'
                : formatPercent(normalizedSummary.consistency)
            }
          />
        </View>
        {normalizedImproved !== null ? (
          <ThemedText
            type="caption"
            themeColor={normalizedImproved ? 'successText' : 'dangerText'}
            testID="progress-game-trend-direction">
            {directionArrow(normalizedSummary.direction)}{' '}
            {normalizedSummary.delta === null
              ? ''
              : `${formatSigned(Math.round(normalizedSummary.delta * 100))} pts first → last`}
          </ThemedText>
        ) : (
          <ThemedText type="caption" themeColor="textSecondary">
            More sessions needed to show a trend.
          </ThemedText>
        )}
      </Card>

      <SectionGrid>
        {rollingSeries.length > 0 ? (
          <Card style={styles.evidenceCard} testID="progress-game-rolling">
            <View style={styles.cardHeader}>
              <ThemedText type="headline">Rolling average</ThemedText>
              <ThemedText type="label">
                {formatPercent(rollingSeries[rollingSeries.length - 1].value)}
              </ThemedText>
            </View>
            <MiniBarChart
              values={rollingSeries.map((p) => p.value)}
              testID="progress-game-rolling-chart"
              labels={sparsePointLabels(rollingSeries)}
              emptyLabel="Not enough sessions yet"
              summary={`Rolling last-${ROLLING_AVERAGE_SESSIONS}-session average across ${rollingSeries.length} points, latest ${formatPercent(rollingSeries[rollingSeries.length - 1].value)}.`}
            />
          </Card>
        ) : null}

        {bestHistory.current !== null ? (
          <Card style={styles.evidenceCard} testID="progress-game-pb">
            <ThemedText type="headline">Best-result history</ThemedText>
            <View style={styles.rows}>
              {bestHistory.events.slice(-5).map((event) => (
                <View
                  key={`${event.t}-${event.value}`}
                  style={styles.row}
                  testID={`progress-game-pb-${event.t}`}>
                  <ThemedText type="bodySmall">{formatDayLabel(event.t)}</ThemedText>
                  <ThemedText type="label">{formatPercent(event.value)}</ThemedText>
                </View>
              ))}
            </View>
            <ThemedText type="caption" themeColor="textSecondary">
              Standing{' '}
              {bestHistory.standingDays === 0 ? 'today' : `${bestHistory.standingDays ?? 0}d`} ·
              raised {plural(bestHistory.timesBeaten, 'time')}
            </ThemedText>
          </Card>
        ) : null}
      </SectionGrid>

      {scoreBestHistory !== null && scoreBestHistory.events.length >= 2 ? (
        <Card style={styles.evidenceCard} testID="progress-game-pb-score">
          <ThemedText type="headline">Score-record history</ThemedText>
          <View style={styles.rows}>
            {scoreBestHistory.events.slice(-5).map((event) => (
              <View
                key={`${event.t}-${event.value}`}
                style={styles.row}
                testID={`progress-game-pb-score-${event.t}`}>
                <ThemedText type="bodySmall">{formatDayLabel(event.t)}</ThemedText>
                <ThemedText type="label">{Math.round(event.value)}</ThemedText>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <SectionGrid>
        <TrendBlock
          testID="progress-game-trend-normalized"
          label="Performance"
          format={(value) => formatPercent(value)}
          points={insight.series.normalized}
        />
        {available.score ? (
          <TrendBlock
            testID="progress-game-trend-score"
            label="Score"
            points={insight.series.score}
            format={(v) => String(Math.round(v))}
          />
        ) : null}
        {available.accuracy ? (
          <TrendBlock
            testID="progress-game-trend-accuracy"
            label="Accuracy"
            points={insight.series.accuracy}
            format={(v) => formatPercent(v)}
            chartTone="success"
          />
        ) : null}
        {available.reaction ? (
          <TrendBlock
            testID="progress-game-trend-reaction"
            label="Reaction time (lower is better)"
            points={insight.series.reaction}
            format={(v) => formatMs(v)}
            tone="lower-better"
            chartTone="info"
          />
        ) : null}
        {available.difficulty ? (
          <TrendBlock
            testID="progress-game-trend-difficulty"
            label="Difficulty (challenge rating)"
            points={insight.series.difficulty}
            format={(v) => formatPercent(v)}
            tone="neutral"
          />
        ) : null}
      </SectionGrid>

      {difficultyProgression.available ? (
        <Card style={styles.evidenceCard} testID="progress-game-difficulty-progression">
          <ThemedText type="headline">Difficulty progression</ThemedText>
          <View style={[styles.recordGrid, stackedRecords && styles.recordsStacked]}>
            <Record
              label="First challenge"
              value={formatPercent(difficultyProgression.first ?? 0)}
            />
            <Record
              label="Latest challenge"
              value={formatPercent(difficultyProgression.latest ?? 0)}
            />
            <Record
              label="Peak challenge"
              value={formatPercent(difficultyProgression.peak ?? 0)}
            />
            <Record
              label="At/above median"
              value={
                difficultyProgression.atOrAboveMedianShare === null
                  ? '—'
                  : formatPercent(difficultyProgression.atOrAboveMedianShare)
              }
            />
          </View>
          {difficultyProgression.delta !== null && difficultyProgression.delta !== 0 ? (
            <ThemedText type="caption" themeColor="textSecondary">
              {directionArrow(difficultyProgression.direction)}{' '}
              {formatSigned(Math.round(difficultyProgression.delta * 100))}% first → latest
            </ThemedText>
          ) : null}
        </Card>
      ) : null}

      <Card style={styles.evidenceCard} testID="progress-game-recent">
        <ThemedText type="headline">Recent sessions</ThemedText>
        <View style={styles.rows}>
          {data.slice(0, 10).map((session) => (
            <ListRow
              key={session.id}
              title={formatDayLabel(session.completedAt)}
              meta={formatPercent(session.normalizedResult)}
              accessibilityLabel={`${formatDayLabel(session.completedAt)} session, ${Math.round(session.normalizedResult * 100)} percent`}
              accessibilityHint="Open session results"
              onPress={() => router.push(`/results?id=${session.id}`)}
              testID={`progress-game-session-${session.id}`}
            />
          ))}
        </View>
      </Card>
    </ScreenShell>
  );
}

function TrendBlock({
  testID,
  label,
  points,
  format = (v) => String(Math.round(v)),
  tone = 'higher-better',
  chartTone = 'accent',
}: {
  testID: string;
  label: string;
  points: readonly { t: number; value: number }[];
  format?: (v: number) => string;
  tone?: 'higher-better' | 'lower-better' | 'neutral';
  chartTone?: ThemeColor;
}) {
  const values = points.map((p) => p.value);
  const last = values.length > 0 ? values[values.length - 1] : null;
  const first = values.length > 0 ? values[0] : null;
  const delta = last !== null && first !== null ? last - first : 0;
  const improved = tone === 'lower-better' ? delta < 0 : delta > 0;
  const regressed = tone === 'lower-better' ? delta > 0 : delta < 0;
  return (
    <Card style={styles.evidenceCard} testID={testID}>
      <View style={styles.cardHeader}>
        <ThemedText type="headline">{label}</ThemedText>
        {values.length > 0 ? (
          <ThemedText
            type="label"
            themeColor={
              tone === 'neutral'
                ? 'textSecondary'
                : improved
                  ? 'successText'
                  : regressed
                    ? 'dangerText'
                    : 'textSecondary'
            }>
            {format(last ?? 0)}
            {delta !== 0 ? ` (${delta > 0 ? '+' : ''}${format(delta)})` : ''}
          </ThemedText>
        ) : null}
      </View>
      <MiniBarChart
        values={values}
        testID={`${testID}-chart`}
        tone={chartTone}
        labels={sparsePointLabels(points)}
        summary={
          values.length === 0
            ? `${label}: no sessions yet.`
            : `${label} across ${plural(values.length, 'session')}, latest ${format(last ?? 0)}, first ${format(first ?? 0)}.`
        }
      />
      {points.length > 1 ? (
        <ThemedText type="caption" themeColor="textSecondary">
          {formatDayLabel(points[0].t)} → {formatDayLabel(points[points.length - 1].t)}
        </ThemedText>
      ) : null}
    </Card>
  );
}

function Record({ label, value, color }: { label: string; value: string; color?: string }) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 360 || fontScale >= 1.5;
  return (
    <View style={[styles.record, stacked && styles.recordStacked]}>
      <ThemedText
        type="numeral"
        themeColor={color ? undefined : 'text'}
        style={color ? { color } : undefined}>
        {value}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  evidenceCard: { gap: Spacing.two },
  header: {
    gap: Spacing.one,
  },
  emblemFrame: {
    width: 36,
    height: 36,
    borderRadius: Radii.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: { flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  domainDot: {
    width: Spacing.three,
    height: Spacing.three,
    borderRadius: Radii.pill,
  },
  heroMetric: {
    gap: Spacing.half,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  recordGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  record: {
    width: '47%',
    minWidth: 0,
    gap: Spacing.half,
  },
  recordStacked: { width: '100%' },
  recordsStacked: { flexDirection: 'column' },
  scope: { gap: Spacing.one },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  rows: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
