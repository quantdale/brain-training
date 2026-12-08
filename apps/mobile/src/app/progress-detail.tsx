/**
 * Training history — `/progress-detail` (Atelier Light & Dark).
 *
 * Consolidated deep-linkable training ledger: best session performance,
 * per-domain rating history (with flat-2D emblems), all-time game records
 * (via `resolveGameMetadata`), and recent sessions. Redundant trend charts
 * live in `/progress-domain` and `/progress-game`.
 */

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildNormalizedBestHistory } from '@/analytics';
import { formatDayLabel, formatPercent, plural } from '@/analytics/format';
import { DomainArtwork } from '@/components/discovery/domain-artwork';
import { ScreenShell } from '@/components/screen-shell';
import { StateCard } from '@/components/shell';
import { domainKeyFor, domainSlug } from '@/components/shell/domain';
import { ThemedText } from '@/components/themed-text';
import {
  BackLink,
  Badge,
  Button,
  Card,
  Entrance,
  HAIRLINE,
  Report,
  ReportRow,
  Skeleton,
  SkeletonText,
  useSafeBack,
} from '@/components/ui';
import { DomainColors, Radii, Spacing } from '@/constants/theme';
import type { AppDatabase, GameAggregate, GameSessionRecord, RatingHistoryEntry } from '@/db';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useDbData } from '@/hooks/use-db-data';
import { useTheme } from '@/hooks/use-theme';
import { resolveGameMetadata } from '@/registry/registry';

const HISTORY_LIMIT = 120;
const PER_DOMAIN_SHOWN = 12;
const RECENT_LIMIT = 10;
const ANALYTICS_WINDOW = 120;

interface ProgressDetailData {
  history: RatingHistoryEntry[];
  aggregates: GameAggregate[];
  recent: GameSessionRecord[];
}

async function loadProgressDetail(db: AppDatabase): Promise<ProgressDetailData> {
  const throughMs = Date.now();
  const [history, aggregates, recent] = await Promise.all([
    db.ratings.getHistory(HISTORY_LIMIT, throughMs),
    db.sessions.getAggregates(throughMs),
    db.sessions.listRecent(ANALYTICS_WINDOW, throughMs),
  ]);
  return { history, aggregates, recent };
}

const EMPTY: ProgressDetailData = { history: [], aggregates: [], recent: [] };

