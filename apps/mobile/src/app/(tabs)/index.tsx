/**
 * Home — Atelier Today dashboard (change 083, task 1.3).
 *
 * First-viewport hierarchy:
 *   1. Compact `Today` header with inline streak pill (`streakText`) and
 *      warm amber-gold coin pill (`currencyText`).
 *   2. Clean 5-day circular streak strip.
 *   3. Commanding Today's Workout Hero Card: crisp flat-2D `workout-assembly`
 *      emblem, 4-segment progress track, compact 4-game preview list with
 *      domain dots, and high-contrast `ctaPrimary` pill button launching the
 *      single-route continuous workout runner (`/workout/[key]`).
 *   4. Progressively disclosed `Customize` section housing Focus templates,
 *      workout lengths, Reroll, Skip, Spotlight, and Workout History so the
 *      first viewport stays calm and uncluttered with zero redundant Quick
 *      Actions or helper-text taglines.
 */

import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";

import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { DomainArtwork } from "@/components/discovery/domain-artwork";
import { MilestoneStrip } from "@/components/mastery/mastery-card";
import { ScreenShell } from "@/components/screen-shell";
import { SectionHeader } from "@/components/shell";
import { formatRelativeDay } from "@/components/shell/format";
import { SpotlightCard } from "@/components/spotlight/spotlight-card";
import { ThemedText } from "@/components/themed-text";
import {
  AppIcon,
  Button,
  Card,
  EmptyState,
  Entrance,
  ListRow,
  PRESS_SCALE,
  ProgressBar,
  Skeleton,
  SkeletonText,
  Tappable,
  showToast,
} from "@/components/ui";
import {
  WorkoutCompletionCard,
  WorkoutFocusExplanation,
  WorkoutHistoryRow,
  WorkoutLengthChips,
  WorkoutTemplateChips,
  WorkoutTemplateDetails,
} from "@/components/workout";
import { Radii, Spacing, type DomainName } from "@/constants/theme";
import type { AppDatabase, DomainRating } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { useTheme } from "@/hooks/use-theme";
import { useMasterySummaries } from "@/mastery/use-mastery";
import { refreshProgression } from "@/progression";
import {
  progressionFocusSyncDue,
  progressionInputFingerprint,
  runProgressionSync,
  type ProgressionInput,
} from "@/progression/focus-sync";
import { levelForXp, levelProgress, xpForLevel } from "@/rating";
import { getAllGameDefinitions, getGameDefinition } from "@/registry/registry";
import { registry } from "@/registry/registry.generated";
import { collectClaimableRewards } from "@/rewards/inbox";
import type { GameDefinition } from "@/sdk";
import {
  effectiveCurrent,
  milestoneProgress,
  previousDate,
  readCoveredDates,
  reconstructStreak,
} from "@/streaks";
import { parseInstanceKey, type WorkoutLength } from "@/workout/metadata";
import type { WorkoutSelectionReason } from "@/workout/personalize";
import { explainTemplateWorkout } from "@/workout/reasons";
import { eligibleGames } from "@/workout/reconcile";
import { canAffordReroll, MAX_REROLLS_PER_DAY } from "@/workout/reroll";
import { gameHref } from "@/workout/routing";
import type { WorkoutCompletionSummary } from "@/workout/summary";
import {
  applyTemplatePersonalization,
  DEFAULT_WORKOUT_LENGTH,
  estimatedWorkoutMinutes,
  selectTemplateWorkout,
  workoutLengthSpec,
} from "@/workout/templates";
import { localDateString } from "@/workout/today";
import { useWorkout } from "@/workout/use-workout";
import { useWorkoutTemplates } from "@/workout/use-workout-templates";

// Certification-only source binding. Rendered only in dev builds so a
// certification run can prove the installed JS bundle came from the clean SHA.
const QA_BUILD_SHA = /^[0-9a-f]{40}$/.test(process.env.EXPO_PUBLIC_BUILD_SHA ?? "")
  ? process.env.EXPO_PUBLIC_BUILD_SHA
  : null;

const DOMAIN_BY_CATEGORY: Record<string, DomainName> = {
  Memory: "memory",
  Attention: "attention",
  Speed: "speed",
  Math: "math",
  Language: "language",
  "Logic & Problem Solving": "logic",
  Flexibility: "flexibility",
  Spatial: "spatial",
};

const WEEKDAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"] as const;

function weekdayInitial(localDate: string): string {
  const parsed = new Date(`${localDate}T12:00:00Z`);
  const day = parsed.getUTCDay();
  return Number.isFinite(day) ? (WEEKDAY_INITIALS[day] ?? "") : "";
}

function lastFiveLocalDates(today: string): readonly string[] {
  const dates: string[] = [today];
  let cursor = today;
  for (let i = 0; i < 4; i += 1) {
    cursor = previousDate(cursor);
    dates.unshift(cursor);
  }
  return dates;
}

function workoutRunnerHref(instanceKey: string): Href {
  return `/workout/${encodeURIComponent(instanceKey)}` as Href;
}

interface HomeData {
  /** Load-time clock for relative-day formatting (set outside render). */
  nowMs: number;
  domainRatings: DomainRating[];
  recentGameIds: string[];
  /** Local YYYY-MM-DD of each recent session (for streak reconstruction). */
  activityDates: string[];
  /** Freeze/recovery dates that count as activity in the shared streak model. */
  coveredDates: string[];
  balance: number;
  totalXp: number;
  /** Recent sessions with game details for display. */
  recentSessions: readonly {
    id: string;
    gameId: string;
    gameName: string;
    normalizedResult: number;
    xp: number;
    completedAt: number;
  }[];
  /** Claimable engagement rewards (read-only hint count). */
  claimableRewards: number;
}

