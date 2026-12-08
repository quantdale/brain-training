/**
 * Activity calendar — `/progress-activity` (Atelier Light & Dark).
 *
 * Full-frequency view over 182 days (~26 weeks) with a calm emerald activity
 * heatmap, training rhythm, session frequency buckets, a single weekday bar
 * chart (no duplicate weekday row list), and monthly totals.
 */

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import {
  activeRuns,
  activityFrequencyBuckets,
  buildActivityCalendar,
  daysSinceLastSession,
  loadProgressSnapshot,
  monthlyActivity,
  weekdayDistribution,
  type CalendarDay,
  type ProgressSnapshot,
} from '@/analytics';
import { formatDateKeyLabel, plural } from '@/analytics/format';
import { LabeledBars } from '@/components/progress-charts';
import { ScreenShell } from '@/components/screen-shell';
import { StateCard } from '@/components/shell';
import { ThemedText } from '@/components/themed-text';
import {
  BackLink,
  Card,
  Entrance,
  ListRow,
  Report,
  ReportRow,
  SectionGrid,
  Skeleton,
  SkeletonText,
  useSafeBack,
} from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import type { AppDatabase } from '@/db';
import { useDbData } from '@/hooks/use-db-data';
import { useTheme } from '@/hooks/use-theme';

const CALENDAR_DAYS = 182; // ~26 weeks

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

function emeraldOpacity(intensity: number): number {
  if (intensity <= 0) return 0;
  if (intensity < 0.34) return 0.32;
  if (intensity < 0.67) return 0.58;
  if (intensity < 0.9) return 0.8;
  return 1;
}

