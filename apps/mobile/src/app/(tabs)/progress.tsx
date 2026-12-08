/**
 * Progress — Atelier Light & Dark overview (change 087, task 1.2).
 *
 * Hierarchy:
 *   1. Overall Rating hero card (canonical lifetime composite + coverage ring).
 *   2. Compact 7d / 30d / 90d / All segmented selector scoping activity,
 *      period comparison, and domain movement directly below.
 *   3. Calm 12-week emerald rounded-square activity heatmap.
 *   4. Domain rows with flat-2D geometric emblems (`assets/artwork/*.png`)
 *      and signed window deltas.
 *   5. Period comparison, recent narrative, per-game records (via
 *      `resolveGameMetadata` so retired games keep attribution), and recent
 *      sessions, plus progressive disclosure for deeper balance/volume/mastery
 *      insights.
 */

import { router, useFocusEffect } from 'expo-router';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';

import {
  buildActivityCalendar,
  buildCategoryComparison,
  buildDomainBreadthPerformance,
  buildDomainInsights,
  buildNormalizedBestHistory,
  buildProgressConsistency,
  buildProgressMovement,
  buildRollingAverageSeries,
  buildSessionVolume,
  buildTrainingBalance,
  buildWeeklyBalance,
  buildWorkoutAnalytics,
  buildNextConsideration,
  balanceCoverage,
  balanceEffectiveDomains,
  compareRecentVsLifetime,
  daysSinceLastSession,
  explainComposite,
  filterByWindow,
  formatDaysSince,
  loadProgressSnapshot,
  type CalendarDay,
  type CompositeExplanation,
  type DomainInsight,
  type DomainSessionShare,
  type NextConsideration,
  type ProgressConsistency,
  type ProgressMovement,
  type ProgressSnapshot,
  type RecentVsLifetime,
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
} from '@/analytics/format';
import { DomainArtwork } from '@/components/discovery/domain-artwork';
import { MasteryInsights } from '@/components/mastery/mastery-insights';
import {
  CompareBars,
  MiniBarChart,
  StackedShareBar,
} from '@/components/progress-charts';
import { ScreenShell } from '@/components/screen-shell';
import { StateCard } from '@/components/shell';
import { domainKeyFor, domainSlug } from '@/components/shell/domain';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import {
  Badge,
  Button,
  Card,
  Entrance,
  ProgressBar,
  ProgressRing,
  Report,
  ReportRow,
  SectionGrid,
  SegmentedControl,
  Skeleton,
  SkeletonText,
} from '@/components/ui';
import { DomainColors, Radii, Spacing } from '@/constants/theme';
import { getDb, type AppDatabase, type GameSessionRecord, type WorkoutInstance } from '@/db';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useDbData } from '@/hooks/use-db-data';
import { useTheme } from '@/hooks/use-theme';
import { localDateForTimestamp } from '@/platform/local-calendar';
import {
  progressionInputFingerprint,
  readNewestProgressionInput,
} from '@/progression/focus-sync';
import { levelForXp, levelProgress, xpForNextLevel, xpIntoLevel } from '@/rating';
import { resolveGameMetadata } from '@/registry/registry';
import { GAME_CATEGORIES as DOMAINS } from '@/sdk';
import { localDateString } from '@/workout/today';

/** Rolling-average width (sessions) for the overview refinement. */
const ROLLING_AVERAGE_SESSIONS = 5;

/** How many recent workout instances the overview loads read-only (newest first). */
const WORKOUT_RECENT_LIMIT = 30;

/** How many weekly slices the balance-history strip shows. */
const BALANCE_HISTORY_WEEKS = 4;

/** Day cells in the consistency rail (the most recent days). */
const CONSISTENCY_RAIL_DAYS = 14;

/** Calendar span for the 12-week overview heatmap (days). */
const OVERVIEW_CALENDAR_DAYS = 84;

interface ProgressData extends ProgressSnapshot {
  /** Persisted workout instances for the lookback window (may be empty). */
  workouts: WorkoutInstance[];
  /** Lifetime completed-workout count (`WorkoutRepository.countCompleted`). */
  workoutsCompletedLifetime: number;
}

const EMPTY_DATA: ProgressData = {
  ratings: [],
  ratingHistory: [],
  sessions: [],
  aggregates: [],
  totalXp: 0,
  balance: 0,
  workouts: [],
  workoutsCompletedLifetime: 0,
};

/**
 * Pure focus-throttle decision (061, unit-tested; INPUT-AWARE from 072).
 * A changed newest-session fingerprint always forces a reload so a session
 * completed seconds ago is never hidden behind the time window.
 */
const FOCUS_RELOAD_MIN_MS = 5000;

export function shouldScheduleFocusReload(
  lastLoadMs: number,
  nowMs: number,
  fingerprint: string = '',
  lastFingerprint: string | null = null,
): boolean {
  if (lastFingerprint !== null && lastFingerprint !== fingerprint) {
    return true;
  }
  const elapsed = nowMs - lastLoadMs;
  return (
    lastLoadMs === 0 ||
    elapsed < 0 ||
    elapsed > FOCUS_RELOAD_MIN_MS ||
    localDateForTimestamp(lastLoadMs) !== localDateForTimestamp(nowMs)
  );
}

async function load(db: AppDatabase): Promise<ProgressData> {
  const snapshot = await loadProgressSnapshot(db, Date.now());
  const workouts = (await db.workouts?.listRecent?.(WORKOUT_RECENT_LIMIT)) ?? [];
  const workoutsCompletedLifetime =
    (await db.workouts?.countCompleted?.(localDateString(new Date()))) ?? 0;
  return { ...snapshot, workouts, workoutsCompletedLifetime };
}

/** Emerald stepped intensity opacity for active heatmap squares. */
function emeraldOpacity(intensity: number): number {
  if (intensity <= 0) return 0;
  if (intensity < 0.34) return 0.32;
  if (intensity < 0.67) return 0.58;
  if (intensity < 0.9) return 0.8;
  return 1;
}