const EMPTY_HOME: HomeData = {
  nowMs: 0,
  domainRatings: [],
  recentGameIds: [],
  activityDates: [],
  coveredDates: [],
  balance: 0,
  totalXp: 0,
  recentSessions: [],
  claimableRewards: 0,
};

/** One today-instance of a template, for resume/completed markers. */
interface TemplateResumeEntry {
  length: WorkoutLength | null;
  completedGames: number;
  totalGames: number;
  status: WorkoutCompletionSummary["status"];
}

async function loadHome(db: AppDatabase): Promise<HomeData> {
  const nowMs = Date.now();
  const [
    domainRatings,
    recent,
    balance,
    sessionXp,
    awardsXp,
    activityDates,
    profile,
  ] = await Promise.all([
    db.ratings.getRatings(),
    db.sessions.listRecent(30, nowMs),
    db.ledger.getBalance(),
    db.sessions.getTotalXp(nowMs),
    db.xpAwards.getTotalAwardedXp(nowMs),
    db.sessions.getDistinctActivityDates(nowMs),
    db.profile.get(),
  ]);

  const recentSessions = recent.slice(0, 5).map((session) => ({
    id: session.id,
    gameId: session.gameId,
    gameName: getGameDefinition(session.gameId)?.name ?? session.gameId,
    normalizedResult: session.normalizedResult,
    xp: session.xp,
    completedAt: session.completedAt,
  }));

  return {
    nowMs,
    domainRatings,
    recentGameIds: recent.map((session) => session.gameId),
    activityDates,
    coveredDates: readCoveredDates(profile?.settings ?? {}),
    balance,
    totalXp: sessionXp + awardsXp,
    recentSessions,
    claimableRewards: await loadClaimableRewardCount(db, recent[0] ?? null, nowMs),
  };
}

async function loadClaimableRewardCount(
  db: AppDatabase,
  newestSession: ProgressionInput | null,
  nowMs: number,
): Promise<number> {
  const fingerprint = progressionInputFingerprint(newestSession);
  if (progressionFocusSyncDue(nowMs, fingerprint)) {
    try {
      const now = new Date(nowMs);
      await runProgressionSync((syncNow) => refreshProgression(db, syncNow), now, fingerprint);
    } catch (error) {
      console.error("[home] progression refresh failed", error);
    }
  }
  try {
    return (await collectClaimableRewards(db)).length;
  } catch {
    return 0;
  }
}

