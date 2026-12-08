/**
 * Per-domain drill-down — `/progress-domain?domain=...` (Atelier Light & Dark).
 *
 * Shows one cognitive domain's flat-2D emblem, canonical rating, window-scoped
 * stats, rating trend, available metric trends, emerald activity heatmap,
 * contributing games (via `resolveGameMetadata`), and recent sessions.
 */

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildAccuracyTrend,
  buildActivityCalendar,
  buildDifficultyProgression,
  buildDomainInsights,
  buildReactionTrend,
  filterByWindow,
  formatDaysSinceProse,
  isWithinWindow,
  loadProgressSnapshot,
  summarizePointTrend,
  trendImproved,
  type CalendarDay,
  type ProgressSnapshot,
  type TimeWindowKey,
  WINDOW_DAYS,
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
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { DomainArtwork } from '@/components/discovery/domain-artwork';
import { MiniBarChart } from '@/components/progress-charts';
import { ScreenShell } from '@/components/screen-shell';
import { StateCard } from '@/components/shell';
import { domainKeyFor, domainSlug } from '@/components/shell/domain';
import { ThemedText } from '@/components/themed-text';
import {
  BackLink,
  Badge,
  Button,
  Card,
  ListRow,
  ReportRow,
  SectionGrid,
  SegmentedControl,
  Skeleton,
  SkeletonText,
  useSafeBack,
} from '@/components/ui';
import { DomainColors, Radii, Spacing, type ColorFamily } from '@/constants/theme';
import type { AppDatabase, GameSessionRecord, RatingHistoryEntry } from '@/db';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useDbData } from '@/hooks/use-db-data';
import { useTheme } from '@/hooks/use-theme';
import { resolveGameMetadata } from '@/registry/registry';
import { parseCanonicalDomain } from '@/routing/route-params';

const EMPTY: ProgressSnapshot = {
  ratings: [],
  ratingHistory: [],
  sessions: [],
  aggregates: [],
  totalXp: 0,
  balance: 0,
};

function load(db: AppDatabase): Promise<ProgressSnapshot> {
  return loadProgressSnapshot(db, Date.now());
}

/** Sessions whose game's primary or secondary domain matches. */
function sessionsForDomain(
  sessions: readonly GameSessionRecord[],
  domain: string,
): GameSessionRecord[] {
  return sessions.filter((s) => {
    const def = resolveGameMetadata(s.gameId);
    if (!def) return false;
    return (
      String(def.primaryCategory) === domain ||
      (def.secondaryDomains ?? []).some((d) => String(d) === domain)
    );
  });
}

function emeraldOpacity(intensity: number): number {
  if (intensity <= 0) return 0;
  if (intensity < 0.34) return 0.32;
  if (intensity < 0.67) return 0.58;
  if (intensity < 0.9) return 0.8;
  return 1;
}