export default function ProgressScreen() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const lastLoadRef = useRef(0);
  const lastFingerprintRef = useRef<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      setNowMs(now);
      void (async () => {
        let fingerprint: string | null = null;
        try {
          const newest = await readNewestProgressionInput(getDb(), now);
          fingerprint = progressionInputFingerprint(newest);
        } catch {
          fingerprint = null;
        }
        if (
          shouldScheduleFocusReload(
            lastLoadRef.current,
            now,
            fingerprint ?? '',
            lastFingerprintRef.current,
          )
        ) {
          lastLoadRef.current = now;
          setRefreshKey((k) => k + 1);
        }
      })();
    }, []),
  );

  const { data, loaded, error } = useDbData(load, [refreshKey], EMPTY_DATA, {
    label: 'progress',
    isEmpty: (value) => value.sessions.length === 0,
  });

  useEffect(() => {
    if (!loaded || error) {
      return;
    }
    const newest = data.sessions[0];
    lastFingerprintRef.current = progressionInputFingerprint(
      newest ? { id: newest.id, completedAt: newest.completedAt } : null,
    );
  }, [loaded, error, data]);

  const retry = useCallback(() => {
    lastLoadRef.current = 0;
    lastFingerprintRef.current = null;
    setRefreshKey((k) => k + 1);
  }, []);

  const [windowKey, setWindowKey] = useState<TimeWindowKey>('30d');
  const [showInsights, setShowInsights] = useState(false);

  const windowedSessions = useMemo(
    () => filterByWindow(data.sessions, nowMs, windowKey),
    [data.sessions, nowMs, windowKey],
  );

  const domainInsights = useMemo(
    () => buildDomainInsights(data.ratings, DOMAINS, data.ratingHistory, nowMs, windowKey),
    [data.ratings, data.ratingHistory, nowMs, windowKey],
  );

  const composite = useMemo(
    () => explainComposite(data.ratings, DOMAINS, nowMs),
    [data.ratings, nowMs],
  );

  const calendarDays =
    windowKey === 'all'
      ? OVERVIEW_CALENDAR_DAYS
      : Math.min(WINDOW_DAYS[windowKey] ?? OVERVIEW_CALENDAR_DAYS, OVERVIEW_CALENDAR_DAYS);
  const calendar = useMemo(
    () => buildActivityCalendar(data.sessions, calendarDays, nowMs),
    [data.sessions, calendarDays, nowMs],
  );
  // Overview Activity card always displays the full calm 12-week (84-day)
  // emerald heatmap grid while header metrics remain scoped to `windowKey`.
  const heatmapCalendar = useMemo(
    () => buildActivityCalendar(data.sessions, OVERVIEW_CALENDAR_DAYS, nowMs),
    [data.sessions, nowMs],
  );

  const rvlWindow: '7d' | '30d' | '90d' = windowKey === 'all' ? '90d' : windowKey;
  const recentVsLifetime = useMemo(
    () => compareRecentVsLifetime(data.sessions, rvlWindow, nowMs),
    [data.sessions, rvlWindow, nowMs],
  );

  const resolveDomain = useCallback(
    (gameId: string) => resolveGameMetadata(gameId)?.primaryCategory ?? null,
    [],
  );

  const trainingBalance = useMemo(
    () => buildTrainingBalance(data.sessions, resolveDomain, DOMAINS, nowMs, windowKey),
    [data.sessions, resolveDomain, nowMs, windowKey],
  );
  const balanceSegments = useMemo(
    () =>
      trainingBalance.perDomain
        .filter((entry) => entry.sessions > 0)
        .map((entry) => ({ key: entry.domain, fraction: entry.share })),
    [trainingBalance],
  );

  const daysSinceLast = useMemo(
    () => daysSinceLastSession(data.sessions, nowMs),
    [data.sessions, nowMs],
  );

  const volume = useMemo(
    () => buildSessionVolume(data.sessions, nowMs, windowKey),
    [data.sessions, nowMs, windowKey],
  );
  const volumeCompareRows = useMemo(() => {
    const max = Math.max(volume.windowSessions, volume.previousWindowSessions ?? 0, 1);
    const rows = [
      {
        key: 'current',
        label: `This window (${WINDOW_LABELS[windowKey]})`,
        valueLabel: String(volume.windowSessions),
        fraction: volume.windowSessions / max,
      },
    ];
    if (volume.previousWindowSessions !== null) {
      rows.push({
        key: 'previous',
        label: 'Previous window',
        valueLabel: String(volume.previousWindowSessions),
        fraction: volume.previousWindowSessions / max,
      });
    }
    return rows;
  }, [volume, windowKey]);

  const categoryComparison = useMemo(
    () =>
      buildCategoryComparison({
        insights: domainInsights,
        sessions: data.sessions,
        resolveDomain,
        nowMs,
        windowKey,
      }),
    [domainInsights, data.sessions, resolveDomain, nowMs, windowKey],
  );

  const workoutAnalytics = useMemo(
    () => buildWorkoutAnalytics(data.workouts, data.workoutsCompletedLifetime),
    [data.workouts, data.workoutsCompletedLifetime],
  );
  const hasWorkoutData = data.workouts.length > 0 || data.workoutsCompletedLifetime > 0;

  const breadth = useMemo(
    () => buildDomainBreadthPerformance(data.sessions, resolveDomain),
    [data.sessions, resolveDomain],
  );

  const bestHistory = useMemo(
    () => buildNormalizedBestHistory(data.sessions, nowMs),
    [data.sessions, nowMs],
  );

  const pbSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const event of bestHistory.events) {
      if (event.sessionId) {
        ids.add(event.sessionId);
      }
    }
    return ids;
  }, [bestHistory]);

  const normalizedPointsAsc = useMemo(
    () =>
      data.sessions
        .slice()
        .sort((a, b) => a.completedAt - b.completedAt)
        .map((s) => ({ t: s.completedAt, value: s.normalizedResult })),
    [data.sessions],
  );
  const rollingLatest = useMemo(() => {
    const series = buildRollingAverageSeries(normalizedPointsAsc, ROLLING_AVERAGE_SESSIONS);
    return series.length > 0 ? series[series.length - 1].value : null;
  }, [normalizedPointsAsc]);

  const effectiveDomains = useMemo(
    () => balanceEffectiveDomains(trainingBalance),
    [trainingBalance],
  );
  const coverage = useMemo(() => balanceCoverage(trainingBalance, DOMAINS), [trainingBalance]);
  const weeklyBalance = useMemo(
    () => buildWeeklyBalance(data.sessions, resolveDomain, DOMAINS, nowMs, BALANCE_HISTORY_WEEKS),
    [data.sessions, resolveDomain, nowMs],
  );

  const perGameDelta = useMemo(() => {
    const byGame = new Map<string, GameSessionRecord[]>();
    for (const session of data.sessions) {
      const list = byGame.get(session.gameId);
      if (list) {
        list.push(session);
      } else {
        byGame.set(session.gameId, [session]);
      }
    }
    const deltas = new Map<string, number>();
    for (const [gameId, sessions] of byGame) {
      const delta = compareRecentVsLifetime(sessions, rvlWindow, nowMs).deltaAvgNormalized;
      if (delta !== null) {
        deltas.set(gameId, delta);
      }
    }
    return deltas;
  }, [data.sessions, rvlWindow, nowMs]);

  const level = levelForXp(data.totalXp);
  const isNewPlayer = data.sessions.length === 0;

  const consistency = useMemo(
    () => buildProgressConsistency(data.sessions, nowMs, windowKey),
    [data.sessions, nowMs, windowKey],
  );
  const recordedMovement = useMemo(
    () => buildProgressMovement(data.sessions, nowMs, windowKey),
    [data.sessions, nowMs, windowKey],
  );
  const nextConsideration = useMemo(
    () => buildNextConsideration(domainInsights, trainingBalance),
    [domainInsights, trainingBalance],
  );

  const trainedBalance = trainingBalance.perDomain.filter((entry) => entry.sessions > 0);
  const mostTrained = trainedBalance.length > 0 ? trainedBalance[0] : null;
  const leastTrained =
    trainedBalance.length > 1
      ? trainedBalance.reduce(
          (min, entry) => (entry.sessions < min.sessions ? entry : min),
          trainedBalance[0],
        )
      : null;

  return (
    <ScreenShell>
      <View style={styles.header}>
        <ThemedText type="title" testID="progress-title">
          Progress
        </ThemedText>
      </View>

      {!loaded ? (
        <>
          <Skeleton height={120} testID="progress-loading" />
          <SkeletonText lines={2} testID="progress-loading-text" />
        </>
      ) : error ? (
        <StateCard
          variant="error"
          title="Couldn't load your progress"
          message="Your training history is unavailable right now."
          testID="progress-error"
          action={{ label: 'Try again', onPress: retry }}
        />
      ) : (
        <>
          {isNewPlayer ? (
            <View testID="progress-welcome">
              <StateCard
                variant="empty"
                title="Your progress starts with a game"
                message="Complete a session to build your personal training record."
                testID="progress-empty"
                action={{ label: 'Browse games', onPress: () => router.replace('/games') }}
              />
            </View>
          ) : null}

          <CompositeCard composite={composite} testID="progress-composite" empty={isNewPlayer} />

          <View style={styles.windowRow} testID="progress-window-selector-row">
            <SegmentedControl
              testID="progress-window-selector"
              value={windowKey}
              onChange={(next) => setWindowKey(next as TimeWindowKey)}
              compact
              options={WINDOW_ORDER.map((k) => ({
                value: k,
                label: WINDOW_LABELS[k],
                testID: `progress-window-${k}`,
              }))}
            />
          </View>

          <Entrance index={1}>
            <Card variant="outlined" padding="md" style={styles.sectionCard} testID="progress-activity">
              <View style={styles.activityHeader}>
                <ThemedText type="headline">
                  {calendar.totalSessions > 0
                    ? `${plural(calendar.totalSessions, 'session')} · ${WINDOW_LABELS[windowKey]}`
                    : 'Activity'}
                </ThemedText>
                <ThemedText type="caption" themeColor="textSecondary">
                  {plural(calendar.activeDays, 'active day')}
                </ThemedText>
              </View>
              <ActivityHeatmap
                days={heatmapCalendar.days}
                maxCount={heatmapCalendar.busiest?.count ?? 0}
                testID="progress-activity-heatmap"
              />
              <ReportRow
                label="Full activity calendar"
                onPress={() => router.push('/progress-activity')}
                testID="progress-activity-link"
                accessibilityLabel="Open the full activity calendar"
                accessibilityHint="Shows every training day in this view"
                divider={false}
              />
            </Card>
          </Entrance>

          <Entrance index={2}>
            <Report testID="progress-domains" title="Domains">
              <View style={styles.reportBody}>
                {domainInsights.map((d, index) => (
                  <DomainRatingRow
                    key={d.domain}
                    insight={d}
                    divider={index < domainInsights.length - 1}
                  />
                ))}
              </View>
            </Report>
          </Entrance>

          {!isNewPlayer ? (
            <RecentVsLifetimeCard
              rvl={recentVsLifetime}
              windowLabel={WINDOW_LABELS[rvlWindow]}
              rollingLatest={rollingLatest}
              testID="progress-recent"
            />
          ) : null}

          {!isNewPlayer ? (
            <ProgressNarrative
              movement={recordedMovement}
              nextConsideration={nextConsideration}
              windowLabel={WINDOW_LABELS[windowKey]}
            />
          ) : null}

          {!isNewPlayer ? (
            <ConsistencyRail
              consistency={consistency}
              days={calendar.days}
              windowLabel={WINDOW_LABELS[windowKey]}
            />
          ) : null}

          <Entrance index={3}>
            <SectionGrid>
              <Report testID="progress-game-stats" title="Per game">
                <View style={styles.reportBody}>
                  {data.aggregates.length > 0 ? (
                    data.aggregates.map((a, index) => {
                      const def = resolveGameMetadata(a.gameId);
                      const delta = perGameDelta.get(a.gameId);
                      return (
                        <ReportRow
                          key={a.gameId}
                          label={def?.name ?? a.gameId}
                          hint={`${a.count}× · best ${Math.round(a.bestNormalized * 100)}%`}
                          icon={def ? <DomainEmblem domain={def.primaryCategory} size={24} /> : undefined}
                          onPress={() =>
                            router.push(`/progress-game?gameId=${encodeURIComponent(a.gameId)}`)
                          }
                          testID={`progress-game-${a.gameId}`}
                          divider={index < data.aggregates.length - 1}
                          trailing={
                            delta !== undefined ? (
                              <ThemedText
                                type="caption"
                                themeColor={
                                  delta > 0
                                    ? 'successText'
                                    : delta < 0
                                      ? 'dangerText'
                                      : 'textSecondary'
                                }
                                testID={`progress-game-trend-${a.gameId}`}>
                                {directionArrow(delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat')}{' '}
                                {WINDOW_LABELS[windowKey]}
                              </ThemedText>
                            ) : undefined
                          }
                        />
                      );
                    })
                  ) : (
                    <ThemedText type="bodySmall" themeColor="textSecondary">
                      No games played yet.
                    </ThemedText>
                  )}
                </View>
              </Report>

              <Report testID="progress-recent-sessions" title="Recent sessions">
                <View style={styles.reportBody}>
                  {data.sessions.length > 0 ? (
                    data.sessions.slice(0, 10).map((session, index) => {
                      const isPb = pbSessionIds.has(session.id);
                      return (
                        <ReportRow
                          key={session.id}
                          label={`${resolveGameMetadata(session.gameId)?.name ?? session.gameId} · ${formatDayLabel(session.completedAt)}`}
                          hint={isPb ? 'Personal best' : undefined}
                          value={`${Math.round(session.normalizedResult * 100)}%`}
                          onPress={() =>
                            router.push(`/results?id=${encodeURIComponent(session.id)}`)
                          }
                          testID={`progress-session-${session.id}`}
                          divider={index < Math.min(data.sessions.length, 10) - 1}
                          trailing={
                            isPb ? (
                              <ThemedView
                                type="accentSoft"
                                style={styles.pbBadge}
                                testID={`progress-session-pb-${session.id}`}>
                                <ThemedText type="caption" themeColor="accentText">
                                  PB
                                </ThemedText>
                              </ThemedView>
                            ) : undefined
                          }
                        />
                      );
                    })
                  ) : (
                    <ThemedText type="bodySmall" themeColor="textSecondary">
                      Your latest sessions will show up here.
                    </ThemedText>
                  )}
                  <ReportRow
                    label="Training history"
                    onPress={() => router.push('/progress-detail')}
                    testID="progress-detail-link"
                    accessibilityLabel="Open training history"
                    divider={false}
                  />
                </View>
              </Report>
            </SectionGrid>
          </Entrance>

          <Button
            testID="progress-insights-toggle"
            variant="secondary"
            label={showInsights ? 'Hide detailed insights' : 'More insights'}
            accessibilityState={{ expanded: showInsights }}
            onPress={() => setShowInsights((shown) => !shown)}
          />

          {showInsights ? (
            <View style={styles.stack} testID="progress-insights">
              <Entrance index={0}>
                <Report
                  testID="progress-summary"
                  title="Summary"
                  action={<Badge label={WINDOW_LABELS[windowKey]} tone="info" size="sm" />}>
                  <View style={styles.reportBody}>
                    <ReportRow label="Level" value={String(level)} />
                    <ReportRow label="XP" value={String(data.totalXp)} />
                    <ReportRow
                      label={`Sessions (${WINDOW_LABELS[windowKey]})`}
                      value={String(windowedSessions.length)}
                    />
                    <ReportRow label="Coins" value={String(data.balance)} divider={false} />
                    <ProgressBar
                      value={levelProgress(data.totalXp)}
                      tone="xp"
                      label={`Level ${level}`}
                      valueLabel={`${xpIntoLevel(data.totalXp)} / ${xpForNextLevel(data.totalXp)} XP to level ${level + 1}`}
                      testID="progress-level-bar"
                    />
                    {!isNewPlayer && daysSinceLast !== null ? (
                      <ThemedText
                        type="caption"
                        themeColor="textSecondary"
                        testID="progress-last-session">
                        Last session: {daysSinceLast === 0 ? 'today' : `${daysSinceLast}d ago`}
                      </ThemedText>
                    ) : null}
                  </View>
                </Report>
              </Entrance>

              {!isNewPlayer ? (
                <Entrance index={1}>
                  <Report
                    testID="progress-balance"
                    title="Training balance"
                    action={
                      <Badge
                        label={`${trainingBalance.trainedDomains}/${DOMAINS.length} domains`}
                        tone="info"
                        size="sm"
                      />
                    }>
                    <View style={styles.reportBody}>
                      <StackedShareBar
                        segments={balanceSegments}
                        height={14}
                        testID="progress-balance-bar"
                      />
                      {mostTrained ? (
                        <BalancePair
                          most={mostTrained}
                          least={leastTrained}
                          total={trainingBalance.mappedSessions}
                        />
                      ) : null}
                      <View style={styles.stack}>
                        {trainingBalance.perDomain
                          .filter((entry) => entry.sessions > 0)
                          .map((entry, index, rows) => (
                            <ReportRow
                              key={entry.domain}
                              label={entry.domain}
                              icon={<DomainEmblem domain={entry.domain} size={24} />}
                              value={`${entry.sessions}× · ${formatPercent(entry.share)}`}
                              testID={`progress-balance-${domainSlug(entry.domain)}`}
                              divider={index < rows.length - 1}
                            />
                          ))}
                      </View>
                      {trainingBalance.untrainedDomains.length > 0 ? (
                        <ThemedText
                          type="caption"
                          themeColor="textSecondary"
                          testID="progress-balance-untrained">
                          Not trained in this window: {trainingBalance.untrainedDomains.join(', ')}.
                        </ThemedText>
                      ) : null}
                      {trainingBalance.unmappedSessions > 0 ? (
                        <ThemedText type="caption" themeColor="textSecondary">
                          {plural(trainingBalance.unmappedSessions, 'session')} uncategorized.
                        </ThemedText>
                      ) : null}
                      {trainingBalance.mappedSessions > 0 ? (
                        <View style={styles.stack} testID="progress-balance-diversity">
                          <ThemedText type="caption" themeColor="textSecondary">
                            {effectiveDomains.toFixed(1)} of {DOMAINS.length} domains balanced (
                            {formatPercent(coverage)} coverage)
                          </ThemedText>
                          {weeklyBalance
                            .filter((slice) => slice.sessions > 0)
                            .map((slice) => (
                              <View key={slice.endOffsetDays} style={styles.stack}>
                                <ThemedText type="caption" themeColor="textSecondary">
                                  {slice.endOffsetDays === 0
                                    ? 'This week'
                                    : `${slice.endOffsetDays}d ago`}{' '}
                                  · {plural(slice.sessions, 'session')}
                                </ThemedText>
                                <StackedShareBar
                                  height={6}
                                  testID={`progress-balance-week-${slice.endOffsetDays}`}
                                  segments={slice.perDomain
                                    .filter((entry) => entry.share > 0)
                                    .map((entry) => ({ key: entry.domain, fraction: entry.share }))}
                                />
                              </View>
                            ))}
                        </View>
                      ) : null}
                    </View>
                  </Report>
                </Entrance>
              ) : null}

              {!isNewPlayer ? (
                <Entrance index={2}>
                  <SectionGrid>
                    <Report testID="progress-volume" title="Session volume">
                      <View style={styles.reportBody}>
                        <CompareBars
                          testID="progress-volume-compare"
                          rows={volumeCompareRows}
                          summary={`This window ${volume.windowSessions} sessions${volume.previousWindowSessions !== null ? `, previous window ${volume.previousWindowSessions}` : ''}`}
                        />
                        {volume.deltaSessions !== null && volume.deltaSessions !== 0 ? (
                          <ThemedText
                            type="caption"
                            themeColor={volume.direction === 'up' ? 'successText' : 'dangerText'}
                            testID="progress-volume-delta">
                            {directionArrow(volume.direction)}{' '}
                            {formatSigned(volume.deltaSessions)} sessions vs previous window
                          </ThemedText>
                        ) : null}
                        <MiniBarChart
                          values={volume.weeklyCounts}
                          testID="progress-volume-weekly"
                          emptyLabel="Select 7d, 30d, or 90d for weekly bars"
                          labels={volume.weeklyCounts.map((_, i) =>
                            i === volume.weeklyCounts.length - 1
                              ? 'Now'
                              : `-${volume.weeklyCounts.length - 1 - i}w`,
                          )}
                          summary={
                            volume.weeklyCounts.length === 0
                              ? 'Weekly buckets need a bounded window'
                              : `Sessions per week, oldest first. Busiest week ${plural(Math.max(...volume.weeklyCounts), 'session')}.`
                          }
                        />
                        <ThemedText type="caption" themeColor="textSecondary">
                          {plural(volume.activeDays, 'active day')} ·{' '}
                          {volume.perWeek === null ? '—' : volume.perWeek.toFixed(1)} sessions/week
                        </ThemedText>
                      </View>
                    </Report>
                  </SectionGrid>
                </Entrance>
              ) : null}

              <Entrance index={3}>
                <SectionGrid>
                  {!isNewPlayer && bestHistory.current !== null ? (
                    <Report testID="progress-personal-best" title="Personal best">
                      <View style={styles.reportBody}>
                        <ReportRow
                          label="Best session"
                          value={formatPercent(bestHistory.current.value)}
                        />
                        <ReportRow label="Set" value={formatDayLabel(bestHistory.current.t)} />
                        <ReportRow
                          label="Standing"
                          value={
                            bestHistory.standingDays === 0
                              ? 'Today'
                              : `${bestHistory.standingDays ?? 0}d`
                          }
                        />
                        <ReportRow
                          label="Times raised"
                          value={String(bestHistory.timesBeaten)}
                          divider={false}
                        />
                      </View>
                    </Report>
                  ) : null}

                  {hasWorkoutData ? (
                    <Report testID="progress-workouts" title="Workout completion">
                      <View style={styles.reportBody}>
                        <ReportRow
                          label={`Done (last ${WORKOUT_RECENT_LIMIT})`}
                          value={`${workoutAnalytics.completedInstances}/${workoutAnalytics.loadedInstances}`}
                        />
                        <ReportRow
                          label="Rate"
                          value={
                            workoutAnalytics.completionRate === null
                              ? '—'
                              : formatPercent(workoutAnalytics.completionRate)
                          }
                        />
                        <ReportRow
                          label="Current run"
                          value={`${workoutAnalytics.currentCompletedRun}d`}
                        />
                        <ReportRow
                          label="All-time"
                          value={String(workoutAnalytics.lifetimeCompleted)}
                          divider={false}
                        />
                        <ThemedText
                          type="caption"
                          themeColor="textSecondary"
                          testID="progress-workouts-games">
                          {workoutAnalytics.gamesCompleted} of {workoutAnalytics.gamesAssigned}{' '}
                          workout games finished · longest run{' '}
                          {workoutAnalytics.longestCompletedRun}d
                        </ThemedText>
                      </View>
                    </Report>
                  ) : null}
                </SectionGrid>
              </Entrance>

              <Entrance index={4}>
                <SectionGrid>
                  {!isNewPlayer ? (
                    <Report testID="progress-categories" title="Category comparison">
                      <View style={styles.reportBody}>
                        {categoryComparison.rows.map((row, index) => (
                          <ReportRow
                            key={row.domain}
                            label={row.domain}
                            icon={<DomainEmblem domain={row.domain} size={24} />}
                            hint={`${row.sessions}× in ${WINDOW_LABELS[windowKey]}${row.avgNormalized !== null ? ` · avg ${formatPercent(row.avgNormalized)}` : ''}`}
                            value={`${row.rating === null ? '—' : row.rating}${row.movement !== 0 ? ` ${directionArrow(row.direction)} ${formatSigned(row.movement)}` : ''}`}
                            onPress={() =>
                              router.push(`/progress-domain?domain=${encodeURIComponent(row.domain)}`)
                            }
                            testID={`progress-category-${domainSlug(row.domain)}`}
                            divider={index < categoryComparison.rows.length - 1}
                          />
                        ))}
                      </View>
                    </Report>
                  ) : null}

                  {!isNewPlayer && breadth.groups.length > 0 ? (
                    <Report testID="progress-cooccurrence" title="Daily breadth">
                      <View style={styles.reportBody}>
                        {breadth.groups.map((group, index) => (
                          <ReportRow
                            key={group.breadth}
                            testID={`progress-cooccurrence-breadth-${group.breadth}`}
                            label={`${group.breadth} domain${group.breadth === 1 ? '' : 's'} / day`}
                            value={`${plural(group.days, 'day')} · ${
                              group.avgNormalized === null
                                ? '—'
                                : formatPercent(group.avgNormalized)
                            } avg`}
                            divider={index < breadth.groups.length - 1}
                          />
                        ))}
                      </View>
                    </Report>
                  ) : null}
                </SectionGrid>
              </Entrance>

              <MasteryInsights />
            </View>
          ) : null}
        </>
      )}
    </ScreenShell>
  );
}

/** Flat-2D geometric domain emblem backed by `assets/artwork/<domain>.png`. */
function DomainEmblem({
  domain,
  size = 28,
  testID,
}: {
  domain: string;
  size?: number;
  testID?: string;
}) {
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const key = domainKeyFor(domain);
  const family = key ? DomainColors[scheme][key] : null;
  if (!key) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: Radii.small,
          backgroundColor: theme.surfaceSunken,
        }}
      />
    );
  }
  return (
    <View
      style={[
        styles.emblemFrame,
        {
          width: size + 6,
          height: size + 6,
          backgroundColor: family ? family.soft : theme.surfaceSunken,
        },
      ]}
      testID={testID}>
      <DomainArtwork name={key} size={size} />
    </View>
  );
}

