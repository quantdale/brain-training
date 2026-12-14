/**
 * Results — `/results` (PRISM Opal-style Crystal Reveal Ceremony).
 *
 * Centered floating 3D sculpture (`PRISM_HERO_ART.apexRelic` on strong / PB
 * outcomes, domain 3D sculpture otherwise) with radial AuraHalo and
 * `<ParticleBurst />`, monumental Instrument Serif outcome headline, huge
 * tabular JetBrainsMono score `%`, clean hairline-separated Session details,
 * Rating movement, and Recent sessions rows, and luminous white/obsidian pill
 * action buttons.
 *
 * Preserves ALL DB queries, personal-best COUNT pushdown, workout-advance CAS
 * hook, once-per-session celebration guard, retired-game handling, accessibility
 * contracts, and every `results-*` testID.
 */

import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react-native";
import {
  Link,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { formatDayLabel } from "@/analytics/format";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import {
  SessionResultRewardCard,
  type SessionResultMetric,
  type SessionResultRatingDelta,
} from "@/components/game-host/session-result-summary";
import { StateCard } from "@/components/shell";
import { formatRelativeDay, performanceBand } from "@/components/shell/format";
import { ThemedText } from "@/components/themed-text";
import {
  AnimatedNumber,
  Badge,
  Card,
  Entrance,
  showToast,
  useSafeBack,
} from "@/components/ui";
import { Radii, Spacing } from "@/constants/theme";
import type { AppDatabase, GameSessionRecord } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { PRISM_HERO_ART, getPrismWorldByCategory } from "@/prism/artwork";
import { AuraHalo, LevitatingFloat, ParticleBurst } from "@/prism/juice";
import { LuminousButton, PrismRule, QuietLabel, SerifHeading } from "@/prism/primitives";
import { PrismFonts, hexAlpha, usePrismTheme } from "@/prism/theme";
import { getGameDefinition, resolveGameMetadata } from "@/registry/registry";
import { finishWorkout } from "@/routing/finish-workout";
import { parseCanonicalSessionId } from "@/routing/route-params";
import { DIFFICULTY_LABELS, liveAudioHaptics } from "@/sdk";
import { gameHref } from "@/workout/routing";
import { useWorkoutResultAdvance } from "@/workout/use-workout-result-advance";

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
   */
  isPersonalBest: boolean;
}

/**
 * Personal-best check via the sessions COUNT pushdown: sessions matching
 * `{ gameIds, toMs: completedAt, minNormalized }` include the session
 * itself, so exactly one match means nothing earlier beat or tied it.
 */