export default function ProgressDomainScreen() {
  const theme = useTheme();
  const goBack = useSafeBack('/progress');
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const params = useLocalSearchParams<{ domain?: string }>();
  const domain = parseCanonicalDomain(params.domain) ?? '';

  const [refreshKey, setRefreshKey] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setNowMs(Date.now());
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(load, [refreshKey, domain], EMPTY);
  const retry = useCallback(() => setRefreshKey((k) => k + 1), []);
  const [windowKey, setWindowKey] = useState<TimeWindowKey>('30d');

  const domainSessions = useMemo(
    () => sessionsForDomain(data.sessions, domain),
    [data.sessions, domain],
  );

  const windowedDomainSessions = useMemo(
    () => filterByWindow(domainSessions, nowMs, windowKey),
    [domainSessions, nowMs, windowKey],
  );

  const windowAvg = useMemo(
    () =>
      windowedDomainSessions.length === 0
        ? null
        : windowedDomainSessions.reduce((s, x) => s + x.normalizedResult, 0) /
          windowedDomainSessions.length,
    [windowedDomainSessions],
  );
  const lifetimeBest = useMemo(
    () =>
      domainSessions.length === 0
        ? null
        : domainSessions.reduce((m, x) => Math.max(m, x.normalizedResult), -Infinity),
    [domainSessions],
  );

  const insight = useMemo(() => {
    const list = buildDomainInsights(data.ratings, [domain], data.ratingHistory, nowMs, windowKey);
    return list[0];
  }, [data.ratings, data.ratingHistory, nowMs, windowKey, domain]);

  const historyPoints = useMemo(
    () =>
      data.ratingHistory
        .filter((h: RatingHistoryEntry) => h.domain === domain)
        .slice()
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((h) => ({ t: h.createdAt, value: h.ratingAfter })),
    [data.ratingHistory, domain],
  );

  const windowHistoryPoints = useMemo(
    () => historyPoints.filter((p) => isWithinWindow(p.t, nowMs, windowKey)),
    [historyPoints, nowMs, windowKey],
  );
  const chartPoints = windowHistoryPoints.length >= 2 ? windowHistoryPoints : historyPoints;
  const chartValues = chartPoints.map((p) => p.value);
  const chartLabels = sparsePointLabels(chartPoints);
  const chartCaption =
    windowHistoryPoints.length >= 2
      ? `${plural(windowHistoryPoints.length, 'update')} in ${WINDOW_LABELS[windowKey]}`
      : `${plural(historyPoints.length, 'update')} all-time`;

  const calendarDays =
    windowKey === 'all' ? 84 : Math.min(WINDOW_DAYS[windowKey] ?? 84, 84);
  const calendar = useMemo(
    () => buildActivityCalendar(domainSessions, calendarDays, nowMs),
    [domainSessions, calendarDays, nowMs],
  );

  const byGame = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of domainSessions) {
      map.set(s.gameId, (map.get(s.gameId) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [domainSessions]);

  const trendSummary = useMemo(() => {
    const inWindow = historyPoints.filter((p) => isWithinWindow(p.t, nowMs, windowKey));
    return summarizePointTrend(inWindow.length >= 2 ? inWindow : historyPoints);
  }, [historyPoints, nowMs, windowKey]);

  const accuracyTrend = useMemo(() => buildAccuracyTrend(domainSessions), [domainSessions]);
  const reactionTrend = useMemo(() => buildReactionTrend(domainSessions), [domainSessions]);
  const difficultyTrend = useMemo(
    () => buildDifficultyProgression(domainSessions),
    [domainSessions],
  );
  const domainTrendImproved = trendImproved(trendSummary, 'higher-better');

  if (!domain) {
    return (
      <ScreenShell>
        <ThemedText type="title">Domain</ThemedText>
        <ThemedText type="bodySmall" themeColor="textSecondary" testID="progress-domain-missing">
          No domain selected.
        </ThemedText>
        <Button
          variant="ghost"
          label="Back to Progress"
          testID="progress-domain-back-link"
          onPress={() => router.replace('/progress')}
          style={styles.textLinkRow}
          accessibilityLabel="Back to Progress"
        />
      </ScreenShell>
    );
  }

  const unseen = insight?.status === 'unseen';
  const key = domainKeyFor(domain);
  const family = key ? DomainColors[scheme][key] : null;

  return (
    <ScreenShell>
      <BackLink testID="progress-domain-back" onPress={goBack} />

      <View style={styles.header}>
        <View style={styles.titleRow}>
          {key ? (
            <View
              style={[
                styles.emblemFrame,
                { backgroundColor: family ? family.soft : theme.surfaceSunken },
              ]}
              testID={`progress-domain-emblem-${domainSlug(domain)}`}>
              <DomainArtwork name={key} size={32} />
            </View>
          ) : (
            <View
              style={[styles.domainDot, { backgroundColor: family ? family.base : theme.accent }]}
            />
          )}
          <ThemedText type="title" style={styles.titleText} testID="progress-domain-title">
            {domain}
          </ThemedText>
        </View>
      </View>

      {loaded && !error && !unseen ? (
        <View style={styles.windowRow} testID="progress-domain-window-row">
          <View style={styles.windowControlSlot}>
            <SegmentedControl
              testID="progress-domain-window"
              value={windowKey}
              onChange={(next) => setWindowKey(next as TimeWindowKey)}
              compact
              options={WINDOW_ORDER.map((k) => ({
                value: k,
                label: WINDOW_LABELS[k],
                testID: `progress-domain-window-${k}`,
              }))}
            />
          </View>
        </View>
      ) : null}

      {!loaded ? (
        <>
          <Skeleton height={160} testID="progress-domain-loading" />
          <SkeletonText lines={3} testID="progress-domain-loading-text" />
        </>
      ) : error ? (
        <StateCard
          variant="error"
          title="Couldn't load domain"
          message="This domain's data is unavailable right now."
          testID="progress-domain-error"
          action={{ label: 'Try again', onPress: retry }}
        />
      ) : (
        <>
          {unseen ? (
            <StateCard
              variant="empty"
              title="Not trained yet"
              message={`Complete a ${domain} session to build this rating. Until then, its starting rating (${insight?.rating ?? 1000}) contributes to your overall rating.`}
              testID="progress-domain-unseen"
              action={{ label: 'Browse games', onPress: () => router.replace('/games') }}
            />
          ) : (
            <Card style={styles.evidenceCard} testID="progress-domain-summary" variant="outlined">
              <View style={styles.cardHeader}>
                <ThemedText type="eyebrow" themeColor="textSecondary">
                  Current rating
                </ThemedText>
                <Badge
                  label={insight?.status === 'stale' ? 'Stale' : 'Fresh'}
                  tone={insight?.status === 'stale' ? 'warning' : 'success'}
                  size="sm"
                />
              </View>
              <View style={styles.ratingRow}>
                <ThemedText type="numeralXl">{insight?.rating ?? '—'}</ThemedText>
                {insight && insight.windowMovement !== 0 ? (
                  <ThemedText
                    type="headline"
                    testID="progress-domain-movement"
                    themeColor={insight.direction === 'up' ? 'successText' : 'dangerText'}>
                    {directionArrow(insight.direction)} {formatSigned(insight.windowMovement)}
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText type="caption" themeColor="textSecondary">
                Last trained {formatDaysSinceProse(insight?.daysSinceUpdate ?? null)} ·{' '}
                {plural(insight?.sessions ?? 0, 'session')}
              </ThemedText>
              {insight?.bestRating !== null ? (
                <ThemedText
                  type="caption"
                  themeColor="textSecondary"
                  testID="progress-domain-best">
                  Personal best {insight.bestRating}
                  {insight.bestRatingAt !== null ? ` · ${formatDayLabel(insight.bestRatingAt)}` : ''}
                </ThemedText>
              ) : null}
              <View testID="progress-domain-stats">
                <ReportRow
                  label={`Sessions (${WINDOW_LABELS[windowKey]})`}
                  value={String(windowedDomainSessions.length)}
                />
                <ReportRow
                  label={`Avg performance (${WINDOW_LABELS[windowKey]})`}
                  value={windowAvg === null ? '—' : formatPercent(windowAvg)}
                />
                <ReportRow
                  label="Best session performance"
                  value={lifetimeBest === null ? '—' : formatPercent(lifetimeBest)}
                  divider={false}
                />
              </View>
            </Card>
          )}

          {!unseen ? (
            <>
              <SectionGrid>
                <Card style={styles.evidenceCard} testID="progress-domain-history">
                  <DomainHeading label="Rating over time" family={family} />
                  <MiniBarChart
                    values={chartValues}
                    testID="progress-domain-history-chart"
                    labels={chartLabels}
                    emptyLabel="No rating updates in this window"
                    summary={
                      chartValues.length === 0
                        ? 'No rating updates in this window'
                        : `Rating history with ${chartValues.length} updates, latest ${chartValues[chartValues.length - 1]}. ${chartCaption}`
                    }
                  />
                  <ThemedText type="caption" themeColor="textSecondary">
                    {chartCaption}
                    {chartPoints.length > 0
                      ? ` · ${Math.round(chartPoints[0].value)} → ${Math.round(chartPoints[chartPoints.length - 1].value)}`
                      : ''}
                  </ThemedText>
                </Card>

                {trendSummary.count >= 2 ? (
                  <Card style={styles.evidenceCard} testID="progress-domain-trend">
                    <View style={styles.cardHeader}>
                      <DomainHeading label="Trend summary" family={family} />
                      {domainTrendImproved !== null ? (
                        <ThemedText
                          type="label"
                          themeColor={domainTrendImproved ? 'successText' : 'dangerText'}
                          testID="progress-domain-trend-direction">
                          {directionArrow(trendSummary.direction)}{' '}
                          {formatSigned(Math.round(trendSummary.delta ?? 0))}
                        </ThemedText>
                      ) : null}
                    </View>
                    <View>
                      <ReportRow label="Updates in series" value={String(trendSummary.count)} />
                      <ReportRow
                        label="Consistency"
                        value={
                          trendSummary.consistency === null
                            ? '—'
                            : formatPercent(trendSummary.consistency)
                        }
                      />
                      <ReportRow
                        label="Rating points / day"
                        value={
                          trendSummary.slopePerDay === null
                            ? '—'
                            : `${formatSigned(Math.round(trendSummary.slopePerDay * 10) / 10)}`
                        }
                        divider={false}
                      />
                    </View>
                  </Card>
                ) : null}
              </SectionGrid>

              <SectionGrid>
                {accuracyTrend.available ? (
                  <Card style={styles.evidenceCard} testID="progress-domain-accuracy">
                    <View style={styles.cardHeader}>
                      <DomainHeading label="Accuracy" family={family} />
                      <ThemedText type="label">
                        {accuracyTrend.recentMean === null
                          ? '—'
                          : formatPercent(accuracyTrend.recentMean)}{' '}
                        recent
                      </ThemedText>
                    </View>
                    <MiniBarChart
                      values={accuracyTrend.series.map((p) => p.value)}
                      testID="progress-domain-accuracy-chart"
                      tone="success"
                      labels={sparsePointLabels(accuracyTrend.series)}
                      summary={
                        accuracyTrend.recentMean === null
                          ? 'Accuracy trend with no recent average yet.'
                          : `Accuracy trend across ${plural(accuracyTrend.series.length, 'session')}, recent average ${formatPercent(accuracyTrend.recentMean)}.`
                      }
                    />
                  </Card>
                ) : null}

                {reactionTrend.available ? (
                  <Card style={styles.evidenceCard} testID="progress-domain-reaction">
                    <View style={styles.cardHeader}>
                      <DomainHeading label="Reaction time" family={family} />
                      <ThemedText type="label">
                        {reactionTrend.recentMean === null ? '—' : formatMs(reactionTrend.recentMean)}{' '}
                        recent
                      </ThemedText>
                    </View>
                    <MiniBarChart
                      values={reactionTrend.series.map((p) => p.value)}
                      testID="progress-domain-reaction-chart"
                      tone="info"
                      labels={sparsePointLabels(reactionTrend.series)}
                      summary={
                        reactionTrend.recentMean === null
                          ? 'Reaction trend with no recent average yet.'
                          : `Reaction-time trend across ${plural(reactionTrend.series.length, 'session')}, recent average ${formatMs(reactionTrend.recentMean)}. Lower is better.`
                      }
                    />
                  </Card>
                ) : null}
              </SectionGrid>

              {difficultyTrend.available ? (
                <Card style={styles.evidenceCard} testID="progress-domain-difficulty">
                  <DomainHeading label="Difficulty" family={family} />
                  <MiniBarChart
                    values={difficultyTrend.series.map((p) => p.value)}
                    testID="progress-domain-difficulty-chart"
                    labels={sparsePointLabels(difficultyTrend.series)}
                    summary={`Difficulty attempted across ${plural(difficultyTrend.series.length, 'session')}, first ${formatPercent(difficultyTrend.first ?? 0)}, latest ${formatPercent(difficultyTrend.latest ?? 0)}, peak ${formatPercent(difficultyTrend.peak ?? 0)}.`}
                  />
                  <ThemedText type="caption" themeColor="textSecondary">
                    {formatPercent(difficultyTrend.first ?? 0)} →{' '}
                    {formatPercent(difficultyTrend.latest ?? 0)} · peak{' '}
                    {formatPercent(difficultyTrend.peak ?? 0)}
                  </ThemedText>
                </Card>
              ) : null}

              <Card style={styles.evidenceCard} testID="progress-domain-activity">
                <View style={styles.cardHeader}>
                  <DomainHeading label="Activity" family={family} />
                  <ThemedText type="caption" themeColor="textSecondary">
                    {plural(calendar.activeDays, 'active day')} ·{' '}
                    {plural(calendar.totalSessions, 'session')}
                  </ThemedText>
                </View>
                <DomainEmeraldHeatmap
                  days={calendar.days}
                  maxCount={calendar.busiest?.count ?? 0}
                  testID="progress-domain-heatmap"
                />
              </Card>

              <Card style={styles.evidenceCard} testID="progress-domain-games">
                <DomainHeading label="Games" family={family} />
                {byGame.length > 0 ? (
                  <View style={styles.rows}>
                    {byGame.map(([gameId, count]) => {
                      const aggregate = data.aggregates.find((a) => a.gameId === gameId);
                      const name = resolveGameMetadata(gameId)?.name ?? gameId;
                      return (
                        <ListRow
                          key={gameId}
                          title={name}
                          meta={`${count}×${aggregate ? ` · best ${Math.round(aggregate.bestNormalized * 100)}%` : ''}`}
                          onPress={() =>
                            router.push(`/progress-game?gameId=${encodeURIComponent(gameId)}`)
                          }
                          accessibilityHint={`Open ${name} analytics`}
                          testID={`progress-domain-game-${gameId}`}
                        />
                      );
                    })}
                  </View>
                ) : (
                  <ThemedText type="bodySmall" themeColor="textSecondary">
                    No sessions recorded for this domain.
                  </ThemedText>
                )}
              </Card>

              <Card style={styles.evidenceCard} testID="progress-domain-recent">
                <DomainHeading label="Recent sessions" family={family} />
                {domainSessions.length > 0 ? (
                  <View style={styles.rows}>
                    {domainSessions.slice(0, 10).map((s) => (
                      <ListRow
                        key={s.id}
                        title={`${resolveGameMetadata(s.gameId)?.name ?? s.gameId} · ${formatDayLabel(s.completedAt)}`}
                        meta={formatPercent(s.normalizedResult)}
                        onPress={() => router.push(`/results?id=${s.id}`)}
                        accessibilityHint="Open session results"
                        testID={`progress-domain-session-${s.id}`}
                      />
                    ))}
                  </View>
                ) : (
                  <ThemedText type="bodySmall" themeColor="textSecondary">
                    No sessions yet.
                  </ThemedText>
                )}
              </Card>
            </>
          ) : null}
        </>
      )}
    </ScreenShell>
  );
}

function DomainEmeraldHeatmap({
  days,
  maxCount,
  testID,
}: {
  days: readonly CalendarDay[];
  maxCount: number;
  testID: string;
}) {
  const theme = useTheme();
  const totalSessions = days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = days.filter((day) => day.count > 0).length;
  const summary =
    days.length === 0
      ? 'No activity in this view'
      : `${activeDays} of ${days.length} days active, ${plural(totalSessions, 'session')}`;

  const columns: CalendarDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    columns.push(days.slice(i, i + 7));
  }

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={summary}
      style={styles.heatmapGrid}>
      {columns.map((col, colIndex) => (
        <View
          key={colIndex}
          style={columns.length >= 10 ? styles.heatmapCol : styles.heatmapColCompact}>
          {col.map((day) => {
            const intensity = maxCount > 0 ? day.count / maxCount : 0;
            return (
              <View
                key={day.dateKey}
                style={[
                  styles.heatmapSquare,
                  intensity <= 0
                    ? { backgroundColor: theme.surfaceSunken }
                    : { backgroundColor: theme.success, opacity: emeraldOpacity(intensity) },
                ]}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}

function DomainHeading({ label, family }: { label: string; family: ColorFamily | null }) {
  const theme = useTheme();
  return (
    <View style={styles.headingRow}>
      <View
        style={[styles.headingBar, { backgroundColor: family ? family.base : theme.accent }]}
      />
      <ThemedText type="headline" style={styles.headingText}>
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
    width: 40,
    height: 40,
    borderRadius: Radii.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textLinkRow: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  windowRow: {
    gap: Spacing.one,
  },
  windowControlSlot: {
    alignSelf: 'stretch',
    minWidth: 0,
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
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headingText: { flex: 1, minWidth: 0 },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  headingBar: {
    width: Spacing.one,
    height: Spacing.three,
    borderRadius: Radii.pill,
  },
  ratingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: Spacing.three,
  },
  rows: {
    gap: Spacing.two,
  },
  heatmapGrid: {
    flexDirection: 'row',
    gap: Spacing.half,
    justifyContent: 'flex-start',
  },
  heatmapCol: {
    flex: 1,
    gap: Spacing.half,
  },
  heatmapColCompact: {
    width: 22,
    gap: Spacing.half,
  },
  heatmapSquare: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: Radii.extraSmall,
  },
});