/** Calm emerald rounded-square heatmap (up to 12 weeks × 7 days). */
export function ActivityHeatmap({
  days,
  maxCount,
  testID,
}: {
  days: readonly CalendarDay[];
  maxCount: number;
  testID?: string;
}) {
  const theme = useTheme();
  const totalSessions = days.reduce((sum, day) => sum + day.count, 0);
  const activeDays = days.filter((day) => day.count > 0).length;
  const summary =
    days.length === 0
      ? 'No activity in this view'
      : `${activeDays} of ${days.length} days active, ${plural(totalSessions, 'session')}`;

  // Group chronologically into columns of 7 days (up to 12 weeks).
  const columns: CalendarDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    columns.push(days.slice(i, i + 7));
  }

  return (
    <View testID="progress-heatmap">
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
                      : {
                          backgroundColor: theme.success,
                          opacity: emeraldOpacity(intensity),
                        },
                  ]}
                />
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

function ConsistencyRail({
  consistency,
  days,
  windowLabel,
}: {
  consistency: ProgressConsistency;
  days: readonly CalendarDay[];
  windowLabel: string;
}) {
  const theme = useTheme();
  const railDays = days.slice(-CONSISTENCY_RAIL_DAYS);
  const maxCount = Math.max(1, ...railDays.map((day) => day.count));
  const railSessions = railDays.reduce((sum, day) => sum + day.count, 0);
  const railActive = railDays.filter((day) => day.hasSession).length;
  const railSummary = `${plural(railSessions, 'session')} across ${plural(railActive, 'active day')} in the last ${railDays.length} days`;
  return (
    <View testID="progress-consistency" style={styles.stack}>
      <View
        style={styles.consistencyRail}
        accessible
        accessibilityRole="image"
        accessibilityLabel={railSummary}>
        {railDays.map((day) => {
          const intensity = day.count / maxCount;
          return (
            <View
              key={day.dateKey}
              style={[
                styles.railCell,
                intensity <= 0
                  ? { backgroundColor: theme.surfaceSunken }
                  : { backgroundColor: theme.success, opacity: emeraldOpacity(intensity) },
              ]}
            />
          );
        })}
      </View>
      <ThemedText type="caption" themeColor="textSecondary">
        {plural(consistency.sessions, 'session')} · {plural(consistency.activeDays, 'active day')}{' '}
        in {windowLabel}
      </ThemedText>
    </View>
  );
}