export default function ProgressDetailScreen() {
  const goBack = useSafeBack('/progress');
  const [refreshKey, setRefreshKey] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setNowMs(Date.now());
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(loadProgressDetail, [refreshKey], EMPTY);
  const retry = useCallback(() => setRefreshKey((k) => k + 1), []);

  const bestHistory = useMemo(
    () => buildNormalizedBestHistory(data.recent, nowMs),
    [data.recent, nowMs],
  );
  const recordedGameLabel = (sessionId: string | null | undefined) => {
    const session = data.recent.find((entry) => entry.id === sessionId);
    return session ? resolveGameMetadata(session.gameId)?.name ?? session.gameId : 'Recorded session';
  };

  const byDomain = new Map<string, RatingHistoryEntry[]>();
  for (const entry of data.history) {
    const list = byDomain.get(entry.domain);
    if (list) {
      list.push(entry);
    } else {
      byDomain.set(entry.domain, [entry]);
    }
  }
  const domainNames = [...byDomain.keys()].sort();

  return (
    <ScreenShell>
      <BackLink testID="progress-detail-back" onPress={goBack} />

      <View style={styles.header}>
        <ThemedText type="title" testID="progress-detail-title">
          Training history
        </ThemedText>
      </View>

      {!loaded ? (
        <>
          <Skeleton height={160} testID="progress-detail-loading" />
          <SkeletonText lines={3} testID="progress-detail-loading-text" />
        </>
      ) : error ? (
        <StateCard
          variant="error"
          title="Couldn't load history"
          message="Your progress data is unavailable right now."
          testID="progress-detail-error"
          action={{ label: 'Try again', onPress: retry }}
        />
      ) : (
        <>
          {data.recent.length === 0 && data.history.length === 0 && data.aggregates.length === 0 ? (
            <Button
              variant="secondary"
              label="Browse games"
              testID="progress-detail-browse-empty"
              onPress={() => router.replace('/games')}
            />
          ) : null}

          <ThemedText type="caption" themeColor="textSecondary" testID="progress-detail-scope">
            Latest {plural(data.recent.length, 'session')} and{' '}
            {plural(data.history.length, 'rating update')} (up to {ANALYTICS_WINDOW}).
          </ThemedText>

          {bestHistory.current !== null ? (
            <Entrance index={0}>
              <Card
                style={styles.evidenceCard}
                variant="outlined"
                padding="md"
                testID="progress-detail-pb">
                <View style={styles.cardHeader} testID="progress-detail-pb-header">
                  <ThemedText type="eyebrow" themeColor="textSecondary">
                    Best session performance
                  </ThemedText>
                  <Badge label={plural(data.recent.length, 'session')} tone="info" size="sm" />
                </View>
                <View style={styles.heroRow}>
                  <ThemedText type="headline">
                    {formatPercent(bestHistory.current.value)}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary" style={styles.heroContext}>
                    {recordedGameLabel(bestHistory.current.sessionId)} ·{' '}
                    {formatDayLabel(bestHistory.current.t)}
                  </ThemedText>
                </View>
                {bestHistory.events.length > 1 ? (
                  <View style={styles.rows}>
                    {bestHistory.events.slice(-5).map((event, index) => (
                      <ReportRow
                        key={`${event.t}-${event.value}`}
                        label={recordedGameLabel(event.sessionId)}
                        hint={formatDayLabel(event.t)}
                        value={formatPercent(event.value)}
                        divider={index < Math.min(bestHistory.events.length, 5) - 1}
                        testID={`progress-detail-pb-${event.t}`}
                      />
                    ))}
                  </View>
                ) : null}
              </Card>
            </Entrance>
          ) : null}

          <Entrance index={1}>
            <Report testID="progress-detail-domains" title="Domain history">
              {domainNames.length > 0 ? (
                <View style={styles.rows}>
                  {domainNames.map((domain) => (
                    <DomainHistory key={domain} domain={domain} entries={byDomain.get(domain)!} />
                  ))}
                </View>
              ) : (
                <ThemedText
                  type="bodySmall"
                  themeColor="textSecondary"
                  testID="progress-detail-domains-empty">
                  Play a game to build a per-domain trend.
                </ThemedText>
              )}
            </Report>
          </Entrance>

          <Entrance index={2}>
            <Card style={styles.evidenceCard} testID="progress-detail-games">
              <ThemedText type="headline">Game records</ThemedText>
              {data.aggregates.length > 0 ? (
                <View style={styles.rows}>
                  {data.aggregates.map((a, index) => (
                    <ReportRow
                      key={a.gameId}
                      label={resolveGameMetadata(a.gameId)?.name ?? a.gameId}
                      hint={`Last played ${formatDayLabel(a.lastCompletedAt)}`}
                      value={`${a.count}× · best ${Math.round(a.bestNormalized * 100)}%`}
                      onPress={() => router.push(`/game-detail/${a.gameId}`)}
                      accessibilityHint="Open game details"
                      divider={index < data.aggregates.length - 1}
                      testID={`progress-detail-game-${a.gameId}`}
                    />
                  ))}
                </View>
              ) : (
                <ThemedText
                  type="bodySmall"
                  themeColor="textSecondary"
                  testID="progress-detail-games-empty">
                  Your records will show up here after a session.
                </ThemedText>
              )}
            </Card>
          </Entrance>

          <Entrance index={3}>
            <Card style={styles.evidenceCard} testID="progress-detail-sessions">
              <ThemedText type="headline">Recent sessions</ThemedText>
              {data.recent.length > 0 ? (
                <View style={styles.rows}>
                  {data.recent.slice(0, RECENT_LIMIT).map((session, index) => (
                    <ReportRow
                      key={session.id}
                      label={`${resolveGameMetadata(session.gameId)?.name ?? session.gameId} · ${formatDayLabel(session.completedAt)}`}
                      value={`${Math.round(session.normalizedResult * 100)}%`}
                      onPress={() => router.push(`/results?id=${session.id}`)}
                      accessibilityHint="Open session results"
                      divider={index < Math.min(data.recent.length, RECENT_LIMIT) - 1}
                      testID={`progress-detail-session-${session.id}`}
                    />
                  ))}
                </View>
              ) : (
                <ThemedText
                  type="bodySmall"
                  themeColor="textSecondary"
                  testID="progress-detail-sessions-empty">
                  Your latest sessions will show up here.
                </ThemedText>
              )}
            </Card>
          </Entrance>
        </>
      )}
    </ScreenShell>
  );
}