export default function HomeScreen() {
  const theme = useTheme();
  const today = localDateString();
  const { width, fontScale } = useWindowDimensions();
  const [refreshKey, setRefreshKey] = useState(0);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setRefreshKey((key) => key + 1);
    }, []),
  );
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  const { data, loaded, error } = useDbData(loadHome, [refreshKey], EMPTY_HOME);
  const progressAvailable = loaded && error == null;
  const nowMs = data.nowMs;

  const workoutFlow = useWorkout({
    domainRatings: data.domainRatings,
    recentGameIds: data.recentGameIds,
    balance: data.balance,
  });
  const rerollAttempt = workoutFlow.instance?.rerollAttempt ?? 0;
  const nextRerollCost = workoutFlow.rerollCostNow;
  const rerollAffordable = canAffordReroll(data.balance, rerollAttempt);
  const rerollExhausted = rerollAttempt >= MAX_REROLLS_PER_DAY;

  const { byGame: masteryByGame } = useMasterySummaries();
  const milestoneItems = useMemo(() => {
    const items: {
      gameId: string;
      name: string;
      summary: import("@/mastery").MasterySummary;
    }[] = [];
    for (const game of registry) {
      const summary = masteryByGame.get(game.id);
      if (
        !summary ||
        summary.tier === "unplayed" ||
        summary.tier === "mastered" ||
        !summary.nextMilestone
      ) {
        continue;
      }
      items.push({ gameId: game.id, name: game.name, summary });
    }
    return items;
  }, [masteryByGame]);

  const workoutIndex = workoutFlow.instance?.currentIndex ?? 0;
  const workoutStatus = workoutFlow.instance?.status ?? "active";

  const {
    suggestions,
    templates: allTemplates,
    history: workoutHistory,
    startTemplate,
    refresh: refreshTemplates,
  } = useWorkoutTemplates({
    domainRatings: data.domainRatings,
    recentGameIds: data.recentGameIds,
  });

  useFocusEffect(
    useCallback(() => {
      refreshTemplates();
    }, [refreshTemplates]),
  );

  const [pickedTemplateId, setPickedTemplateId] = useState<string | null>(null);
  const [pickedLength, setPickedLength] = useState<WorkoutLength | null>(null);
  const [startInProgress, setStartInProgress] = useState(false);

  const startedTemplateIds = useMemo(() => {
    const ids = new Set<string>();
    for (const summary of workoutHistory) {
      if (summary.date !== today) {
        continue;
      }
      const parsed = parseInstanceKey(summary.key);
      if (parsed.kind === "template" && parsed.templateId) {
        ids.add(parsed.templateId);
      }
    }
    return ids;
  }, [workoutHistory, today]);

  const templateChoices = useMemo(() => {
    const choices = suggestions.filter((t) => t.kind === "template");
    for (const template of allTemplates) {
      if (
        template.kind === "template" &&
        startedTemplateIds.has(template.id) &&
        !choices.some((choice) => choice.id === template.id)
      ) {
        choices.push(template);
      }
    }
    return choices;
  }, [suggestions, allTemplates, startedTemplateIds]);

  const effectiveTemplateId =
    pickedTemplateId != null &&
    templateChoices.some((t) => t.id === pickedTemplateId)
      ? pickedTemplateId
      : (templateChoices[0]?.id ?? null);
  const effectiveLength = pickedLength ?? DEFAULT_WORKOUT_LENGTH;
  const selectedTemplate =
    templateChoices.find((t) => t.id === effectiveTemplateId) ?? null;

  /** Today's template instances grouped by template id. */
  const resumeEntriesByTemplateId = useMemo(() => {
    const map = new Map<string, TemplateResumeEntry[]>();
    for (const summary of workoutHistory) {
      if (summary.date !== today) {
        continue;
      }
      const parsed = parseInstanceKey(summary.key);
      if (parsed.kind !== "template" || !parsed.templateId) {
        continue;
      }
      const list = map.get(parsed.templateId) ?? [];
      list.push({
        length: parsed.length,
        completedGames: summary.completedGames,
        totalGames: summary.totalGames,
        status: summary.status,
      });
      map.set(parsed.templateId, list);
    }
    return map;
  }, [workoutHistory, today]);

  // PR-08: key template resume/complete status by exact `(templateId, effectiveLength)`
  // tuple so completing a Short template never disables Standard or Extended.
  const resumeById = useMemo(() => {
    const out = new Map<string, TemplateResumeEntry>();
    for (const [templateId, entries] of resumeEntriesByTemplateId) {
      const matching = entries.find((entry) => entry.length === effectiveLength);
      if (matching) {
        out.set(templateId, matching);
      }
    }
    return out;
  }, [resumeEntriesByTemplateId, effectiveLength]);

  const selectedResume = effectiveTemplateId
    ? (resumeById.get(effectiveTemplateId) ?? null)
    : null;
  const resumeSelected = selectedResume !== null && selectedResume.status !== "completed";
  const selectedCompletedToday = selectedResume?.status === "completed";

  const lengthSpec = workoutLengthSpec(effectiveLength);
  const lengthLabel = lengthSpec.label;
  const dailyExpectedMinutes = estimatedWorkoutMinutes(DEFAULT_WORKOUT_LENGTH);

  const previewReasons = useMemo<readonly WorkoutSelectionReason[] | null>(() => {
    if (!selectedTemplate || selectedTemplate.kind !== "template") {
      return null;
    }
    try {
      const selection = selectTemplateWorkout({
        games: eligibleGames(),
        template: selectedTemplate,
        length: effectiveLength,
        date: today,
      });
      const ordered = applyTemplatePersonalization(selection.games, {
        domainRatings: data.domainRatings,
        recentGameIds: data.recentGameIds,
        seed: selection.seed,
      });
      return explainTemplateWorkout(
        ordered,
        data.domainRatings,
        data.recentGameIds,
      );
    } catch {
      return null;
    }
  }, [
    selectedTemplate,
    effectiveLength,
    today,
    data.domainRatings,
    data.recentGameIds,
  ]);

  const startLabel = selectedTemplate
    ? selectedCompletedToday
      ? `${selectedTemplate.name} · Completed`
      : `${resumeSelected ? "Resume" : "Start"} ${selectedTemplate.name} · ${lengthLabel}`
    : "Start workout";

  const latestCompletedTemplate: WorkoutCompletionSummary | null = useMemo(() => {
    for (const summary of workoutHistory) {
      if (summary.date !== today) {
        continue;
      }
      const parsed = parseInstanceKey(summary.key);
      if (parsed.kind === "template" && summary.status === "completed") {
        return summary;
      }
    }
    return null;
  }, [workoutHistory, today]);

  const onStartTemplate = useCallback(async () => {
    if (!effectiveTemplateId || startInProgress) {
      return;
    }
    setStartInProgress(true);
    try {
      const instance = await startTemplate(effectiveTemplateId, effectiveLength);
      if (instance && instance.status === "active") {
        router.push(workoutRunnerHref(instance.date));
      }
    } catch (error) {
      console.error("[home] template workout start failed", error);
      showToast({
        title: "Couldn't start the workout",
        detail: "Nothing was changed — try again.",
        tone: "danger",
      });
    } finally {
      setStartInProgress(false);
    }
  }, [effectiveTemplateId, effectiveLength, startInProgress, startTemplate]);

  const allGames = getAllGameDefinitions();

  const workout: GameDefinition[] = workoutFlow.instance
    ? workoutFlow.instance.gameIds
        .map((id) => allGames.find((g) => g.id === id))
        .filter((g): g is GameDefinition => g !== undefined)
    : [];
  const currentGame = workoutFlow.currentGameId
    ? allGames.find((g) => g.id === workoutFlow.currentGameId)
    : undefined;
  const skippedCount = workoutFlow.instance?.skippedIndices?.length ?? 0;
  const playedCount = Math.max(0, workoutIndex - skippedCount);
  const savedPlanLine = `${playedCount} ${playedCount === 1 ? "game" : "games"} saved${skippedCount > 0 ? ` · ${skippedCount} skipped` : ""}`;

  const streak = reconstructStreak(
    data.activityDates,
    today,
    data.coveredDates,
  );
  const currentStreak = effectiveCurrent(streak, today);
  const streakDayUnit = currentStreak === 1 ? "day" : "days";
  const level = levelForXp(data.totalXp);
  const levelRatio = levelProgress(data.totalXp);
  const nextLevelXp = xpForLevel(level + 1);
  const xpToNext = Math.max(0, nextLevelXp - data.totalXp);

  const activeDateSet = useMemo(
    () => new Set([...data.activityDates, ...data.coveredDates]),
    [data.activityDates, data.coveredDates],
  );
  const streakDays = useMemo(() => lastFiveLocalDates(today), [today]);

  const nextStreakMilestone =
    milestoneProgress(streak).find((entry) => !entry.reached) ?? null;
  const streakMilestoneLine =
    nextStreakMilestone == null
      ? "Every streak milestone reached — legendary."
      : nextStreakMilestone.remaining === 1
        ? `1 day to ${nextStreakMilestone.milestone.label}`
        : `${nextStreakMilestone.remaining} days to ${nextStreakMilestone.milestone.label}`;

  const isResuming = workoutStatus === "active" && workoutIndex > 0;
  const heroCtaLabel =
    workoutStatus === "completed"
      ? "View Summary"
      : isResuming
        ? "Continue Workout"
        : "Start Today's Workout";
  const heroCtaAccessibilityLabel =
    workoutStatus === "completed"
      ? "View Summary"
      : workout.length === 0
        ? heroCtaLabel
        : isResuming
          ? `Continue Workout with ${currentGame?.name ?? "the next game"}`
          : `Start Today's Workout, ${workout.length} games`;

  const heroGameId =
    workoutStatus === "active"
      ? (workoutFlow.currentGameId ?? workout[0]?.id ?? null)
      : null;
  const heroDestination: Href | null = workoutFlow.instance
    ? workoutRunnerHref(workoutFlow.instance.date)
    : workoutStatus === "completed"
      ? ("/progress" as Href)
      : heroGameId
        ? gameHref(heroGameId, null)
        : null;

  const heroPlanLine =
    workout.length > 0
      ? `${workout.length} ${workout.length === 1 ? "game" : "games"}${dailyExpectedMinutes ? ` · ~${dailyExpectedMinutes} min` : ""}`
      : null;

  const hasCatalog = allGames.length > 0;

  const [rerollInProgress, setRerollInProgress] = useState(false);
  const onReroll = useCallback(async () => {
    if (rerollInProgress) {
      return;
    }
    setRerollInProgress(true);
    try {
      await workoutFlow.reroll();
    } catch (error) {
      console.error("[home] workout reroll failed", error);
      showToast({
        title: "Couldn't reroll the workout",
        detail: "Your coins were not spent — try again.",
        tone: "danger",
      });
    } finally {
      setRerollInProgress(false);
    }
  }, [rerollInProgress, workoutFlow]);

  const [skipInProgress, setSkipInProgress] = useState(false);
  const onSkip = useCallback(async () => {
    if (skipInProgress) {
      return;
    }
    setSkipInProgress(true);
    try {
      await workoutFlow.skipCurrentLeg();
      showToast({ title: "Game skipped", detail: "Your plan moved to the next game." });
    } catch (error) {
      console.error("[home] workout skip failed", error);
      showToast({
        title: "Couldn't skip this game",
        detail: "Your plan is unchanged — try again.",
        tone: "danger",
      });
    } finally {
      setSkipInProgress(false);
    }
  }, [skipInProgress, workoutFlow]);

  const skipLabel = workoutFlow.canSkip
    ? "Skip this game (free)"
    : "Skip unavailable";
  const skipHint =
    workoutFlow.skipUnavailableReason ??
    (workoutFlow.skipsRemaining === 1
      ? "1 skip left in this plan — the last game must be played."
      : `${workoutFlow.skipsRemaining} skips left in this plan — the last game must be played.`);

  const [jumpInProgress, setJumpInProgress] = useState(false);
  const onJumpToLeg = useCallback(
    async (gameId: string, index: number) => {
      const instance = workoutFlow.instance;
      if (!instance) {
        router.push(gameHref(gameId, null));
        return;
      }
      if (workoutStatus !== "active" || index < workoutIndex) {
        router.push(gameHref(gameId, null));
        return;
      }
      if (index === workoutIndex) {
        router.push(workoutRunnerHref(instance.date));
        return;
      }
      if (jumpInProgress) {
        return;
      }
      setJumpInProgress(true);
      try {
        await workoutFlow.jumpToLeg(index);
        router.push(workoutRunnerHref(instance.date));
      } catch (error) {
        console.error("[home] workout jump failed", error);
        showToast({
          title: "Couldn't open that game",
          detail: "Your plan is unchanged — try again.",
          tone: "danger",
        });
      } finally {
        setJumpInProgress(false);
      }
    },
    [jumpInProgress, workoutFlow, workoutStatus, workoutIndex],
  );

  const rerollLabel =
    workoutStatus === "completed"
      ? "Workout complete"
      : rerollExhausted
        ? "No rerolls left"
        : nextRerollCost === 0
          ? "Reroll workout (free)"
          : rerollAffordable
            ? `Reroll workout (${nextRerollCost} coins)`
            : `Need ${nextRerollCost} coins`;

  const rerollHint =
    workoutStatus === "completed"
      ? "You've finished today's workout."
      : rerollExhausted
        ? "You've used all rerolls for today."
        : nextRerollCost === 0
          ? "First reroll is free; later rerolls cost escalating coins."
          : rerollAffordable
            ? `Reroll costs ${nextRerollCost} coins (more each time).`
            : `Not enough coins — you need ${nextRerollCost}.`;

  return (
    <ScreenShell>
      {/* Compact Atelier Top Bar: Today + inline streak & coin pills */}
      <View style={styles.topBar}>
        <ThemedText type="title" testID="home-title">
          Today
        </ThemedText>
        {progressAvailable ? (
          <View style={styles.pillRow} testID="home-context">
            <View
              style={[styles.statPill, { backgroundColor: theme.streakSoft }]}
              testID="home-streak-card"
              accessible
              accessibilityLabel={`${currentStreak} ${streakDayUnit} streak`}
            >
              <AppIcon name="streak" tone="streakText" size={16} />
              <ThemedText type="label" themeColor="streakText" testID="home-stat-streak">
                {currentStreak}
              </ThemedText>
              <ThemedText type="caption" themeColor="streakText">
                {streakDayUnit}
              </ThemedText>
            </View>
            {data.balance > 0 ? (
              <View
                style={[styles.statPill, { backgroundColor: theme.currencySoft }]}
                testID="home-stat-coins"
                accessible
                accessibilityLabel={`${data.balance} coins`}
              >
                <AppIcon name="coins" tone="currencyText" size={16} />
                <ThemedText type="label" themeColor="currencyText">
                  {data.balance}
                </ThemedText>
              </View>
            ) : null}
            {data.claimableRewards > 0 ? (
              <Tappable
                onPress={() => router.push("/rewards")}
                accessibilityLabel={`Rewards (${data.claimableRewards})`}
                testID="home-quick-rewards"
                style={[styles.statPill, { backgroundColor: theme.xpSoft }]}
              >
                <AppIcon name="sparkles" tone="xpSoftText" size={16} />
                <ThemedText type="label" themeColor="xpSoftText">
                  {`Rewards (${data.claimableRewards})`}
                </ThemedText>
              </Tappable>
            ) : null}
          </View>
        ) : null}
      </View>

      {__DEV__ && QA_BUILD_SHA ? (
        <View
          collapsable={false}
          pointerEvents="none"
          style={styles.qaBuildMarker}
          testID={`home-build-sha-${QA_BUILD_SHA}`}
        />
      ) : null}

      {/* Clean 5-day circular streak strip */}
      {progressAvailable ? (
        <View
          style={styles.streakStrip}
          testID="home-streak-strip"
          accessibilityLabel={`Last 5 days streak history, ${currentStreak} ${streakDayUnit} active`}
        >
          {streakDays.map((day) => {
            const isToday = day === today;
            const isDone = activeDateSet.has(day);
            return (
              <View key={day} style={styles.streakDayCell}>
                <View
                  style={[
                    styles.streakCircle,
                    isDone
                      ? { backgroundColor: theme.streak, borderColor: theme.streak }
                      : isToday
                        ? {
                            backgroundColor: theme.surface,
                            borderColor: theme.borderStrong,
                          }
                        : {
                            backgroundColor: theme.surfaceSunken,
                            borderColor: theme.border,
                          },
                  ]}
                >
                  {isDone ? (
                    <AppIcon name="check" size={14} color={theme.streakOn} />
                  ) : null}
                </View>
                <ThemedText
                  type="caption"
                  themeColor={isToday ? "text" : "textMuted"}
                >
                  {weekdayInitial(day)}
                </ThemedText>
              </View>
            );
          })}
        </View>
      ) : null}

      {progressAvailable && streak.atRisk ? (
        <View
          style={[styles.atRisk, { backgroundColor: theme.warningSoft }]}
          testID="home-streak-at-risk"
        >
          <ThemedText type="caption" themeColor="warningSoftText">
            Play today to keep your streak alive.
          </ThemedText>
        </View>
      ) : null}

      {/* Loading state: skeleton blocks while the first db read settles. */}
      {!loaded && (
        <View
          style={styles.loadingBlock}
          testID="home-loading"
          accessible
          accessibilityLabel="Loading your training data"
        >
          <Skeleton height={Spacing.six * 2} />
          <SkeletonText lines={2} />
        </View>
      )}

      {loaded && error != null ? (
        <Card tone="dangerSoft" testID="home-data-error">
          <View style={styles.errorBody} testID="home-progress-unavailable">
            <ThemedText type="label" themeColor="dangerSoftText">
              Couldn&apos;t load your data
            </ThemedText>
            <ThemedText type="bodySmall" themeColor="dangerSoftText">
              Your training data couldn&apos;t be read just now. Your progress
              stays safely on disk — try again.
            </ThemedText>
            <Button
              variant="secondary"
              label="Retry"
              testID="home-data-retry"
              onPress={refresh}
            />
          </View>
        </Card>
      ) : null}

      {/* Commanding Today's Workout Hero Card */}
      <Entrance index={0}>
        <Card variant="outlined" padding="none" testID="home-workout-cta">
          <View style={styles.heroBody}>
            <View style={styles.workoutHeading} testID="home-training-console">
              <View style={styles.workoutHeadingCopy}>
                <ThemedText type="headline">Today&apos;s Workout</ThemedText>
                {heroPlanLine ? (
                  <ThemedText
                    type="bodySmall"
                    themeColor="textSecondary"
                    testID="home-workout-plan"
                  >
                    {heroPlanLine}
                  </ThemedText>
                ) : null}
                {workout.length > 0 && workoutStatus !== "completed" ? (
                  <ThemedText
                    type="numeral"
                    style={{ color: theme.text }}
                    testID="home-workout-progress"
                  >
                    {`${workoutIndex}/${workout.length}`}
                  </ThemedText>
                ) : null}
              </View>
              {fontScale < 1.5 && width >= 360 ? (
                <DomainArtwork
                  name="workout"
                  size={88}
                  testID="home-training-console-world"
                />
              ) : null}
            </View>

            {workoutStatus === "completed" ? (
              <View
                style={[styles.completePanel, { backgroundColor: theme.successSoft }]}
                testID="home-workout-complete-panel"
              >
                <View style={styles.inlineRow}>
                  <AppIcon name="check" tone="successSoftText" size={18} />
                  <ThemedText
                    type="label"
                    themeColor="successSoftText"
                    testID="home-workout-complete"
                  >
                    Workout complete
                  </ThemedText>
                </View>
                <ThemedText type="bodySmall" themeColor="successSoftText">
                  {savedPlanLine}
                </ThemedText>
              </View>
            ) : null}

            {workout.length > 0 ? (
              <>
                {/* 4-segment progress track */}
                <View
                  style={styles.segmentTrack}
                  testID="home-workout-progress-bar"
                  accessible
                  accessibilityLabel={`${playedCount} of ${workout.length} games played${skippedCount > 0 ? `, ${skippedCount} skipped` : ""}`}
                >
                  {workout.map((game, index) => {
                    const isSkipped =
                      workoutFlow.instance?.skippedIndices?.includes(index) ?? false;
                    const isCompleted =
                      !isSkipped && (workoutStatus === "completed" || index < workoutIndex);
                    const isCurrent =
                      workoutStatus === "active" && index === workoutIndex;
                    const fillColor = isSkipped
                      ? theme.warning
                      : isCompleted
                        ? theme.success
                        : isCurrent
                          ? theme.accent
                          : theme.meterTrack;
                    return (
                      <View
                        key={`${game.id}-seg-${index}`}
                        style={[styles.segmentBar, { backgroundColor: fillColor }]}
                      />
                    );
                  })}
                </View>

                {/* Compact 4-game preview list */}
                <View style={styles.previewList} testID="home-workout-list">
                  {workout.map((game, index) => {
                    const isSkipped =
                      workoutFlow.instance?.skippedIndices?.includes(index) ?? false;
                    const isCompleted =
                      !isSkipped && (workoutStatus === "completed" || index < workoutIndex);
                    const isCurrent =
                      workoutStatus === "active" && index === workoutIndex;
                    const status = isSkipped
                      ? "Skipped"
                      : isCompleted
                        ? "Done"
                        : isCurrent
                          ? "Now"
                          : "Up next";
                    const domainKey = DOMAIN_BY_CATEGORY[game.primaryCategory];
                    const dotColor = domainKey ? theme[domainKey] : theme.accent;
                    const statusColor = isSkipped
                      ? "warningText"
                      : isCompleted
                        ? "successText"
                        : isCurrent
                          ? "accentText"
                          : "textMuted";
                    return (
                      <Tappable
                        key={`${game.id}-${index}`}
                        testID={`home-workout-game-${game.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${game.name}, ${game.primaryCategory}, ${status.toLowerCase()}`}
                        onPress={() => void onJumpToLeg(game.id, index)}
                        style={[
                          styles.previewRow,
                          index < workout.length - 1 && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: theme.border,
                          },
                        ]}
                        pressedStyle={{ backgroundColor: theme.backgroundSelected }}
                      >
                        <View
                          style={[styles.domainDot, { backgroundColor: dotColor }]}
                          aria-hidden
                        />
                        <ThemedText
                          type="body"
                          style={styles.previewName}
                          numberOfLines={1}
                        >
                          {game.name}
                        </ThemedText>
                        <ThemedText
                          type="label"
                          themeColor={statusColor}
                          testID={`home-workout-game-status-${game.id}`}
                        >
                          {status}
                        </ThemedText>
                      </Tappable>
                    );
                  })}
                </View>

                {/* High-contrast ctaPrimary pill CTA */}
                {heroDestination ? (
                  <Tappable
                    testID="home-workout-continue"
                    accessibilityRole="button"
                    accessibilityLabel={heroCtaAccessibilityLabel}
                    pressedScale={PRESS_SCALE.cta}
                    onPress={() => router.push(heroDestination)}
                    style={[
                      styles.heroCta,
                      { backgroundColor: theme.ctaPrimary },
                    ]}
                    pressedStyle={{ opacity: 0.9 }}
                  >
                    <ThemedText type="bodyLarge" themeColor="ctaPrimaryOn">
                      {heroCtaLabel}
                    </ThemedText>
                    <AppIcon name="next" tone="ctaPrimaryOn" size={20} />
                  </Tappable>
                ) : null}
              </>
            ) : hasCatalog && workoutFlow.loadFailed ? (
              <Card tone="dangerSoft" testID="home-workout-error">
                <View style={styles.errorBody}>
                  <ThemedText type="label" themeColor="dangerSoftText">
                    Couldn&apos;t load today&apos;s workout
                  </ThemedText>
                  <ThemedText type="bodySmall" themeColor="dangerSoftText">
                    Your plan is stored on this phone — try again to reload it.
                  </ThemedText>
                  <Button
                    variant="secondary"
                    label="Try again"
                    testID="home-workout-retry"
                    onPress={workoutFlow.retry}
                  />
                </View>
              </Card>
            ) : hasCatalog && workoutFlow.status === "loading" ? (
              <Skeleton height={Spacing.six * 2} testID="home-workout-loading" />
            ) : (
              <EmptyState
                testID="home-workout-empty"
                icon={<AppIcon name="games" size={32} tone="accentText" />}
                title="No plan yet"
                message="Your daily 4-game training plan will appear here once games are registered."
              />
            )}

            <View style={styles.inlineRow}>
              <AppIcon name="shield" size={14} tone="textMuted" />
              <ThemedText
                type="caption"
                themeColor="textMuted"
                testID="home-local-trust"
              >
                Ready to play offline.
              </ThemedText>
            </View>
          </View>
        </Card>
      </Entrance>

      {/* Progressively disclosed Customize controls (Focus templates, lengths,
          Reroll, Skip, Spotlight, Workout History) */}
      {loaded && hasCatalog ? (
        <View style={styles.customizeSection}>
          <Tappable
            testID="home-customize-toggle"
            accessibilityRole="button"
            accessibilityLabel={customizeOpen ? "Hide workout customization" : "Customize workout"}
            accessibilityState={{ expanded: customizeOpen }}
            onPress={() => setCustomizeOpen((open) => !open)}
            style={[
              styles.customizeToggle,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
            pressedStyle={{ backgroundColor: theme.backgroundSelected }}
          >
            <View style={styles.inlineRow}>
              <AppIcon name="layers" size={18} tone="textSecondary" />
              <ThemedText type="label">Customize</ThemedText>
            </View>
            <ThemedText type="caption" themeColor="textSecondary">
              {customizeOpen ? "Hide" : "Focus · Reroll · Skip"}
            </ThemedText>
          </Tappable>

          {customizeOpen ? (
            <View style={styles.customizeBody} testID="home-customize-sheet">
              <Card
                variant="outlined"
                padding="md"
                style={styles.sectionCardGap}
                testID="home-workout-templates"
              >
                {workout.length > 0 ? (
                  <View testID="home-workout-options" style={styles.secondaryAction}>
                    <ThemedText type="label">Today&apos;s mix</ThemedText>
                    <Button
                      variant="ghost"
                      label={rerollLabel}
                      testID="home-workout-reroll"
                      accessibilityHint={rerollHint}
                      disabled={
                        !rerollAffordable ||
                        rerollExhausted ||
                        rerollInProgress ||
                        workoutStatus === "completed"
                      }
                      onPress={onReroll}
                    />
                    <Button
                      variant="ghost"
                      label={skipLabel}
                      testID="home-workout-skip"
                      accessibilityHint={skipHint}
                      disabled={!workoutFlow.canSkip || skipInProgress}
                      onPress={onSkip}
                    />
                    {workoutStatus === "active" ? (
                      <ThemedText
                        type="caption"
                        themeColor="textSecondary"
                        testID="home-workout-skip-hint"
                      >
                        {skipHint}
                      </ThemedText>
                    ) : null}
                    {workoutStatus === "active" ? (
                      <ThemedText
                        type="caption"
                        themeColor="textSecondary"
                        testID="home-reroll-hint"
                      >
                        {rerollHint}
                      </ThemedText>
                    ) : null}
                  </View>
                ) : null}

                {templateChoices.length > 0 ? (
                  <>
                    <ThemedText type="label">Focus workouts</ThemedText>
                    <WorkoutTemplateChips
                      templates={templateChoices}
                      selectedId={effectiveTemplateId}
                      startedIds={startedTemplateIds}
                      resumeById={resumeById}
                      onSelect={setPickedTemplateId}
                      testIDPrefix="home-workout-template"
                    />
                    <WorkoutLengthChips
                      selected={effectiveLength}
                      onSelect={setPickedLength}
                      testIDPrefix="home-workout-length"
                    />
                    {selectedTemplate ? (
                      <>
                        <WorkoutTemplateDetails
                          template={selectedTemplate}
                          lengthSpec={lengthSpec}
                          resume={selectedResume}
                          testID="home-workout-selected"
                        />
                        <WorkoutFocusExplanation
                          template={selectedTemplate}
                          reasons={previewReasons}
                          testID="home-workout-focus"
                        />
                      </>
                    ) : null}
                    <Button
                      variant="secondary"
                      label={startLabel}
                      testID="home-workout-template-start"
                      accessibilityLabel={startLabel}
                      accessibilityHint={`Starts a ${lengthLabel.toLowerCase()} ${
                        selectedTemplate?.name ?? "workout"
                      } session.`}
                      loading={startInProgress}
                      disabled={
                        !effectiveTemplateId || startInProgress || selectedCompletedToday
                      }
                      onPress={onStartTemplate}
                    />
                  </>
                ) : (
                  <ThemedText type="bodySmall" themeColor="textSecondary">
                    All of today&apos;s suggested focus workouts are already on your plan.
                  </ThemedText>
                )}
              </Card>

              {error == null ? <SpotlightCard /> : null}
              {error == null && milestoneItems.length > 0 ? (
                <MilestoneStrip items={milestoneItems} testIDPrefix="home-milestone" />
              ) : null}
              {workoutHistory.length > 0 ? (
                <Card
                  padding="lg"
                  style={styles.sectionCardGap}
                  testID="home-workout-history"
                >
                  <SectionHeader title="Workout history" />
                  <View style={styles.recentList}>
                    {workoutHistory.slice(0, 4).map((summary) => (
                      <WorkoutHistoryRow
                        key={summary.key}
                        summary={summary}
                        nowMs={nowMs}
                        testID={`home-workout-history-${sanitizeTestId(summary.key)}`}
                      />
                    ))}
                  </View>
                </Card>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Latest completed Focus template card */}
      {loaded && latestCompletedTemplate ? (
        <WorkoutCompletionCard
          summary={latestCompletedTemplate}
          resolveGameName={(gameId) =>
            allGames.find((game) => game.id === gameId)?.name ?? null
          }
          testID="home-workout-completion-card"
        />
      ) : null}

      {/* Quiet below-the-fold level & XP status */}
      {progressAvailable ? (
        <View style={styles.levelBlock} testID="home-streak-card-tracker">
          <View style={styles.levelHeader} testID="home-level-card">
            <ThemedText type="label" testID="home-stat-level">
              {`Level ${level}`}
            </ThemedText>
            <ThemedText type="caption" themeColor="textSecondary" testID="home-stat-xp">
              {data.totalXp} XP
            </ThemedText>
          </View>
          <ProgressBar
            value={levelRatio}
            tone="xp"
            testID="home-level-progress"
            accessibilityLabel={`Level ${level}, ${xpToNext} XP to Level ${level + 1}`}
          />
          <ThemedText
            type="caption"
            themeColor="textMuted"
            testID="home-streak-card-next-milestone"
          >
            {streakMilestoneLine}
          </ThemedText>
        </View>
      ) : null}

      {/* Recent games */}
      {progressAvailable ? (
        <Card
          padding="lg"
          style={styles.sectionCardGap}
          testID="home-recent-games"
        >
          <SectionHeader
            title="Recent games"
            actionLabel={data.recentSessions.length > 0 ? "See all" : undefined}
            actionTestID="home-recent-all"
            actionAccessibilityLabel="Open full results history"
            onActionPress={
              data.recentSessions.length > 0
                ? () => router.replace("/results")
                : undefined
            }
          />
          {data.recentSessions.length > 0 ? (
            <View style={styles.recentList}>
              {data.recentSessions.map((session) => (
                <ListRow
                  key={session.id}
                  title={session.gameName}
                  subtitle={`${formatRelativeDay(session.completedAt, nowMs)} · +${session.xp} XP`}
                  meta={`${Math.round(session.normalizedResult * 100)}%`}
                  testID={`home-recent-game-${session.id}`}
                  accessibilityLabel={`${session.gameName} result, ${formatRelativeDay(
                    session.completedAt,
                    nowMs,
                  )}, ${Math.round(session.normalizedResult * 100)} percent`}
                  accessibilityHint="Opens this session's result"
                  onPress={() => router.push(`/results?id=${session.id}`)}
                />
              ))}
            </View>
          ) : (
            <ThemedText type="bodySmall" themeColor="textSecondary">
              Your latest sessions will show up here after your first workout.
            </ThemedText>
          )}
        </Card>
      ) : null}
    </ScreenShell>
  );
}

/**
 * Instance keys contain `::` separators (`2026-08-21::focus-math::short`);
 * flatten every non-alphanumeric run to `-` so the resulting testIDs stay
 * stable, single-token selectors for QA automation.
 */
function sanitizeTestId(key: string): string {
  return key.replace(/[^a-zA-Z0-9]+/g, "-");
}

const styles = StyleSheet.create({
  qaBuildMarker: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 2,
    height: 2,
    opacity: 0.01,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  pillRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  statPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    paddingHorizontal: Spacing.twoHalf,
    paddingVertical: Spacing.oneHalf,
    borderRadius: Radii.pill,
  },
  streakStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Spacing.one,
  },
  streakDayCell: {
    alignItems: "center",
    gap: Spacing.one,
  },
  streakCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  atRisk: {
    alignSelf: "flex-start",
    borderRadius: Radii.medium,
    paddingVertical: Spacing.oneHalf,
    paddingHorizontal: Spacing.twoHalf,
  },
  loadingBlock: {
    gap: Spacing.two,
  },
  errorBody: {
    gap: Spacing.two,
  },
  heroBody: {
    gap: Spacing.twoHalf,
    padding: Spacing.three,
  },
  workoutHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  workoutHeadingCopy: {
    flex: 1,
    gap: Spacing.one,
    minWidth: 0,
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.oneHalf,
  },
  completePanel: {
    borderRadius: Radii.medium,
    padding: Spacing.two,
    gap: Spacing.half,
  },
  segmentTrack: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.oneHalf,
  },
  segmentBar: {
    flex: 1,
    height: 6,
    borderRadius: Radii.pill,
  },
  previewList: {
    gap: 0,
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.one,
    borderRadius: Radii.small,
  },
  domainDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  previewName: {
    flex: 1,
    minWidth: 0,
  },
  heroCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    minHeight: 56,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  customizeSection: {
    gap: Spacing.two,
  },
  customizeToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radii.large,
    borderWidth: 1,
  },
  customizeBody: {
    gap: Spacing.three,
  },
  secondaryAction: {
    gap: Spacing.one,
  },
  sectionCardGap: {
    gap: Spacing.two,
  },
  levelBlock: {
    gap: Spacing.oneHalf,
  },
  levelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  recentList: {
    gap: Spacing.one,
  },
});