function ProgressNarrative({
  movement,
  nextConsideration,
  windowLabel,
}: {
  movement: ProgressMovement;
  nextConsideration: NextConsideration | null;
  windowLabel: string;
}) {
  const movementTone: 'successText' | 'dangerText' | 'textSecondary' =
    movement.direction === 'up'
      ? 'successText'
      : movement.direction === 'down'
        ? 'dangerText'
        : 'textSecondary';

  return (
    <View testID="progress-answers" style={styles.answers}>
      <Report testID="progress-movement" title="Recent trend">
        <View style={styles.reportBody}>
          <ThemedText type="headline" themeColor={movementTone}>
            {movementHeadline(movement)}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {movement.sampleSize === 0
              ? 'Complete a session to track recent form.'
              : movement.sampleSize === 1
                ? 'One session recorded so far.'
                : `${plural(movement.sampleSize, 'session')} in ${windowLabel}`}
          </ThemedText>
        </View>
      </Report>

      <Report testID="progress-focus" title="Suggested next">
        {nextConsideration ? (
          <ReportRow
            testID="progress-focus-action"
            label={nextConsideration.domain}
            icon={<DomainEmblem domain={nextConsideration.domain} size={24} />}
            hint={nextConsiderationCopy(nextConsideration)}
            onPress={() =>
              router.push(`/progress-domain?domain=${encodeURIComponent(nextConsideration.domain)}`)
            }
            accessibilityHint="Open this domain's recorded history"
            divider={false}
          />
        ) : (
          <View style={styles.reportBody}>
            <ThemedText type="bodySmall" themeColor="textSecondary">
              Nothing to suggest yet.
            </ThemedText>
          </View>
        )}
      </Report>
    </View>
  );
}

