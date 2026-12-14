/**
 * Results — `/results` (change 076 UI/UX reboot, task 4.5).
 *
 * Session result surface (WP-2H + W13 UX wave; constitution §16: headline
 * plus meaningful metrics — score, accuracy, reaction, difficulty, rating
 * movement, XP, personal records). Shows one session (by `?id=` search param,
 * else the most recent) plus rating movement from the append-only history,
 * and a list of recent sessions to switch between.
 *
 * Campaign 077: concise earned outcome, saved reward and continuation first.
 * Detailed facts use the shared responsive report rows. Personal-best feedback
 * stays once per qualifying session; workout ownership and persistence remain
 * authoritative even when this screen is reopened from history.
 */

import { finishWorkout } from '@/routing/finish-workout';
import { Crown, Sparkles } from 'lucide-react-native';
import {
  Link,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { ScreenShell } from "@/components/screen-shell";
import { parseCanonicalSessionId } from "@/routing/route-params";
import { StateCard } from "@/components/shell";
import { formatRelativeDay, performanceBand } from "@/components/shell/format";
import { formatDayLabel } from "@/analytics/format";
import { ThemedText } from "@/components/themed-text";
import {
  SessionResultRewardCard,
  type SessionResultMetric,
  type SessionResultRatingDelta,
} from "@/components/game-host/session-result-summary";
import {
  AnimatedNumber,
  BackLink,
  Badge,
  Button,
  Card,
  Confetti,
  Entrance,
  Report,
  ReportRow,
  showToast,
  useSafeBack,
} from '@/components/ui';
import { Radii, Spacing } from '@/constants/theme';
import type { AppDatabase, GameSessionRecord } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { useTheme } from "@/hooks/use-theme";
import { CORTEX_HERO_ART, getCortexDomainByCategory } from '@/reboot/artwork';
import { DisplayHead, LiveSparkPulse, MonoLabel } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { getGameDefinition, resolveGameMetadata } from "@/registry/registry";
import { DIFFICULTY_LABELS, liveAudioHaptics } from "@/sdk";
import { Fonts } from '@/theme/tokens';
import { useWorkoutResultAdvance } from "@/workout/use-workout-result-advance";
import { gameHref } from "@/workout/routing";
import { MIN_TOUCH_TARGET } from '@/components/a11y';

interface ResultsData {
  session: GameSessionRecord | null;
  recent: GameSessionRecord[];
  ratingHistory: readonly {
    sessionId: string;
    domain: string;
    delta: number;
    ratingAfter: number;
  }[];
  /**
   * True when no earlier-or-equal same-game session reaches this session's
   * normalized result — i.e. this session raised (or set) the personal best.
   * Ties keep the earliest holder, matching the analytics best-chain
   * convention. Degrades to false when the store cannot answer.
   */
  isPersonalBest: boolean;
}

/**
 * Personal-best check via the sessions COUNT pushdown: sessions matching
 * `{ gameIds, toMs: completedAt, minNormalized }` include the session
 * itself, so exactly one match means nothing earlier beat or tied it. Uses an
 * aggregate instead of paging rows, so long histories stay cheap.
 */
async function loadPersonalBest(
  db: AppDatabase,
  session: GameSessionRecord,
): Promise<boolean> {
  try {
    // Partial test doubles only implement the reads the old screen used;
    // a missing pushdown degrades to the quiet (non-PB) treatment.
    if (typeof db.sessions.countSessions !== "function") {
      return false;
    }
    // 057/065: a session cannot claim a personal best unless it is inside
    // its own comparison universe. A future-dated (clock-skewed/imported)
    // completion would otherwise be excluded by the `toMs` clamp and any
    // single earlier at-or-above session would take the badge on its behalf.
    // R1 residual: read the clock once — a completion timestamp falling
    // between two reads could flip the future-dated verdict vs the `toMs`
    // clamp and lose (or grant) the badge on a microsecond boundary.
    const now = Date.now();
    if (session.completedAt > now) {
      return false;
    }
    // 057: clamp the comparison universe to the same `now` the recent list
    // uses — a clock-skewed future-dated session must not judge itself
    // against sessions that have not happened yet from the UI's perspective.
    const atOrAbove = await db.sessions.countSessions({
      gameIds: [session.gameId],
      toMs: Math.min(session.completedAt, now),
      minNormalized: session.normalizedResult,
    });
    // 065: exactly one eligible session — the session itself — is required.
    // A count of 0 means this session fell outside its own comparison
    // universe (e.g. a future-dated completion clamped by `toMs`), and an
    // empty universe must not claim a personal best.
    return atOrAbove === 1;
  } catch {
    return false;
  }
}

function loadResults(
  db: AppDatabase,
  id: string | undefined,
  explicitInvalidId: boolean,
): Promise<ResultsData> {
  return (async () => {
    // PR-20: an explicit malformed `?id=` must never fall back to loading
    // or advancing the latest session.
    if (explicitInvalidId) {
      return EMPTY;
    }
    const throughMs = Date.now();
    const session =
      id !== undefined
        ? await db.sessions.getById(id)
        : ((await db.sessions.listRecent(1, throughMs))[0] ?? null);
    const recent = session ? await db.sessions.listRecent(20, throughMs) : [];
    // Task 9.4: Load exact rating history for selected session
    const ratingHistory = session
      ? await db.ratings.getHistoryForSession(session.id, throughMs)
      : [];
    const isPersonalBest = session
      ? await loadPersonalBest(db, session)
      : false;
    return { session, recent, ratingHistory, isPersonalBest };
  })();
}

const EMPTY: ResultsData = {
  session: null,
  recent: [],
  ratingHistory: [],
  isPersonalBest: false,
};

/**
 * Sessions already celebrated on this JS session. The results screen reloads
 * on every focus (a session may have just landed), so the guard must outlive
 * re-renders and refetches — otherwise returning to a PB result would replay
 * the success feedback. Mirrors the workout-completion card's once-per-key
 * celebration precedent.
 */
const celebratedResults = new Set<string>();

export default function ResultsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  // PR-20: distinguish an explicitly provided `?id=` (which may be malformed
  // or refer to a deleted/nonexistent session) from an omitted `?id=` (latest).
  const rawId = Array.isArray(id) ? id[0] : id;
  const hasExplicitId = rawId !== undefined;
  const parsedSessionId = hasExplicitId ? parseCanonicalSessionId(rawId) : null;
  const isMalformedId = hasExplicitId && parsedSessionId === null;
  const sessionId = hasExplicitId ? (parsedSessionId ?? undefined) : undefined;
  const theme = useTheme();
  const p = useCortexTheme();
  // Reload whenever the screen regains focus (a session may have just landed).
  const [refreshKey, setRefreshKey] = useState(0);
  // Captured once at mount: the relative-day label must not drift between
  // renders, and reading the clock during render is impure.
  const [mountedAt] = useState(() => Date.now());
  // 058: cold deep links land with an empty stack — fall back to home.
  const goBack = useSafeBack('/');
  useFocusEffect(
    useCallback(() => {
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(
    (db) => loadResults(db, sessionId, isMalformedId),
    [sessionId, isMalformedId, refreshKey],
    EMPTY,
  );
  const session = isMalformedId ? null : data.session;
  const { recent, ratingHistory, isPersonalBest } = isMalformedId ? EMPTY : data;

  // Campaign 055 honesty gate: a first-ever session is technically a best, but
  // presenting "New personal best" (or the success beat) on a weak result
  // implies success. Only a mid-band-or-better personal best earns it.
  const showPersonalBest =
    session !== null && isPersonalBest && session.normalizedResult >= 0.5;

  // Cross-feature wiring (006R hardening): advance the durable workout when this
  // session finished the current game, and surface the next game / completion.
  const {
    instance: workoutInstance,
    nextGameId,
    nextProvenance,
    completed: workoutCompleted,
    advanceError: workoutAdvanceError,
  } = useWorkoutResultAdvance(session);

  // Celebration discipline (micro-interactions R5): a personal best earns one
  // bounded, non-blocking success beat; routine completions stay quiet. The
  // sensory service honours the global toggles, so a muted device stays
  // silent while the badge still shows.
  useEffect(() => {
    if (!showPersonalBest || session === null) {
      return;
    }
    if (celebratedResults.has(session.id)) {
      return;
    }
    celebratedResults.add(session.id);
    liveAudioHaptics.feedback("success");
  }, [showPersonalBest, session]);

  // Workout-advance failure (Campaign 027): the session is saved, but the
  // leg transition did not land. Surface it once per distinct message; the
  // screen otherwise has no way to tell the player the workout is stuck.
  const advanceErrorShownRef = useRef<string | null>(null);
  useEffect(() => {
    if (workoutAdvanceError === null || advanceErrorShownRef.current === workoutAdvanceError) {
      return;
    }
    advanceErrorShownRef.current = workoutAdvanceError;
    showToast({
      title: workoutAdvanceError,
      detail: "Your session is safe — reopen the workout to continue.",
      tone: "danger",
    });
  }, [workoutAdvanceError]);

  const gameMeta = session ? resolveGameMetadata(session.gameId) : undefined;
  const game = gameMeta?.definition;
  const successorGame =
    gameMeta?.retired && gameMeta.supersededByGameId
      ? getGameDefinition(gameMeta.supersededByGameId)
      : undefined;
  // Task 9.4: ratingHistory is already filtered to the selected session

  const raw = session?.rawResult;
  const rawRecord =
    typeof raw === "object" && raw !== null && "score" in raw ? raw : null;
  const rawScore =
    rawRecord !== null &&
    typeof rawRecord.score === "number" &&
    Number.isFinite(rawRecord.score)
      ? rawRecord.score
      : null;
  const rawAccuracyRecord =
    typeof raw === "object" && raw !== null && "accuracy" in raw ? raw : null;
  const rawAccuracy =
    rawAccuracyRecord !== null &&
    typeof rawAccuracyRecord.accuracy === "number" &&
    Number.isFinite(rawAccuracyRecord.accuracy)
      ? rawAccuracyRecord.accuracy
      : null;
  const difficultyValue = session?.difficulty;
  // Player-facing label ("Normal"), never the stored slug ("normal") —
  // Campaign 026 visual-QA: the metric row mixed a lowercase slug in with
  // formatted values.
  const difficultyLevel =
    typeof difficultyValue === "object" &&
    difficultyValue !== null &&
    "level" in difficultyValue &&
    typeof difficultyValue.level === "string"
      ? (DIFFICULTY_LABELS[
          difficultyValue.level as keyof typeof DIFFICULTY_LABELS
        ] ?? difficultyValue.level)
      : "—";
  const nextGame = nextGameId ? getGameDefinition(nextGameId) : undefined;
  const domainMeta = getCortexDomainByCategory(game?.primaryCategory);
  const nextDomainMeta = nextGame ? getCortexDomainByCategory(nextGame.primaryCategory) : null;
  // NaN maps to the neutral "Session complete" band; only rendered with a session.
  const band = performanceBand(session?.normalizedResult ?? Number.NaN);
  // Celebration beat: a perfect score or a real personal best earns the
  // confetti margins; routine completions stay quiet. `Confetti` collapses to
  // nothing under reduced motion and is non-interactive (`pointerEvents="none"`).
  const celebrate = session !== null && (showPersonalBest || session.normalizedResult >= 1);
  const isStrongOrPb =
    session !== null &&
    (showPersonalBest ||
      band.label === "Outstanding" ||
      band.label === "Strong run");
  const heroArt = isStrongOrPb
    ? CORTEX_HERO_ART.achievementCrown
    : domainMeta.artwork;

  const summaryMetrics = useMemo<readonly SessionResultMetric[]>(() => {
    if (!session) return [];
    return [
      {
        label: "Score",
        value: rawScore !== null ? String(Math.round(rawScore)) : "—",
        testID: "results-metric-score",
        valueTestID: "results-metric-score-value",
      },
      {
        label: "Accuracy",
        value: rawAccuracy !== null ? `${Math.round(rawAccuracy * 100)}%` : "—",
        testID: "results-metric-accuracy",
        valueTestID: "results-metric-accuracy-value",
      },
      {
        label: "Time",
        value: `${Math.round(session.durationMs / 1000)}s`,
        testID: "results-metric-time",
        valueTestID: "results-metric-time-value",
      },
      {
        label: "Difficulty",
        value: difficultyLevel,
        testID: "results-metric-difficulty",
        valueTestID: "results-metric-difficulty-value",
      },
    ];
  }, [session, rawScore, rawAccuracy, difficultyLevel]);

  const summaryRatingDeltas = useMemo<readonly SessionResultRatingDelta[]>(
    () =>
      ratingHistory.map((h) => ({
        domain: h.domain,
        delta: h.delta,
        ratingAfter: h.ratingAfter,
        testID: `results-rating-delta-${h.domain
          .replace(/[^a-z]/gi, "")
          .toLowerCase()}`,
      })),
    [ratingHistory],
  );

  return (
    <ScreenShell>
      <BackLink testID="results-back" onPress={goBack} />

      <ThemedText type="headline" testID="results-title">
        Results
      </ThemedText>

      {isMalformedId ? (
        <StateCard
          variant="empty"
          title="Session not found"
          message="This result link is invalid or the session is no longer on this device."
          testID="results-invalid-id"
          action={{
            label: "Back to Home",
            onPress: () => router.replace("/"),
            accessibilityLabel: "Back to Home",
          }}
        />
      ) : !loaded ? (
        <StateCard
          variant="loading"
          title="Loading…"
          message="Fetching your session results."
          testID="results-loading"
        />
      ) : error ? (
        <StateCard
          variant="error"
          title="Couldn't load results"
          message="This session's data is unavailable right now."
          testID="results-error"
          action={{ label: "Try again", onPress: () => setRefreshKey((k) => k + 1) }}
        />
      ) : session ? (
        <>
          <Entrance index={0}>
            <View style={styles.summaryRoot}>
              {/* CORTEX Observatory Result Hero */}
              <View
                testID="results-summary"
                accessibilityLiveRegion="polite"
                style={[
                  styles.heroCard,
                  {
                    backgroundColor: p.stage,
                    borderColor: isStrongOrPb ? p.brass : p.stageBorder,
                  },
                ]}>
                {celebrate ? (
                  <Confetti
                    seed={`results-${session.id}`}
                    count={isPersonalBest ? 22 : 16}
                    height={180}
                  />
                ) : null}

                <View style={styles.heroTopRow}>
                  <View style={styles.heroPlate}>
                    {isStrongOrPb ? (
                      <Crown size={13} color={p.brass} strokeWidth={2.4} />
                    ) : (
                      <LiveSparkPulse color={p.phosphor} size={6} />
                    )}
                    <MonoLabel color={isStrongOrPb ? p.brass : p.phosphor} size={10}>
                      {showPersonalBest
                        ? "PERSONAL BEST"
                        : `${domainMeta.chapter} / ${domainMeta.category}`}
                    </MonoLabel>
                  </View>
                  <Text
                    testID="results-timestamp"
                    style={[
                      styles.timestampText,
                      { color: p.stageMuted, fontFamily: Fonts.mono },
                    ]}>
                    Played {formatRelativeDay(session.completedAt, mountedAt)}
                  </Text>
                </View>

                <View style={styles.heroMainRow}>
                  <View
                    style={[
                      styles.heroArtFrame,
                      {
                        borderColor: isStrongOrPb ? p.brass : p.stageBorder,
                        backgroundColor: p.stageRaised,
                      },
                    ]}>
                    <Image
                      source={heroArt}
                      style={styles.heroArtImage}
                      resizeMode="cover"
                      accessibilityIgnoresInvertColors
                      testID="results-world"
                    />
                  </View>

                  <View style={styles.heroCopy}>
                    <Text
                      testID="results-game"
                      numberOfLines={1}
                      style={[
                        styles.gameNameLabel,
                        { color: p.stageMuted, fontFamily: Fonts.sans },
                      ]}>
                      {gameMeta?.name ?? session.gameId}
                    </Text>
                    <DisplayHead size={28} color={p.stageInk}>
                      <Text testID="results-band">{band.label}</Text>
                    </DisplayHead>
                    <View testID="results-ring" style={styles.scoreRow}>
                      <AnimatedNumber
                        value={Math.round(session.normalizedResult * 100)}
                        format={(n) => `${Math.round(n)}%`}
                        type="numeralLg"
                        themeColor="stageInk"
                        testID="results-score"
                      />
                      <MonoLabel color={p.stageMuted} size={10}>
                        PERFORMANCE
                      </MonoLabel>
                    </View>
                  </View>
                </View>

                {showPersonalBest ? (
                  <View
                    testID="results-personal-best"
                    style={[
                      styles.pbPill,
                      {
                        backgroundColor: "rgba(245, 200, 66, 0.16)",
                        borderColor: "rgba(245, 200, 66, 0.42)",
                      },
                    ]}>
                    <Sparkles size={13} color={p.brass} strokeWidth={2.4} />
                    <Text
                      style={[
                        styles.pbPillText,
                        { color: p.brass, fontFamily: Fonts.mono },
                      ]}>
                      NEW PERSONAL BEST
                    </Text>
                  </View>
                ) : null}

                {gameMeta?.retired ? (
                  <Badge
                    label={
                      successorGame
                        ? `Retired · succeeded by ${successorGame.name}`
                        : "Retired"
                    }
                    tone="info"
                    size="sm"
                    testID="results-retired-badge"
                  />
                ) : null}
              </View>

              <SessionResultRewardCard
                reward={{
                  xp: session.xp,
                  caption: "Saved on this device",
                  tone: isStrongOrPb ? "success" : "neutral",
                }}
                testID="results-reward"
                xpTestID="results-xp"
              />

              {/* Workout progress: completion is explicit and next leg is a clear handoff. */}
              {workoutCompleted ? (
                <View
                  testID="results-workout-complete"
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.workoutCompleteCard,
                    {
                      backgroundColor: p.emeraldSoft,
                      borderColor: p.emerald,
                    },
                  ]}>
                  <View style={styles.completeRow}>
                    <Sparkles size={20} color={p.emerald} strokeWidth={2.4} />
                    <View style={styles.completeText}>
                      <Text
                        style={[
                          styles.completeHeadline,
                          { color: p.emerald, fontFamily: Fonts.sans },
                        ]}>
                        Workout complete
                      </Text>
                      <ThemedText type="bodySmall" themeColor="text">
                        {workoutInstance?.gameIds.length
                          ? (workoutInstance.skippedIndices?.length ?? 0) > 0
                            ? `${workoutInstance.gameIds.length - workoutInstance.skippedIndices.length} games played · ${workoutInstance.skippedIndices.length} skipped`
                            : `${workoutInstance.gameIds.length}/${workoutInstance.gameIds.length} games complete`
                          : "You finished today's workout. Nice work!"}
                      </ThemedText>
                      {workoutInstance?.gameIds.length ? (
                        <ThemedText type="caption" themeColor="textSecondary">
                          {(workoutInstance.skippedIndices?.length ?? 0) > 0
                            ? "Your played games and workout progress are saved."
                            : `You finished all ${workoutInstance.gameIds.length} games today. Nice work!`}
                        </ThemedText>
                      ) : null}
                    </View>
                  </View>
                </View>
              ) : null}

              {nextGameId && !workoutCompleted ? (
                <View
                  testID="results-next-context"
                  style={[
                    styles.upNextCard,
                    {
                      backgroundColor: p.vellum,
                      borderColor: p.rule,
                    },
                  ]}>
                  {nextDomainMeta ? (
                    <View style={[styles.upNextThumb, { borderColor: p.rule }]}>
                      <Image
                        source={nextDomainMeta.artwork}
                        style={styles.heroArtImage}
                        resizeMode="cover"
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                  ) : null}
                  <View style={styles.upNextCopy}>
                    <MonoLabel color={p.muted} size={10}>
                      UP NEXT
                    </MonoLabel>
                    <ThemedText type="headline" testID="results-next-title">
                      {nextGame?.name ?? nextGameId}
                    </ThemedText>
                    <ThemedText type="bodySmall" themeColor="textSecondary">
                      {workoutInstance?.gameIds.length && nextProvenance
                        ? `Game ${nextProvenance.legIndex + 1} of ${workoutInstance.gameIds.length} · progress saved`
                        : "Your workout progress is saved."}
                    </ThemedText>
                  </View>
                </View>
              ) : null}

              {workoutAdvanceError ? (
                <Card
                  variant="outlined"
                  tone="dangerSoft"
                  testID="results-persist-error"
                  accessibilityLiveRegion="polite">
                  <ThemedText type="label" themeColor="dangerSoftText">
                    {workoutAdvanceError}
                  </ThemedText>
                  <ThemedText type="caption" themeColor="dangerSoftText">
                    Your session is safe — reopen the workout to continue.
                  </ThemedText>
                </Card>
              ) : null}

              <View style={styles.ctaBlock}>
                {!workoutCompleted && nextGameId ? (
                  <Button
                    variant="primary"
                    size="lg"
                    label="Next game"
                    sublabel={nextGame?.name ?? nextGameId}
                    testID="results-next-game"
                    accessibilityHint={`Continue the workout with ${nextGame?.name ?? nextGameId}`}
                    onPress={() => router.push(gameHref(nextGameId, nextProvenance))}
                  />
                ) : null}
                {workoutCompleted ? (
                  <Button
                    variant="primary"
                    size="lg"
                    label="Finish workout"
                    sublabel="Back to Today"
                    testID="results-finish-workout"
                    accessibilityHint="Return to Today after finishing the workout"
                    onPress={finishWorkout}
                  />
                ) : null}
                {!gameMeta?.retired ? (
                  <Button
                    variant={
                      !workoutCompleted && nextGameId
                        ? "secondary"
                        : workoutCompleted
                          ? "secondary"
                          : "primary"
                    }
                    label="Play again"
                    sublabel={gameMeta?.name ?? session.gameId}
                    testID="results-play-again"
                    accessibilityHint={`Start a new session of ${gameMeta?.name ?? session.gameId}`}
                    onPress={() => router.push(gameHref(session.gameId))}
                  />
                ) : successorGame ? (
                  <Button
                    variant={
                      !workoutCompleted && nextGameId
                        ? "secondary"
                        : workoutCompleted
                          ? "secondary"
                          : "primary"
                    }
                    label={`Play ${successorGame.name}`}
                    sublabel={`Succeeded ${gameMeta.name}`}
                    testID="results-play-successor"
                    accessibilityHint={`Start a new session of ${successorGame.name}`}
                    onPress={() => router.push(gameHref(successorGame.id))}
                  />
                ) : null}
              </View>

              {summaryMetrics.length > 0 ? (
                <Report title="Session details">
                  {summaryMetrics.map((metric, index) => (
                    <ReportRow
                      key={metric.label}
                      label={metric.label}
                      value={metric.value}
                      testID={metric.testID}
                      valueTestID={metric.valueTestID}
                      divider={index < summaryMetrics.length - 1}
                    />
                  ))}
                </Report>
              ) : null}

              <Report title="Rating movement" testID="results-rating">
                {summaryRatingDeltas.length > 0 ? (
                  summaryRatingDeltas.map((entry, index) => (
                    <ReportRow
                      key={entry.domain}
                      label={entry.domain}
                      value={`${entry.delta >= 0 ? "+" : ""}${entry.delta} → ${entry.ratingAfter}`}
                      valueTone={
                        entry.delta > 0
                          ? "success"
                          : entry.delta < 0
                            ? "danger"
                            : "textSecondary"
                      }
                      divider={index < summaryRatingDeltas.length - 1}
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
            </View>
          </Entrance>

          <Entrance index={1}>
            <Report title="Recent sessions" testID="results-recent-sessions">
              {recent.slice(0, 10).map((s, index) => {
                const active = s.id === session.id;
                return (
                  <Link key={s.id} href={`/results?id=${s.id}`} asChild>
                    <Pressable
                      testID={`results-session-${s.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${resolveGameMetadata(s.gameId)?.name ?? s.gameId} result from ${formatDayLabel(s.completedAt)}, ${Math.round(s.normalizedResult * 100)} percent`}
                      accessibilityHint="Shows this session's results"
                      accessibilityState={{ selected: active }}
                      // Flattened: expo-router's <Link asChild> (Radix Slot) THROWS
                      // on array styles in dev builds — this exact array crashed the
                      // /results route on device and made the durable workout
                      // journey impossible to complete (campaign 011 finding).
                      style={StyleSheet.flatten([
                        styles.recentRow,
                        index < recent.slice(0, 10).length - 1 && {
                          borderBottomWidth: StyleSheet.hairlineWidth,
                          borderBottomColor: theme.border,
                        },
                        active && { backgroundColor: theme.backgroundSelected },
                      ])}
                    >
                      <View style={styles.recentText}>
                        <ThemedText type="body">
                          {resolveGameMetadata(s.gameId)?.name ?? s.gameId}
                        </ThemedText>
                        <ThemedText type="caption" themeColor="textSecondary">
                          {formatDayLabel(s.completedAt)}
                        </ThemedText>
                      </View>
                      <ThemedText type="numeral" themeColor="textSecondary">
                        {Math.round(s.normalizedResult * 100)}%
                      </ThemedText>
                    </Pressable>
                  </Link>
                );
              })}
            </Report>
          </Entrance>
        </>
      ) : hasExplicitId ? (
        <StateCard
          variant="empty"
          title="Session not found"
          message="This result link is invalid or the session is no longer on this device."
          testID="results-invalid-id"
          action={{
            label: "Back to Home",
            onPress: () => router.replace("/"),
            accessibilityLabel: "Back to Home",
          }}
        />
      ) : (
        <StateCard
          variant="empty"
          title="No sessions yet"
          message="Play a game to see your results here."
          testID="results-empty"
          action={{
            label: "Browse games",
            onPress: () => router.replace("/games"),
            accessibilityLabel: "Browse the game library",
          }}
        />
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  summaryRoot: {
    gap: Spacing.three,
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 18,
    gap: 14,
    overflow: "hidden",
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  heroPlate: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  timestampText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  heroMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  heroArtFrame: {
    width: 82,
    height: 82,
    borderRadius: 16,
    borderWidth: 1.5,
    overflow: "hidden",
  },
  heroArtImage: {
    width: "100%",
    height: "100%",
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  gameNameLabel: {
    fontSize: 13,
    fontWeight: "600",
  },
  scoreRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 10,
    marginTop: 2,
  },
  pbPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  pbPillText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
  },
  workoutCompleteCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  completeHeadline: {
    fontSize: 16,
    fontWeight: "800",
  },
  upNextCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  upNextThumb: {
    width: 56,
    height: 56,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  completeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.twoHalf,
  },
  completeText: {
    flex: 1,
    gap: Spacing.half,
  },
  ctaBlock: {
    gap: Spacing.two,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
    borderRadius: Radii.small,
  },
  recentText: {
    flex: 1,
    flexShrink: 1,
    gap: Spacing.half,
  },
});