export default function ProgressActivityScreen() {
  const { width, fontScale } = useWindowDimensions();
  const stackedSummary = width < 360 || fontScale >= 1.5;
  const goBack = useSafeBack('/progress');
  const [refreshKey, setRefreshKey] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setNowMs(Date.now());
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(load, [refreshKey], EMPTY);
  const retry = useCallback(() => setRefreshKey((k) => k + 1), []);

  const calendar = useMemo(
    () => buildActivityCalendar(data.sessions, CALENDAR_DAYS, nowMs),
    [data.sessions, nowMs],
  );
  const buckets = useMemo(() => activityFrequencyBuckets(calendar), [calendar]);
  const daysSinceLast = useMemo(
    () => daysSinceLastSession(data.sessions, nowMs),
    [data.sessions, nowMs],
  );

  const runs = useMemo(() => activeRuns(calendar), [calendar]);
  const weekdays = useMemo(() => weekdayDistribution(calendar), [calendar]);
  const months = useMemo(() => monthlyActivity(calendar), [calendar]);

  const maxCount = calendar.busiest?.count ?? 0;

  return (
    <ScreenShell>
      <BackLink testID="progress-activity-back" onPress={goBack} />

      <ThemedText type="title" testID="progress-activity-title">
        Activity
      </ThemedText>

      {!loaded ? (
        <>
          <Skeleton height={160} testID="progress-activity-loading" />
          <SkeletonText lines={3} testID="progress-activity-loading-text" />
        </>
      ) : error ? (
        <StateCard
          variant="error"
          title="Couldn't load activity"
          message="Your training history is unavailable right now."
          testID="progress-activity-error"
          action={{ label: 'Try again', onPress: retry }}
        />
      ) : calendar.totalSessions === 0 ? (
        <StateCard
          variant="empty"
          title="No activity in this view"
          message="No completed sessions in the last 182 days. Play a game to add a training day."
          testID="progress-activity-empty"
          action={{ label: 'Browse games', onPress: () => router.replace('/games') }}
        />
      ) : (
        <>
          <Card
            style={styles.evidenceCard}
            variant="outlined"
            padding="md"
            testID="progress-activity-summary">
            <View
              style={[styles.summaryRow, stackedSummary && styles.summaryStacked]}
              testID="progress-activity-summary-layout">
              <SummaryStat label="Sessions" value={String(calendar.totalSessions)} />
              <SummaryStat label="Active days" value={String(calendar.activeDays)} />
            </View>
            <ThemedText type="caption" themeColor="textSecondary" testID="progress-activity-share">
              {calendar.activeDays} of {CALENDAR_DAYS} days active (
              {Math.round((calendar.activeDays / CALENDAR_DAYS) * 100)}%). Last session{' '}
              {daysSinceLast === 0
                ? 'today'
                : `${daysSinceLast ?? '—'} ${daysSinceLast === 1 ? 'day' : 'days'} ago`}
              .
            </ThemedText>
          </Card>

          <Entrance index={1}>
            <Card style={styles.evidenceCard} testID="progress-activity-heatmap">
              <ThemedText type="headline">Training days</ThemedText>
              <FullEmeraldHeatmap
                days={calendar.days}
                maxCount={maxCount}
                testID="progress-activity-calendar"
              />
            </Card>
          </Entrance>

          <Report title="Training rhythm" testID="progress-activity-runs">
            <ReportRow
              label="Sessions per active day"
              value={calendar.avgPerActiveDay > 0 ? calendar.avgPerActiveDay.toFixed(1) : '—'}
              divider
            />
            <ReportRow label="Current run" value={`${runs.current}d`} divider />
            <ReportRow label="Longest run" value={`${runs.longest}d`} divider={false} />
            {calendar.busiest ? (
              <ThemedText type="caption" themeColor="textSecondary">
                Busiest day: {formatDateKeyLabel(calendar.busiest.dateKey)} ·{' '}
                {plural(calendar.busiest.count, 'session')}
              </ThemedText>
            ) : null}
          </Report>

          <Entrance index={2}>
            <SectionGrid>
              <Card style={styles.evidenceCard} testID="progress-activity-distribution">
                <ThemedText type="headline">Frequency</ThemedText>
                <View style={styles.rows}>
                  {buckets.map((b) => (
                    <ListRow
                      key={b.perDay}
                      title={`${b.perDay} session${b.perDay === 1 ? '' : 's'} / day`}
                      meta={`${b.days}×`}
                      testID={`progress-activity-bucket-${b.perDay}`}
                    />
                  ))}
                </View>
              </Card>

              <Card style={styles.evidenceCard} testID="progress-activity-weekdays">
                <ThemedText type="headline">Weekday pattern</ThemedText>
                <LabeledBars
                  testID="progress-activity-weekday-bars"
                  bars={weekdays.map((w) => ({
                    key: String(w.weekday),
                    label: w.label,
                    value: w.sessions,
                  }))}
                  formatValue={(v) => `${v}×`}
                  summary={`Sessions by weekday. ${weekdays.map((w) => `${w.label} ${w.sessions}`).join(', ')}.`}
                />
              </Card>
            </SectionGrid>
          </Entrance>

          {months.length > 0 ? (
            <Entrance index={3}>
              <Card style={styles.evidenceCard} testID="progress-activity-monthly">
                <ThemedText type="headline">By month</ThemedText>
                <View style={styles.rows}>
                  {months.map((m) => (
                    <ListRow
                      key={m.monthKey}
                      title={new Intl.DateTimeFormat(undefined, {
                        month: 'long',
                        year: 'numeric',
                        timeZone: 'UTC',
                      }).format(new Date(`${m.monthKey}-01T00:00:00Z`))}
                      subtitle={plural(m.activeDays, 'active day')}
                      meta={plural(m.sessions, 'session')}
                      testID={`progress-activity-month-${m.monthKey}`}
                    />
                  ))}
                </View>
              </Card>
            </Entrance>
          ) : null}
        </>
      )}
    </ScreenShell>
  );
}

function FullEmeraldHeatmap({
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
  const summary = `${activeDays} of ${days.length} days active, ${plural(totalSessions, 'session')}`;

  // Show the most recent 12 weeks as crisp emerald rounded-square columns.
  const recentDays = days.slice(-84);
  const columns: CalendarDay[][] = [];
  for (let i = 0; i < recentDays.length; i += 7) {
    columns.push(recentDays.slice(i, i + 7));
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

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="numeral">{value}</ThemedText>
      <ThemedText type="bodySmall" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  evidenceCard: { gap: Spacing.two },
  summaryStacked: { flexDirection: 'column' },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  stat: {
    flex: 1,
    gap: Spacing.half,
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
  rows: {
    gap: Spacing.two,
  },
});