function movementHeadline(movement: ProgressMovement): string {
  if (movement.status === 'empty') {
    return 'No sessions in this window';
  }
  if (movement.status === 'insufficient') {
    return 'One result so far';
  }
  const delta = Math.round((movement.delta ?? 0) * 100);
  if (movement.comparison === 'first-to-latest') {
    return delta === 0
      ? 'Holding steady since your first session'
      : `${formatSigned(delta)} pts since your first session`;
  }
  return delta === 0
    ? 'Matching your lifetime average'
    : `${formatSigned(delta)} pts vs lifetime average`;
}

function nextConsiderationCopy(next: NextConsideration): string {
  if (next.reason === 'not-trained') {
    return 'Not trained in this window';
  }
  if (next.reason === 'not-recent') {
    return `Last trained ${formatDaysSince(next.daysSinceUpdate)}`;
  }
  return `${plural(next.sessionsInWindow, 'session')} · least practiced`;
}

const HERO_RING_SIZE = 68;

function DomainRatingRow({ insight, divider }: { insight: DomainInsight; divider: boolean }) {
  const unseen = insight.status === 'unseen';
  const slug = domainSlug(insight.domain);
  const statusLine = unseen
    ? 'Untrained'
    : insight.status === 'stale'
      ? `Last trained ${formatDaysSince(insight.daysSinceUpdate)}`
      : formatDaysSince(insight.daysSinceUpdate);
  const movement =
    insight.windowMovement !== 0
      ? `${directionArrow(insight.direction)} ${formatSigned(insight.windowMovement)}`
      : null;
  const movementTone: 'successText' | 'dangerText' | 'textSecondary' =
    insight.direction === 'up'
      ? 'successText'
      : insight.direction === 'down'
        ? 'dangerText'
        : 'textSecondary';
  return (
    <ReportRow
      testID={`progress-domain-${slug}`}
      icon={<DomainEmblem domain={insight.domain} size={26} testID={`progress-domain-emblem-${slug}`} />}
      label={insight.domain}
      hint={statusLine}
      divider={divider}
      onPress={() => router.push(`/progress-domain?domain=${encodeURIComponent(insight.domain)}`)}
      accessibilityLabel={`${insight.domain}, ${
        unseen ? 'untrained' : `rating ${insight.rating}`
      }${movement ? `, ${movement} in this window` : ''}`}
      trailing={
        <View style={styles.domainValueRow}>
          <ThemedText
            type="numeral"
            testID={`progress-domain-value-${slug}`}
            themeColor={unseen ? 'textMuted' : 'text'}>
            {insight.rating === null ? '—' : insight.rating}
          </ThemedText>
          {movement ? (
            <ThemedText type="label" themeColor={movementTone}>
              {movement}
            </ThemedText>
          ) : null}
        </View>
      }
    />
  );
}