async function loadPersonalBest(
  db: AppDatabase,
  session: GameSessionRecord,
): Promise<boolean> {
  try {
    if (typeof db.sessions.countSessions !== "function") {
      return false;
    }
    const now = Date.now();
    if (session.completedAt > now) {
      return false;
    }
    const atOrAbove = await db.sessions.countSessions({
      gameIds: [session.gameId],
      toMs: Math.min(session.completedAt, now),
      minNormalized: session.normalizedResult,
    });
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
    if (explicitInvalidId) {
      return EMPTY;
    }
    const throughMs = Date.now();
    const session =
      id !== undefined
        ? await db.sessions.getById(id)
        : ((await db.sessions.listRecent(1, throughMs))[0] ?? null);
    const recent = session ? await db.sessions.listRecent(20, throughMs) : [];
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
 * Sessions already celebrated on this JS session. Prevents replaying
 * personal-best feedback across focus reloads or remounts.
 */
const celebratedResults = new Set<string>();

export default function ResultsScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(id) ? id[0] : id;
  const hasExplicitId = rawId !== undefined;
  const parsedSessionId = hasExplicitId ? parseCanonicalSessionId(rawId) : null;
  const isMalformedId = hasExplicitId && parsedSessionId === null;
  const sessionId = hasExplicitId ? (parsedSessionId ?? undefined) : undefined;
  const p = usePrismTheme();

  const [refreshKey, setRefreshKey] = useState(0);
  const [mountedAt] = useState(() => Date.now());
  const goBack = useSafeBack("/");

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

  const showPersonalBest =
    session !== null && isPersonalBest && session.normalizedResult >= 0.5;

  const {
    instance: workoutInstance,
    nextGameId,
    nextProvenance,
    completed: workoutCompleted,
    advanceError: workoutAdvanceError,
  } = useWorkoutResultAdvance(session);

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
  const world = getPrismWorldByCategory(game?.primaryCategory);
  const nextWorld = nextGame ? getPrismWorldByCategory(nextGame.primaryCategory) : null;
  const band = performanceBand(session?.normalizedResult ?? Number.NaN);
  const isStrongOrPb =
    session !== null &&
    (showPersonalBest ||
      band.label === "Outstanding" ||
      band.label === "Strong run");
  const heroArt = isStrongOrPb ? PRISM_HERO_ART.apexRelic : world.artwork;
  const heroGlow = isStrongOrPb ? "#F5C953" : world.glow;
  const heroSecondaryGlow = isStrongOrPb ? "#A5B4FC" : world.secondaryGlow;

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
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: p.canvas }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.column}>
          <View style={styles.topNav}>
            <Pressable
              testID="results-back"
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={goBack}
              style={({ pressed }) => [
                styles.backOrb,
                {
                  backgroundColor: pressed
                    ? p.surfaceRaised
                    : p.dark
                      ? "rgba(255, 255, 255, 0.07)"
                      : "rgba(12, 13, 17, 0.06)",
                  borderColor: p.hairline,
                },
              ]}>
              <ArrowLeft size={18} color={p.ink} strokeWidth={2.2} />
            </Pressable>
            <Text
              testID="results-title"
              style={[
                styles.screenTitle,
                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
              ]}>
              Results
            </Text>
            <View style={styles.navSpacer} />
          </View>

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
                  {/* PRISM Opal-style Crystal Reveal Ceremony */}
                  <View
                    testID="results-summary"
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.ceremonyStage,
                      {
                        backgroundColor: "#000000",
                        borderColor: p.dark ? "transparent" : "rgba(12, 13, 17, 0.08)",
                        borderWidth: p.dark ? 0 : 1,
                      },
                    ]}>
                    <ParticleBurst
                      trigger={isStrongOrPb ? 1 : 0}
                      color={heroGlow}
                      radius={136}
                    />

                    <View style={styles.metaHeader}>
                      <Text
                        testID="results-game"
                        numberOfLines={1}
                        style={[
                          styles.gameNameLabel,
                          { fontFamily: PrismFonts.sans },
                        ]}>
                        {gameMeta?.name ?? session.gameId}
                      </Text>
                      <Text
                        testID="results-timestamp"
                        style={[
                          styles.timestampText,
                          { fontFamily: PrismFonts.sans },
                        ]}>
                        Played {formatRelativeDay(session.completedAt, mountedAt)}
                      </Text>
                    </View>

                    <View style={styles.sculptureWrap}>
                      <AuraHalo
                        color={heroGlow}
                        secondaryColor={heroSecondaryGlow}
                        size={250}
                        intensity={isStrongOrPb ? 0.48 : 0.36}
                        style={StyleSheet.absoluteFill}
                      />
                      <LevitatingFloat amplitude={5.5} duration={3400}>
                        <Image
                          source={heroArt}
                          style={styles.sculptureImage}
                          resizeMode="contain"
                          accessibilityIgnoresInvertColors
                          testID="results-world"
                        />
                      </LevitatingFloat>
                    </View>

                    {showPersonalBest ? (
                      <View
                        testID="results-personal-best"
                        style={[
                          styles.pbPill,
                          {
                            backgroundColor: "rgba(245, 201, 83, 0.14)",
                            borderColor: "rgba(245, 201, 83, 0.38)",
                          },
                        ]}>
                        <Sparkles size={13} color="#F5C953" strokeWidth={2.2} />
                        <Text
                          style={[
                            styles.pbPillText,
                            { color: "#F5C953", fontFamily: PrismFonts.sans },
                          ]}>
                          New personal best
                        </Text>
                      </View>
                    ) : null}

                    <SerifHeading size={38} color="#F7F8FA" align="center">
                      <Text testID="results-band">{band.label}</Text>
                    </SerifHeading>

                    <View testID="results-ring" style={styles.scoreBlock}>
                      <AnimatedNumber
                        value={Math.round(session.normalizedResult * 100)}
                        format={(n) => `${Math.round(n)}%`}
                        type="numeralXl"
                        themeColor="stageInk"
                        testID="results-score"
                      />
                    </View>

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

                  {workoutCompleted ? (
                    <View
                      testID="results-workout-complete"
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.workoutCompleteCard,
                        {
                          backgroundColor: p.emeraldSoft,
                          borderColor: hexAlpha(p.emerald, 0.34),
                        },
                      ]}>
                      <View style={styles.completeRow}>
                        <Sparkles size={19} color={p.emerald} strokeWidth={2.2} />
                        <View style={styles.completeText}>
                          <Text
                            style={[
                              styles.completeHeadline,
                              { color: p.emerald, fontFamily: PrismFonts.sans },
                            ]}>
                            Workout complete
                          </Text>
                          <Text
                            style={[
                              styles.subtleBody,
                              { color: p.ink, fontFamily: PrismFonts.sans },
                            ]}>
                            {workoutInstance?.gameIds.length
                              ? (workoutInstance.skippedIndices?.length ?? 0) > 0
                                ? `${workoutInstance.gameIds.length - workoutInstance.skippedIndices.length} games played · ${workoutInstance.skippedIndices.length} skipped`
                                : `${workoutInstance.gameIds.length}/${workoutInstance.gameIds.length} games complete`
                              : "You finished today's workout. Nice work!"}
                          </Text>
                          {workoutInstance?.gameIds.length ? (
                            <Text
                              style={[
                                styles.subtleMeta,
                                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                              ]}>
                              {(workoutInstance.skippedIndices?.length ?? 0) > 0
                                ? "Your played games and workout progress are saved."
                                : `You finished all ${workoutInstance.gameIds.length} games today. Nice work!`}
                            </Text>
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
                          backgroundColor: p.surface,
                          borderColor: p.hairline,
                        },
                      ]}>
                      {nextWorld ? (
                        <View style={styles.upNextThumb}>
                          <AuraHalo
                            color={nextWorld.glow}
                            size={76}
                            intensity={0.38}
                            style={StyleSheet.absoluteFill}
                          />
                          <Image
                            source={nextWorld.artwork}
                            style={styles.upNextArt}
                            resizeMode="contain"
                            accessibilityIgnoresInvertColors
                          />
                        </View>
                      ) : null}
                      <View style={styles.upNextCopy}>
                        <QuietLabel color={p.inkMuted} size={10}>
                          Up next
                        </QuietLabel>
                        <Text
                          testID="results-next-title"
                          style={[
                            styles.upNextTitle,
                            { color: p.ink, fontFamily: PrismFonts.sans },
                          ]}>
                          {nextGame?.name ?? nextGameId}
                        </Text>
                        <Text
                          style={[
                            styles.subtleMeta,
                            { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                          ]}>
                          {workoutInstance?.gameIds.length && nextProvenance
                            ? `Game ${nextProvenance.legIndex + 1} of ${workoutInstance.gameIds.length} · progress saved`
                            : "Your workout progress is saved."}
                        </Text>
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
                      <LuminousButton
                        variant="luminous"
                        label="Next game"
                        sublabel={nextGame?.name ?? nextGameId}
                        trailing={<ArrowRight size={18} color={p.ctaInk} strokeWidth={2.2} />}
                        testID="results-next-game"
                        onPress={() => router.push(gameHref(nextGameId, nextProvenance))}
                      />
                    ) : null}
                    {workoutCompleted ? (
                      <LuminousButton
                        variant="luminous"
                        label="Finish workout"
                        sublabel="Back to Today"
                        trailing={<ArrowRight size={18} color={p.ctaInk} strokeWidth={2.2} />}
                        testID="results-finish-workout"
                        onPress={finishWorkout}
                      />
                    ) : null}
                    {!gameMeta?.retired ? (
                      <LuminousButton
                        variant={
                          !workoutCompleted && nextGameId
                            ? "glass"
                            : workoutCompleted
                              ? "glass"
                              : "luminous"
                        }
                        label="Play again"
                        sublabel={gameMeta?.name ?? session.gameId}
                        testID="results-play-again"
                        onPress={() => router.push(gameHref(session.gameId))}
                      />
                    ) : successorGame ? (
                      <LuminousButton
                        variant={
                          !workoutCompleted && nextGameId
                            ? "glass"
                            : workoutCompleted
                              ? "glass"
                              : "luminous"
                        }
                        label={`Play ${successorGame.name}`}
                        sublabel={`Succeeded ${gameMeta.name}`}
                        testID="results-play-successor"
                        onPress={() => router.push(gameHref(successorGame.id))}
                      />
                    ) : null}
                  </View>

                  <PrismRule vertical={6} />

                  {summaryMetrics.length > 0 ? (
                    <View style={styles.hairlineSection}>
                      <QuietLabel color={p.inkMuted} size={11} style={styles.sectionHeader}>
                        Session details
                      </QuietLabel>
                      {summaryMetrics.map((metric, index) => (
                        <View
                          key={metric.label}
                          testID={metric.testID}
                          style={[
                            styles.statRow,
                            index < summaryMetrics.length - 1
                              ? {
                                  borderBottomWidth: StyleSheet.hairlineWidth,
                                  borderBottomColor: p.hairline,
                                }
                              : null,
                          ]}>
                          <Text
                            style={[
                              styles.statRowLabel,
                              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                            ]}>
                            {metric.label}
                          </Text>
                          <Text
                            testID={metric.valueTestID}
                            style={[
                              styles.statRowValue,
                              { color: p.ink, fontFamily: PrismFonts.mono },
                            ]}>
                            {metric.value}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View style={styles.hairlineSection} testID="results-rating">
                    <QuietLabel color={p.inkMuted} size={11} style={styles.sectionHeader}>
                      Rating movement
                    </QuietLabel>
                    {summaryRatingDeltas.length > 0 ? (
                      summaryRatingDeltas.map((entry, index) => (
                        <View
                          key={entry.domain}
                          testID={entry.testID}
                          style={[
                            styles.statRow,
                            index < summaryRatingDeltas.length - 1
                              ? {
                                  borderBottomWidth: StyleSheet.hairlineWidth,
                                  borderBottomColor: p.hairline,
                                }
                              : null,
                          ]}>
                          <Text
                            style={[
                              styles.statRowLabel,
                              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                            ]}>
                            {entry.domain}
                          </Text>
                          <Text
                            style={[
                              styles.statRowValue,
                              {
                                color:
                                  entry.delta > 0
                                    ? p.emerald
                                    : entry.delta < 0
                                      ? p.coral
                                      : p.inkSecondary,
                                fontFamily: PrismFonts.mono,
                              },
                            ]}>
                            {`${entry.delta >= 0 ? "+" : ""}${entry.delta} → ${entry.ratingAfter}`}
                          </Text>
                        </View>
                      ))
                    ) : (
                      <View style={styles.emptyRatingRow}>
                        <Text
                          style={[
                            styles.statRowLabel,
                            { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                          ]}>
                          No rating movement recorded for this session
                        </Text>
                        <Text
                          style={[
                            styles.subtleMeta,
                            { color: p.inkMuted, fontFamily: PrismFonts.sans },
                          ]}>
                          Ratings update as you play more sessions
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              </Entrance>

              <Entrance index={1}>
                <View style={[styles.hairlineSection, styles.recentSection]} testID="results-recent-sessions">
                  <QuietLabel color={p.inkMuted} size={11} style={styles.sectionHeader}>
                    Recent sessions
                  </QuietLabel>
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
                          // on array styles in dev builds.
                          style={StyleSheet.flatten([
                            styles.recentRow,
                            index < recent.slice(0, 10).length - 1 && {
                              borderBottomWidth: StyleSheet.hairlineWidth,
                              borderBottomColor: p.hairline,
                            },
                            active && { backgroundColor: p.surfaceRaised },
                          ])}
                        >
                          <View style={styles.recentText}>
                            <Text
                              style={[
                                styles.recentGameName,
                                { color: p.ink, fontFamily: PrismFonts.sans },
                              ]}>
                              {resolveGameMetadata(s.gameId)?.name ?? s.gameId}
                            </Text>
                            <Text
                              style={[
                                styles.subtleMeta,
                                { color: p.inkMuted, fontFamily: PrismFonts.sans },
                              ]}>
                              {formatDayLabel(s.completedAt)}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.recentPercent,
                              { color: p.ink, fontFamily: PrismFonts.mono },
                            ]}>
                            {Math.round(s.normalizedResult * 100)}%
                          </Text>
                        </Pressable>
                      </Link>
                    );
                  })}
                </View>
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
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 64,
  },
  column: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    gap: 16,
  },
  topNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backOrb: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  screenTitle: {
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  navSpacer: {
    width: MIN_TOUCH_TARGET,
  },
  summaryRoot: {
    gap: 18,
  },
  ceremonyStage: {
    borderRadius: 34,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 28,
    alignItems: "center",
    gap: 8,
    overflow: "hidden",
  },
  metaHeader: {
    alignItems: "center",
    gap: 3,
  },
  gameNameLabel: {
    color: "rgba(247, 248, 250, 0.88)",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: -0.1,
  },
  timestampText: {
    color: "rgba(247, 248, 250, 0.48)",
    fontSize: 12,
    fontWeight: "500",
  },
  sculptureWrap: {
    width: 204,
    height: 204,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 4,
  },
  sculptureImage: {
    width: 180,
    height: 180,
  },
  pbPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 2,
  },
  pbPillText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  scoreBlock: {
    alignItems: "center",
    marginTop: 2,
  },
  workoutCompleteCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
  },
  completeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  completeText: {
    flex: 1,
    gap: 4,
  },
  completeHeadline: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  subtleBody: {
    fontSize: 14,
    fontWeight: "500",
  },
  subtleMeta: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "500",
  },
  upNextCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
  },
  upNextThumb: {
    width: 58,
    height: 58,
    borderRadius: 16,
    backgroundColor: "#050608",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  upNextArt: {
    width: 50,
    height: 50,
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  upNextTitle: {
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  ctaBlock: {
    gap: 10,
  },
  hairlineSection: {
    gap: 2,
  },
  recentSection: {
    marginTop: 8,
  },
  sectionHeader: {
    marginBottom: 8,
  },
  statRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    paddingVertical: 10,
    gap: 12,
  },
  statRowLabel: {
    fontSize: 14,
    fontWeight: "500",
  },
  statRowValue: {
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  emptyRatingRow: {
    paddingVertical: 8,
    gap: 3,
  },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: Radii.small,
  },
  recentText: {
    flex: 1,
    flexShrink: 1,
    gap: 2,
  },
  recentGameName: {
    fontSize: 15,
    fontWeight: "600",
  },
  recentPercent: {
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});