function DomainHistory({
  domain,
  entries,
}: {
  domain: string;
  entries: readonly RatingHistoryEntry[];
}) {
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const key = domainKeyFor(domain);
  const family = key ? DomainColors[scheme][key] : null;
  const slug = domainSlug(domain);
  const [expanded, setExpanded] = useState(false);
  const chronological = [...entries].reverse();
  const shownLimit = expanded ? PER_DOMAIN_SHOWN : 3;
  const hiddenCount = Math.max(0, chronological.length - shownLimit);
  const shown = chronological.slice(-shownLimit);
  const latest = entries[0];
  return (
    <View
      style={[styles.domainBlock, { borderBottomColor: theme.border }]}
      testID={`progress-detail-domain-${slug}`}>
      <ReportRow
        label={domain}
        value={latest ? String(latest.ratingAfter) : '—'}
        icon={
          key ? (
            <View
              style={[
                styles.emblemFrame,
                { backgroundColor: family ? family.soft : theme.surfaceSunken },
              ]}>
              <DomainArtwork name={key} size={22} />
            </View>
          ) : (
            <View
              style={[
                styles.domainDot,
                { backgroundColor: family ? family.base : theme.borderStrong },
              ]}
            />
          )
        }
        onPress={() => router.push(`/progress-domain?domain=${encodeURIComponent(domain)}`)}
        accessibilityHint="Open domain details"
      />
      {latest ? (
        <ThemedText
          type="caption"
          themeColor="textSecondary"
          testID={`progress-detail-domain-latest-${slug}`}>
          Latest {latest.delta >= 0 ? '+' : ''}
          {latest.delta} · {formatDayLabel(latest.createdAt)}
        </ThemedText>
      ) : null}
      {shown.map((entry, index) => (
        <ReportRow
          key={entry.id}
          label={formatDayLabel(entry.createdAt)}
          value={`${entry.ratingAfter} (${entry.delta >= 0 ? '+' : ''}${entry.delta})`}
          divider={index < shown.length - 1}
          testID={`progress-detail-domain-entry-${entry.id}`}
        />
      ))}
      {entries.length > 3 ? (
        <Button
          variant="ghost"
          size="sm"
          testID={`progress-detail-domain-toggle-${slug}`}
          label={expanded ? 'Show fewer updates' : `Show up to ${PER_DOMAIN_SHOWN} updates`}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
        />
      ) : null}
      {hiddenCount > 0 ? (
        <ThemedText type="caption" themeColor="textSecondary">
          {hiddenCount} earlier update{hiddenCount === 1 ? '' : 's'} hidden.
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  evidenceCard: { gap: Spacing.two },
  header: {
    gap: Spacing.one,
  },
  emblemFrame: {
    width: 28,
    height: 28,
    borderRadius: Radii.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: Spacing.three,
  },
  heroContext: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0 },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rows: {
    gap: Spacing.two,
  },
  domainBlock: {
    gap: Spacing.two,
    borderBottomWidth: HAIRLINE,
    paddingVertical: Spacing.two,
  },
  domainDot: {
    width: Spacing.three,
    height: Spacing.three,
    borderRadius: Radii.pill,
  },
});