function BalancePair({
  most,
  least,
  total,
}: {
  most: DomainSessionShare;
  least: DomainSessionShare | null;
  total: number;
}) {
  return (
    <View testID="progress-balance-insights">
      <ReportRow
        label="Most trained"
        value={most.domain}
        hint={`${plural(most.sessions, 'session')} · ${formatPercent(total > 0 ? most.share : 0)}`}
        icon={<DomainEmblem domain={most.domain} size={24} />}
        divider={least !== null}
      />
      {least ? (
        <ReportRow
          label="Least practiced"
          value={least.domain}
          hint={`${plural(least.sessions, 'session')} · ${formatPercent(total > 0 ? least.share : 0)}`}
          icon={<DomainEmblem domain={least.domain} size={24} />}
          divider={false}
        />
      ) : null}
    </View>
  );
}

/** Current canonical Overall Rating hero card. */
export function CompositeCard({
  composite,
  trend,
  testID,
  empty = false,
}: {
  composite: CompositeExplanation;
  trend?: { text: string; tone: 'successText' | 'dangerText' | 'textSecondary' } | null;
  testID?: string;
  empty?: boolean;
}) {
  const trained = composite.domains.filter((d) => d.status !== 'unseen').length;
  const total = composite.domains.length;
  const trainedShare = total > 0 ? trained / total : 0;
  return (
    <Card variant="outlined" testID="progress-composite-card" padding="md">
      <View testID={testID} style={styles.stack}>
        <View style={styles.compositeRow}>
          <View style={styles.compositeValue}>
            <ThemedText type="label" themeColor="textSecondary">
              {empty ? 'Starting overall rating' : 'Overall Rating'}
            </ThemedText>
            <ThemedText
              type="numeralXl"
              testID={testID ? `${testID}-value` : undefined}
              accessibilityLabel={`${empty ? 'Starting overall' : 'Overall'} rating ${composite.composite}`}>
              {composite.composite}
            </ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              {trained} of {total} domains trained
              {composite.staleDomains > 0 ? ` · ${composite.staleDomains} stale` : ''}
            </ThemedText>
          </View>
          {!empty ? (
            <ProgressRing
              value={trainedShare}
              size={HERO_RING_SIZE}
              tone="accent"
              label={`${trained} of ${total} domains trained`}
              testID={testID ? `${testID}-ring` : undefined}
            />
          ) : null}
        </View>
        {trend ? (
          <ThemedText
            type="caption"
            themeColor={trend.tone}
            testID={testID ? `${testID}-trend` : undefined}>
            Recent form: {trend.text}
          </ThemedText>
        ) : null}
      </View>
    </Card>
  );
}

