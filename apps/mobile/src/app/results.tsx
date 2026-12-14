/**
 * Results — `/results` (BRIO Joyful Victory Ceremony).
 *
 * Floating `BRIO_ART.pipCelebrate` (on personal-best or strong outcomes >= 0.72)
 * or bespoke 3D domain world artwork (`getBrioWorldByCategory(...).art`), radial
 * `<ConfettiBurst />`, bold Manrope outcome headline, big tabular JetBrainsMono
 * `%` score, XP reward pill, tactile stat cards for Session details, Rating
 * movement, and Recent sessions, and chunky 3D `<TactileButton>` CTAs.
 *
 * Preserves ALL DB queries, personal-best COUNT pushdown, workout-advance CAS
 * hook, once-per-session celebration guard, retired-game handling, accessibility
 * contracts, and every `results-*` testID.
 */

import { ArrowLeft, ArrowRight, Sparkles, Zap } from "lucide-react-native";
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
import { BRIO_ART, getBrioWorldByCategory } from "@/brio/artwork";
import {
  ConfettiBurst,
  FloatingBob,
  TactileButton,
  TactileCard,
} from "@/brio/components";
import {
  BrioFonts,
  domainKeyForCategory,
  hexAlpha,
  useBrioTheme,
} from "@/brio/theme";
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
  const t = useBrioTheme();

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
  const world = getBrioWorldByCategory(game?.primaryCategory);
  const domainSwatch = t.domains[domainKeyForCategory(game?.primaryCategory)];
  const nextWorld = nextGame ? getBrioWorldByCategory(nextGame.primaryCategory) : null;
  const band = performanceBand(session?.normalizedResult ?? Number.NaN);
  const isStrongOrPb =
    session !== null &&
    (showPersonalBest ||
      band.label === "Outstanding" ||
      band.label === "Strong run");
  const isCelebrate =
    session !== null && (showPersonalBest || session.normalizedResult >= 0.72);
  const heroArt = isCelebrate ? BRIO_ART.pipCelebrate : world.art;
  const heroBg = isCelebrate
    ? t.dark
      ? "#241D14"
      : "#FFF8EB"
    : t.dark
      ? world.darkBg
      : world.pastelBg;
  const heroBorder = isCelebrate
    ? hexAlpha(t.amber, t.dark ? 0.44 : 0.36)
    : domainSwatch.softBorder;
  const heroLip = isCelebrate
    ? hexAlpha(t.amberLip, t.dark ? 0.58 : 0.34)
    : hexAlpha(domainSwatch.lip, t.dark ? 0.52 : 0.32);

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
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: t.canvas }}>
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
                styles.backBtn,
                {
                  backgroundColor: pressed ? t.surfaceAlt : t.surface,
                  borderColor: t.border,
                  borderBottomColor: t.cardLip,
                },
                pressed ? { transform: [{ translateY: 1.5 }] } : null,
              ]}>
              <ArrowLeft size={19} color={t.ink} strokeWidth={2.4} />
            </Pressable>
            <Text
              testID="results-title"
              style={[
                styles.screenTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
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
                  {/* BRIO Joyful Victory Ceremony Card */}
                  <View
                    testID="results-summary"
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.ceremonyCard,
                      {
                        backgroundColor: heroBg,
                        borderColor: heroBorder,
                        borderBottomColor: heroLip,
                      },
                    ]}>
                    <ConfettiBurst
                      trigger={isCelebrate ? 1 : 0}
                      count={18}
                      radius={122}
                    />

                    <View style={styles.metaHeader}>
                      <View
                        style={[
                          styles.gameTagPill,
                          {
                            backgroundColor: t.surface,
                            borderColor: domainSwatch.softBorder,
                          },
                        ]}>
                        <View
                          style={[
                            styles.gameTagDot,
                            { backgroundColor: domainSwatch.accent },
                          ]}
                        />
                        <Text
                          testID="results-game"
                          numberOfLines={1}
                          style={[
                            styles.gameNameLabel,
                            { color: domainSwatch.softText, fontFamily: BrioFonts.display },
                          ]}>
                          {gameMeta?.name ?? session.gameId}
                        </Text>
                      </View>
                      <Text
                        testID="results-timestamp"
                        style={[
                          styles.timestampText,
                          { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        Played {formatRelativeDay(session.completedAt, mountedAt)}
                      </Text>
                    </View>

                    <View style={styles.artStage}>
                      <FloatingBob amplitude={5} duration={2800}>
                        <View
                          style={[
                            styles.artFrame,
                            {
                              backgroundColor: t.surface,
                              borderColor: isCelebrate
                                ? hexAlpha(t.amber, 0.5)
                                : domainSwatch.softBorder,
                              borderBottomColor: isCelebrate
                                ? t.amberLip
                                : domainSwatch.lip,
                            },
                          ]}>
                          <Image
                            source={heroArt}
                            style={styles.artImage}
                            resizeMode="cover"
                            accessibilityIgnoresInvertColors
                            testID="results-world"
                          />
                        </View>
                      </FloatingBob>
                    </View>

                    {showPersonalBest ? (
                      <View
                        testID="results-personal-best"
                        style={[
                          styles.pbPill,
                          {
                            backgroundColor: t.amberSoft,
                            borderColor: hexAlpha(t.amber, t.dark ? 0.5 : 0.42),
                          },
                        ]}>
                        <Sparkles size={14} color={t.amber} strokeWidth={2.4} />
                        <Text
                          style={[
                            styles.pbPillText,
                            { color: t.amberText, fontFamily: BrioFonts.display },
                          ]}>
                          New personal best
                        </Text>
                      </View>
                    ) : null}

                    <Text
                      testID="results-band"
                      style={[
                        styles.headline,
                        { color: t.ink, fontFamily: BrioFonts.display },
                      ]}>
                      {band.label}
                    </Text>

                    <View testID="results-ring" style={styles.scoreBlock}>
                      <AnimatedNumber
                        value={Math.round(session.normalizedResult * 100)}
                        format={(n) => `${Math.round(n)}%`}
                        type="numeralXl"
                        themeColor="text"
                        testID="results-score"
                      />
                    </View>

                    {session.xp > 0 ? (
                      <View
                        style={[
                          styles.rewardPill,
                          {
                            backgroundColor: t.amberSoft,
                            borderColor: hexAlpha(t.amber, t.dark ? 0.45 : 0.35),
                          },
                        ]}>
                        <Zap size={14} color={t.amber} fill={t.amber} strokeWidth={2.2} />
                        <Text
                          style={[
                            styles.rewardPillText,
                            { color: t.amberText, fontFamily: BrioFonts.mono },
                          ]}>
                          +{Math.round(session.xp)} XP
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

                  {workoutCompleted ? (
                    <View
                      testID="results-workout-complete"
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.workoutCompleteCard,
                        {
                          backgroundColor: t.mintSoft,
                          borderColor: hexAlpha(t.mint, t.dark ? 0.45 : 0.35),
                          borderBottomColor: hexAlpha(t.mintLip, t.dark ? 0.55 : 0.32),
                        },
                      ]}>
                      <View style={styles.completeRow}>
                        <Sparkles size={20} color={t.mint} strokeWidth={2.4} />
                        <View style={styles.completeText}>
                          <Text
                            style={[
                              styles.completeHeadline,
                              { color: t.mintText, fontFamily: BrioFonts.display },
                            ]}>
                            Workout complete
                          </Text>
                          <Text
                            style={[
                              styles.subtleBody,
                              { color: t.ink, fontFamily: BrioFonts.sans },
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
                                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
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
                    <TactileCard
                      testID="results-next-context"
                      padding={14}
                      radius={22}
                      style={styles.upNextCard}>
                      {nextWorld ? (
                        <View
                          style={[
                            styles.upNextThumb,
                            {
                              backgroundColor: t.dark ? nextWorld.darkBg : nextWorld.pastelBg,
                              borderColor: hexAlpha(nextWorld.accent, 0.3),
                            },
                          ]}>
                          <Image
                            source={nextWorld.art}
                            style={styles.upNextArt}
                            resizeMode="cover"
                            accessibilityIgnoresInvertColors
                          />
                        </View>
                      ) : null}
                      <View style={styles.upNextCopy}>
                        <Text
                          style={[
                            styles.eyebrowText,
                            { color: t.inkMuted, fontFamily: BrioFonts.display },
                          ]}>
                          UP NEXT
                        </Text>
                        <Text
                          testID="results-next-title"
                          style={[
                            styles.upNextTitle,
                            { color: t.ink, fontFamily: BrioFonts.display },
                          ]}>
                          {nextGame?.name ?? nextGameId}
                        </Text>
                        <Text
                          style={[
                            styles.subtleMeta,
                            { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                          ]}>
                          {workoutInstance?.gameIds.length && nextProvenance
                            ? `Game ${nextProvenance.legIndex + 1} of ${workoutInstance.gameIds.length} · progress saved`
                            : "Your workout progress is saved."}
                        </Text>
                      </View>
                    </TactileCard>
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
                      <TactileButton
                        tone="primary"
                        label="Next Game"
                        sublabel={nextGame?.name ?? nextGameId}
                        rightIcon={<ArrowRight size={18} color={t.primaryOn} strokeWidth={2.5} />}
                        testID="results-next-game"
                        onPress={() => router.push(gameHref(nextGameId, nextProvenance))}
                      />
                    ) : null}
                    {workoutCompleted ? (
                      <TactileButton
                        tone="mint"
                        label="Finish workout"
                        sublabel="Back to Today"
                        rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.5} />}
                        testID="results-finish-workout"
                        onPress={finishWorkout}
                      />
                    ) : null}
                    {!gameMeta?.retired ? (
                      <TactileButton
                        tone={
                          !workoutCompleted && nextGameId
                            ? "surface"
                            : workoutCompleted
                              ? "surface"
                              : "primary"
                        }
                        label="Play Again"
                        sublabel={gameMeta?.name ?? session.gameId}
                        testID="results-play-again"
                        onPress={() => router.push(gameHref(session.gameId))}
                      />
                    ) : successorGame ? (
                      <TactileButton
                        tone={
                          !workoutCompleted && nextGameId
                            ? "surface"
                            : workoutCompleted
                              ? "surface"
                              : "primary"
                        }
                        label={`Play ${successorGame.name}`}
                        sublabel={`Succeeded ${gameMeta.name}`}
                        testID="results-play-successor"
                        onPress={() => router.push(gameHref(successorGame.id))}
                      />
                    ) : null}
                  </View>

                  {summaryMetrics.length > 0 ? (
                    <TactileCard padding={18} radius={22} style={styles.sectionCard}>
                      <Text
                        style={[
                          styles.sectionEyebrow,
                          { color: t.inkMuted, fontFamily: BrioFonts.display },
                        ]}>
                        SESSION DETAILS
                      </Text>
                      {summaryMetrics.map((metric, index) => (
                        <View
                          key={metric.label}
                          testID={metric.testID}
                          style={[
                            styles.statRow,
                            index < summaryMetrics.length - 1
                              ? {
                                  borderBottomWidth: StyleSheet.hairlineWidth,
                                  borderBottomColor: t.border,
                                }
                              : null,
                          ]}>
                          <Text
                            style={[
                              styles.statRowLabel,
                              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                            ]}>
                            {metric.label}
                          </Text>
                          <Text
                            testID={metric.valueTestID}
                            style={[
                              styles.statRowValue,
                              { color: t.ink, fontFamily: BrioFonts.mono },
                            ]}>
                            {metric.value}
                          </Text>
                        </View>
                      ))}
                    </TactileCard>
                  ) : null}

                  <TactileCard
                    padding={18}
                    radius={22}
                    style={styles.sectionCard}
                    testID="results-rating">
                    <Text
                      style={[
                        styles.sectionEyebrow,
                        { color: t.inkMuted, fontFamily: BrioFonts.display },
                      ]}>
                      RATING MOVEMENT
                    </Text>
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
                                  borderBottomColor: t.border,
                                }
                              : null,
                          ]}>
                          <Text
                            style={[
                              styles.statRowLabel,
                              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                            ]}>
                            {entry.domain}
                          </Text>
                          <Text
                            style={[
                              styles.statRowValue,
                              {
                                color:
                                  entry.delta > 0
                                    ? t.mint
                                    : entry.delta < 0
                                      ? t.coral
                                      : t.inkSecondary,
                                fontFamily: BrioFonts.mono,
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
                            { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                          ]}>
                          No rating movement recorded for this session
                        </Text>
                        <Text
                          style={[
                            styles.subtleMeta,
                            { color: t.inkMuted, fontFamily: BrioFonts.sans },
                          ]}>
                          Ratings update as you play more sessions
                        </Text>
                      </View>
                    )}
                  </TactileCard>
                </View>
              </Entrance>

              <Entrance index={1}>
                <TactileCard
                  padding={18}
                  radius={22}
                  style={styles.sectionCard}
                  testID="results-recent-sessions">
                  <Text
                    style={[
                      styles.sectionEyebrow,
                      { color: t.inkMuted, fontFamily: BrioFonts.display },
                    ]}>
                    RECENT SESSIONS
                  </Text>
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
                              borderBottomColor: t.border,
                            },
                            active && { backgroundColor: t.primarySoft },
                          ])}
                        >
                          <View style={styles.recentText}>
                            <Text
                              style={[
                                styles.recentGameName,
                                { color: t.ink, fontFamily: BrioFonts.display },
                              ]}>
                              {resolveGameMetadata(s.gameId)?.name ?? s.gameId}
                            </Text>
                            <Text
                              style={[
                                styles.subtleMeta,
                                { color: t.inkMuted, fontFamily: BrioFonts.sans },
                              ]}>
                              {formatDayLabel(s.completedAt)}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.recentPercent,
                              {
                                color: active ? t.primary : t.ink,
                                fontFamily: BrioFonts.mono,
                              },
                            ]}>
                            {Math.round(s.normalizedResult * 100)}%
                          </Text>
                        </Pressable>
                      </Link>
                    );
                  })}
                </TactileCard>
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
  backBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    alignItems: "center",
    justifyContent: "center",
  },
  screenTitle: {
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  navSpacer: {
    width: MIN_TOUCH_TARGET,
  },
  summaryRoot: {
    gap: 16,
  },
  ceremonyCard: {
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 24,
    alignItems: "center",
    gap: 8,
    overflow: "hidden",
  },
  metaHeader: {
    alignItems: "center",
    gap: 6,
  },
  gameTagPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  gameTagDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  gameNameLabel: {
    fontSize: 12.5,
    fontWeight: "800",
    letterSpacing: 0.15,
  },
  timestampText: {
    fontSize: 12,
    fontWeight: "600",
  },
  artStage: {
    width: 164,
    height: 164,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 4,
  },
  artFrame: {
    width: 148,
    height: 148,
    borderRadius: 34,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    overflow: "hidden",
  },
  artImage: {
    width: "100%",
    height: "100%",
  },
  pbPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    marginBottom: 2,
  },
  pbPillText: {
    fontSize: 12.5,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  headline: {
    fontSize: 30,
    lineHeight: 35,
    fontWeight: "800",
    letterSpacing: -0.7,
    textAlign: "center",
  },
  scoreBlock: {
    alignItems: "center",
    marginTop: 2,
  },
  rewardPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    marginTop: 4,
  },
  rewardPillText: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  workoutCompleteCard: {
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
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
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  subtleBody: {
    fontSize: 14,
    fontWeight: "600",
  },
  subtleMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "500",
  },
  upNextCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  upNextThumb: {
    width: 58,
    height: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    overflow: "hidden",
  },
  upNextArt: {
    width: "100%",
    height: "100%",
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrowText: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.9,
  },
  upNextTitle: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  ctaBlock: {
    gap: 10,
  },
  sectionCard: {
    gap: 2,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.9,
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
    fontWeight: "600",
  },
  statRowValue: {
    fontSize: 14,
    fontWeight: "800",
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
    paddingHorizontal: 10,
    borderRadius: Radii.small,
  },
  recentText: {
    flex: 1,
    flexShrink: 1,
    gap: 2,
  },
  recentGameName: {
    fontSize: 15,
    fontWeight: "700",
  },
  recentPercent: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
});