export function RecentVsLifetimeCard({
  rvl,
  windowLabel,
  rollingLatest = null,
  testID,
}: {
  rvl: RecentVsLifetime;
  windowLabel: string;
  rollingLatest?: number | null;
  testID?: string;
}) {
  const avg = rvl.recentAvgNormalized;
  const delta = rvl.deltaAvgNormalized;
  const hasRecent = rvl.recentCount > 0;
  const deltaTone: 'successText' | 'dangerText' | 'textSecondary' =
    delta === null
      ? 'textSecondary'
      : delta > 0
        ? 'successText'
        : delta < 0
          ? 'dangerText'
          : 'textSecondary';
  const accuracyTone: 'successText' | 'dangerText' | 'textSecondary' =
    rvl.deltaAvgAccuracy === null
      ? 'textSecondary'
      : rvl.deltaAvgAccuracy > 0
        ? 'successText'
        : rvl.deltaAvgAccuracy < 0
          ? 'dangerText'
          : 'textSecondary';
  const reactionTone: 'successText' | 'dangerText' | 'textSecondary' =
    rvl.deltaAvgReactionMs === null
      ? 'textSecondary'
      : rvl.deltaAvgReactionMs < 0
        ? 'successText'
        : rvl.deltaAvgReactionMs > 0
          ? 'dangerText'
          : 'textSecondary';

  return (
    <Report
      testID="progress-rvl-card"
      title="Recent vs lifetime"
      action={<Badge label={windowLabel} tone="info" size="sm" />}>
      <View testID={testID} style={styles.reportBody}>
        <ReportRow
          label="Average"
          hint={`${windowLabel} vs all time`}
          value={`${hasRecent ? formatPercent(avg ?? 0) : '—'} · ${formatPercent(rvl.lifetimeAvgNormalized)}`}
          trailing={
            delta === null ? undefined : (
              <ThemedText type="label" themeColor={deltaTone}>
                {`${formatSigned(Math.round((delta ?? 0) * 100))} pts`}
              </ThemedText>
            )
          }
          divider={rvl.lifetimeAvgAccuracy !== null || rvl.lifetimeAvgReactionMs !== null}
        />
        {rvl.lifetimeAvgAccuracy !== null ? (
          <ReportRow
            label="Accuracy"
            hint={`${windowLabel} vs all time`}
            value={`${rvl.recentAvgAccuracy === null ? '—' : formatPercent(rvl.recentAvgAccuracy)} · ${formatPercent(rvl.lifetimeAvgAccuracy)}`}
            trailing={
              rvl.deltaAvgAccuracy === null ? undefined : (
                <ThemedText type="label" themeColor={accuracyTone}>
                  {`${formatSigned(Math.round((rvl.deltaAvgAccuracy ?? 0) * 100))} pts`}
                </ThemedText>
              )
            }
            divider={rvl.lifetimeAvgReactionMs !== null}
          />
        ) : null}
        {rvl.lifetimeAvgReactionMs !== null ? (
          <ReportRow
            label="Reaction"
            hint={`${windowLabel} vs all time`}
            value={`${rvl.recentAvgReactionMs === null ? '—' : formatMs(rvl.recentAvgReactionMs)} · ${formatMs(rvl.lifetimeAvgReactionMs)}`}
            trailing={
              rvl.deltaAvgReactionMs === null ? undefined : (
                <ThemedText type="label" themeColor={reactionTone}>
                  {`${formatSigned(Math.round(rvl.deltaAvgReactionMs))}ms`}
                </ThemedText>
              )
            }
            divider={false}
          />
        ) : null}
        {rollingLatest !== null ? (
          <ThemedText type="caption" themeColor="textSecondary" testID={`${testID}-rolling`}>
            5-session rolling average: {formatPercent(rollingLatest)}
          </ThemedText>
        ) : null}
        {!hasRecent ? (
          <ThemedText type="caption" themeColor="textSecondary">
            No sessions in this window yet.
          </ThemedText>
        ) : null}
      </View>
    </Report>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.one,
  },
  windowRow: {
    gap: Spacing.one,
  },
  sectionCard: {
    gap: Spacing.two,
  },
  activityHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    flexWrap: 'wrap',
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
  compositeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    flexWrap: 'wrap',
  },
  compositeValue: {
    flex: 1,
    minWidth: 140,
    gap: Spacing.half,
  },
  emblemFrame: {
    borderRadius: Radii.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportBody: {
    gap: Spacing.two,
    paddingTop: Spacing.two,
  },
  stack: {
    gap: Spacing.two,
  },
  consistencyRail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.half,
  },
  railCell: {
    width: 14,
    height: 14,
    borderRadius: Radii.extraSmall,
  },
  answers: {
    gap: Spacing.three,
  },
  domainValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
    flexShrink: 0,
  },
  pbBadge: {
    borderRadius: Radii.pill,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
  },
});
