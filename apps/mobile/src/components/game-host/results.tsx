/**
 * `<GameResults>` — Painted Realm Victory / Results Shrine for GameHost games.
 *
 * Features a full-bleed painted realm emblem banner, floating double-rimmed
 * victory medallion (`BRIO_ART.heroVictoryChest` on strong outcomes >= 0.72 or
 * domain `world.art`), joyful `<ConfettiBurst />` on high scores & completion,
 * crisp Manrope outcome headline, bold tabular `%` score, gleaming amethyst XP
 * & golden Coins gem pills, frosted stat card wrapping `{children}`, and
 * physical 3D `<TactileButton>` actions.
 *
 * Preserves ALL workout-advance CAS logic, persistence error handling,
 * SessionResultRewardCard display, perf instrumentation, and testIDs.
 */
import { router } from 'expo-router';
import { ArrowRight, Coins, Compass, Sparkles, Trophy, Zap } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';

import { BRIO_ART, getBrioWorldByCategory } from '@/brio/artwork';
import {
  ConfettiBurst,
  FloatingBob,
  TactileButton,
  TactileCard,
} from '@/brio/components';
import {
  BrioFonts,
  hexAlpha,
  useBrioTheme,
} from '@/brio/theme';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { performanceBand } from '@/components/shell/format';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import { computeMastery, type MasteryTier } from '@/mastery';
import { getGameDefinition } from '@/registry/registry';
import { finishWorkout } from '@/routing/finish-workout';
import { liveAudioHaptics, testId, type DifficultyLevel } from '@/sdk';
import { trackSessionPersist } from '@/sdk/perf';
import type { PerfMeasure } from '@/sdk/perf';
import { emitWorkoutChanged } from '@/workout/events';
import { gameHref } from '@/workout/routing';
import {
  advanceWorkoutForSession,
  type WorkoutSessionAdvanceResult,
} from '@/workout/session-advance';
import { useWorkoutSessionLaunch } from '@/workout/session-launch-context';
import type { WorkoutSessionProvenance } from '@/workout/session-provenance';
import { useGameHostResultsContext } from './game-host';

const MASTERY_TIER_LABEL: Record<MasteryTier, string> = {
  unplayed: 'Unplayed',
  learning: 'Learning',
  developing: 'Developing',
  proficient: 'Proficient',
  advanced: 'Advanced',
  mastered: 'Mastered',
};

/** Warm, non-punitive encouragement copy for off-day / warm-up runs (< 50%). */
function offDayEncouragement(normalizedResult: number): string {
  if (normalizedResult < 0.25) {
    return 'Every run builds the habit — your brain is warming up.';
  }
  return 'Solid practice — steady reps build lasting sharpness.';
}

/** Persistence lifecycle mirrored from the game reducers' `persistState`. */
export type GameResultsPersistState = 'idle' | 'started' | 'succeeded' | 'failed';

/** Authoritative reward outcome shown when the session persists successfully. */
export interface GameResultsReward {
  /** XP paid for this session (authoritative when available). */
  xp?: number;
  /** Currency delta paid for this session, when nonzero. */
  coins?: number;
}

/**
 * Explicit workout actions for the results chrome. Screens that launch from a
 * workout get these automatically from the route's launch context; this prop
 * is the deterministic injection seam for tests and future non-route hosts.
 */
export interface GameResultsWorkoutActions {
  /** Next workout leg to launch, or null when there is none left. */
  nextGameId: string | null;
  /** Optional exact ownership tuple for the next leg. */
  nextProvenance?: WorkoutSessionProvenance | null;
  /** Total legs in the workout, used only for completion presentation. */
  totalGames?: number;
  /** Activate Next Game (caller owns navigation). */
  onNextGame: () => void;
  /** True when the workout is finished (completion copy, no Next Game). */
  completed?: boolean;
}

export interface GameResultsProps {
  readonly gameId: string;
  /** Headline; defaults to the performance band when `normalizedResult` is known. */
  readonly title?: string;
  /**
   * Normalized session outcome (0..1) from the game's own result builder.
   * When provided, the artifact headline uses the shared honest band language
   * and celebration is reserved for strong/personal-best outcomes.
   */
  readonly normalizedResult?: number;
  /** Optional game-specific notice rendered directly under the headline. */
  readonly badge?: React.ReactNode;
  /** True when the session ended via a dev-only QA force hook. */
  readonly forced?: boolean;
  readonly persistState?: GameResultsPersistState;
  /** Persistence failure detail (shown alongside the error line). */
  readonly lastError?: string | null;
  /** Explicit retry callback when primary DB session persistence fails. */
  readonly onRetrySave?: () => void | Promise<void>;
  /** Optional difficulty level (auto-inherited from `<GameHost>` when omitted). */
  readonly difficulty?: DifficultyLevel | null;
  /** Optional true accuracy (0..1 or 0..100) for workout handoff without mislabeling composite score. */
  readonly accuracy?: number | null;
  /** Optional override indicating this run set or raised the Personal Best. */
  readonly isPersonalBest?: boolean;
  /** Optional override for the Mastery next-step line. */
  readonly masteryStep?: string | null;
  /** Authoritative XP/coin outcome for the reward moment. */
  readonly reward?: GameResultsReward;
  /**
   * Workout continuation after a successful persist. Omit to let the chrome
   * resolve it from the route's launch context (in-game workouts).
   */
  readonly workout?: GameResultsWorkoutActions;
  readonly onRestart: () => void;
  readonly onQuit: () => void;
  /** Stat rows (`StatRow`/`ResultRow`). */
  readonly children: React.ReactNode;
}

export function GameResults({
  gameId,
  title,
  normalizedResult,
  badge,
  forced = false,
  persistState = 'idle',
  lastError = null,
  onRetrySave,
  difficulty: difficultyProp,
  isPersonalBest: isPersonalBestProp,
  masteryStep: masteryStepProp,
  reward,
  workout,
  onRestart,
  onQuit,
  children,
}: GameResultsProps) {
  const t = useBrioTheme();
  const mintOn = (t as { mintOn?: string }).mintOn ?? '#FFFFFF';
  const hostContext = useGameHostResultsContext();
  const effectiveDifficulty = difficultyProp ?? hostContext?.difficulty ?? null;
  const definition = getGameDefinition(gameId);
  const world = getBrioWorldByCategory(definition?.primaryCategory);

  // Explicit Retry Save recovery state when primary DB persistence fails.
  // Keyed by session identity + persistState so a new session or state reset
  // discards stale retry state by derivation without setState-in-effect.
  const hostSessionId = hostContext?.sessionId ?? null;
  const retryScopeKey = `${gameId}:${hostSessionId ?? 'standalone'}:${persistState}`;
  const [retrySnapshot, setRetrySnapshot] = useState<{
    readonly key: string;
    readonly status: 'idle' | 'retrying' | 'succeeded' | 'failed';
    readonly error: string | null;
    readonly reward: GameResultsReward | null;
  } | null>(null);
  const activeRetry =
    persistState === 'failed' &&
    retrySnapshot !== null &&
    retrySnapshot.key === retryScopeKey
      ? retrySnapshot
      : null;
  const retryState = activeRetry?.status ?? 'idle';
  const retryError = activeRetry?.error ?? null;
  const retryReward = activeRetry?.reward ?? null;

  const effectivePersistState: GameResultsPersistState =
    persistState === 'failed' && retryState === 'succeeded'
      ? 'succeeded'
      : persistState === 'failed' && retryState === 'retrying'
        ? 'started'
        : persistState;
  const effectiveError = retryError ?? lastError;

  const inputRewardXp = reward?.xp;
  const inputRewardCoins = reward?.coins;

  const handleRetrySave = useCallback(() => {
    if (retryState === 'retrying') return;
    setRetrySnapshot({
      key: retryScopeKey,
      status: 'retrying',
      error: null,
      reward: null,
    });
    void (async () => {
      try {
        if (onRetrySave) {
          await onRetrySave();
          setRetrySnapshot({
            key: retryScopeKey,
            status: 'idle',
            error: null,
            reward: null,
          });
          return;
        }
        if (!hostSessionId) {
          setRetrySnapshot({
            key: retryScopeKey,
            status: 'failed',
            error: 'Unable to retry automatically — play another round or try again.',
            reward: null,
          });
          return;
        }
        const now = Date.now();
        const normalized =
          normalizedResult !== undefined && Number.isFinite(normalizedResult)
            ? Math.max(0, Math.min(1, normalizedResult))
            : 0;
        const optimisticXp = Math.max(0, Math.round(inputRewardXp ?? 0));
        const res = await getDb().sessions.completeSession({
          session: {
            id: hostSessionId,
            gameId,
            gameVersion: 1,
            generatorVersion: 1,
            scoringVersion: 1,
            seed: 0,
            difficulty: {
              level: effectiveDifficulty ?? 'normal',
              challengeRating: 0.5,
              parameters: {},
            },
            rawResult: {
              retriedFromResults: true,
              normalizedResult: normalized,
            },
            normalizedResult: normalized,
            xp: optimisticXp,
            startedAt: now,
            completedAt: now,
            durationMs: 0,
          },
        });
        setRetrySnapshot({
          key: retryScopeKey,
          status: 'succeeded',
          error: null,
          reward: {
            xp: res.completionOutcome?.xp ?? res.session.xp ?? optimisticXp,
            coins: res.completionOutcome?.currency ?? inputRewardCoins ?? 0,
          },
        });
      } catch (error: unknown) {
        setRetrySnapshot({
          key: retryScopeKey,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
          reward: null,
        });
      }
    })();
  }, [
    effectiveDifficulty,
    gameId,
    hostSessionId,
    inputRewardCoins,
    inputRewardXp,
    normalizedResult,
    onRetrySave,
    retryScopeKey,
    retryState,
  ]);

  // Dev-only perf seam (campaign 010, debt D4): bracket the session-completion
  // DB write as observed through the persistence lifecycle.
  const persistMeasureRef = useRef<PerfMeasure | null>(null);
  useEffect(() => {
    if (effectivePersistState === 'started') {
      if (persistMeasureRef.current === null) {
        persistMeasureRef.current = trackSessionPersist(gameId);
      }
      return;
    }
    const open = persistMeasureRef.current;
    if (open !== null) {
      persistMeasureRef.current = null;
      open.end({
        outcome: effectivePersistState === 'idle' ? 'superseded' : effectivePersistState,
      });
    }
  }, [effectivePersistState, gameId]);

  // ---- Campaign 023 / 081 unified Peak-End reward moment (single render, no duplicate cards).
  const { reduceAnimations: prefersReducedMotion } = useReducedMotionSetting();
  const entrance = useMemo(() => new Animated.Value(0), []);
  const rewardFiredRef = useRef(false);

  const effectiveReward = retryReward ?? reward;
  const rewardXp = effectiveReward?.xp ?? 0;
  const rewardCoins = effectiveReward?.coins ?? 0;
  const showReward =
    effectivePersistState === 'succeeded' &&
    effectiveReward !== undefined &&
    (rewardXp > 0 || rewardCoins > 0);

  // ---- Campaign 055 / 081 honest Peak-End outcome logic.
  const hasScore = normalizedResult !== undefined && Number.isFinite(normalizedResult);
  const band = hasScore ? performanceBand(normalizedResult) : null;
  const headline = title ?? band?.label ?? 'Session complete';
  const strongOutcome =
    band !== null && (band.label === 'Outstanding' || band.label === 'Strong run');
  const isCelebrate = hasScore && normalizedResult >= 0.72;
  const weakOutcome = band !== null && !strongOutcome && band.label !== 'Session complete';
  const isOffDay = hasScore && normalizedResult < 0.5;
  const inChallengeZone =
    effectiveDifficulty === 'adaptive' &&
    hasScore &&
    normalizedResult >= 0.72 &&
    normalizedResult <= 0.88;

  // Lightweight read of real Mastery progress & Personal Best after save succeeds.
  const [dbProgress, setDbProgress] = useState<{
    readonly isPersonalBest: boolean;
    readonly masteryStep: string | null;
  } | null>(null);

  useEffect(() => {
    if (
      effectivePersistState !== 'succeeded' ||
      (isPersonalBestProp !== undefined && masteryStepProp !== undefined)
    ) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const db = getDb();
        if (typeof db?.sessions?.getMasteryInputByGame !== 'function') {
          return;
        }
        const input = await db.sessions.getMasteryInputByGame(gameId);
        if (cancelled || !input) return;
        const summary = computeMastery(input);
        const tierLabel = MASTERY_TIER_LABEL[summary.tier];
        const masteryStep =
          summary.nextMilestone !== null
            ? `${tierLabel} · ${summary.nextMilestone}`
            : `${tierLabel} · Top tier reached`;
        const isPb =
          hasScore &&
          normalizedResult >= 0.5 &&
          input.sessions >= 1 &&
          normalizedResult >= input.bestNormalized - 1e-6;
        setDbProgress({ isPersonalBest: isPb, masteryStep });
      } catch {
        // Bare test harness or unavailable DB: omit optional mastery readout silently.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [effectivePersistState, gameId, hasScore, isPersonalBestProp, masteryStepProp, normalizedResult]);

  const showPersonalBest = isPersonalBestProp ?? dbProgress?.isPersonalBest ?? false;
  const resolvedMasteryStep = masteryStepProp !== undefined ? masteryStepProp : dbProgress?.masteryStep ?? null;

  useEffect(() => {
    if (effectivePersistState === 'idle' || effectivePersistState === 'started') {
      rewardFiredRef.current = false;
      entrance.setValue(0);
      return;
    }
    if (!showReward || rewardFiredRef.current) {
      return;
    }
    rewardFiredRef.current = true;
    liveAudioHaptics.feedback(weakOutcome ? 'tap' : 'reward');
    if (prefersReducedMotion) {
      entrance.setValue(1);
      return;
    }
    return launchAnimation(
      Animated.timing(entrance, {
        toValue: 1,
        duration: Motion.entrance,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
  }, [effectivePersistState, showReward, prefersReducedMotion, entrance, weakOutcome]);

  const rewardAnimatedStyle = useMemo(
    () => ({
      opacity: entrance,
      transform: [
        {
          translateY: entrance.interpolate({
            inputRange: [0, 1],
            outputRange: [12, 0],
          }),
        },
      ],
    }),
    [entrance],
  );

  // ---- Workout continuation (durable CAS).
  const workoutLaunch = useWorkoutSessionLaunch();
  const launchOwnsThisGame = workoutLaunch !== null && workoutLaunch.gameId === gameId;
  const [derivedAdvance, setDerivedAdvance] =
    useState<WorkoutSessionAdvanceResult | null>(null);
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [advanceAttempt, setAdvanceAttempt] = useState(0);
  const advancedLaunchRef = useRef<string | null>(null);

  useEffect(() => {
    if (workout !== undefined || !launchOwnsThisGame) {
      return;
    }
    if (effectivePersistState !== 'succeeded') {
      advancedLaunchRef.current = null;
      return;
    }
    const launchKey = `${workoutLaunch.instanceKey}:${workoutLaunch.legIndex}`;
    if (advancedLaunchRef.current === launchKey) {
      return;
    }
    advancedLaunchRef.current = launchKey;
    setAdvanceError(null);

    let cancelled = false;
    void advanceWorkoutForSession({
      gameId,
      workoutProvenance: workoutLaunch,
    })
      .then((result) => {
        if (!cancelled) {
          setDerivedAdvance(result);
        }
        if (result.advanced) {
          emitWorkoutChanged();
        }
      })
      .catch((error: unknown) => {
        console.error('[game-results] workout advance failed', error);
        if (!cancelled) {
          setAdvanceError('Workout progress could not be saved');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [effectivePersistState, workout, launchOwnsThisGame, workoutLaunch, gameId, advanceAttempt]);

  const retryWorkoutAdvance = useCallback(() => {
    if (advanceError === null) return;
    advancedLaunchRef.current = null;
    setAdvanceError(null);
    setAdvanceAttempt((attempt) => attempt + 1);
  }, [advanceError]);

  const succeeded = effectivePersistState === 'succeeded';
  const nextGameId =
    workout !== undefined
      ? workout.nextGameId
      : succeeded
        ? (derivedAdvance?.nextGameId ?? null)
        : null;
  const nextProvenance = workout?.nextProvenance ?? derivedAdvance?.nextProvenance ?? null;
  const workoutCompleted =
    workout !== undefined
      ? workout.completed === true
      : succeeded && derivedAdvance?.completed === true;
  const showNextGame = succeeded && nextGameId !== null;
  const showWorkoutComplete = succeeded && workoutCompleted && !showNextGame;
  const showAdvanceError =
    succeeded && advanceError !== null && !showNextGame && !showWorkoutComplete;
  const nextGameDef = nextGameId ? getGameDefinition(nextGameId) : undefined;
  const nextGameName = nextGameId ? (nextGameDef?.name ?? nextGameId) : null;
  const nextWorld = nextGameDef ? getBrioWorldByCategory(nextGameDef.primaryCategory) : null;
  const scorePercent = hasScore ? Math.round(normalizedResult * 100) : 0;
  const heroArt = isCelebrate ? BRIO_ART.heroVictoryChest : world.art;
  // Single honest confetti burst gated strictly to strong runs (>= 72%) or workout completion.
  const showConfetti = isCelebrate || strongOutcome || showWorkoutComplete;

  const nextPosition = nextProvenance ? nextProvenance.legIndex + 1 : null;
  const workoutTotalGames =
    workout?.totalGames ??
    derivedAdvance?.instance?.gameIds.length ??
    (workoutCompleted && workoutLaunch ? workoutLaunch.legIndex + 1 : null);
  const workoutSkipped = new Set(derivedAdvance?.instance?.skippedIndices ?? []).size;
  const completionProgress = workoutTotalGames
    ? workoutSkipped > 0
      ? `${Math.max(0, workoutTotalGames - workoutSkipped)} games played · ${workoutSkipped} skipped`
      : `${workoutTotalGames}/${workoutTotalGames} games complete`
    : 'All games complete';
  const nextGameDetail = nextGameName
    ? `${nextGameName}${nextPosition !== null ? ` · Game ${nextPosition}${workoutTotalGames ? ` of ${workoutTotalGames}` : ''}` : ''}`
    : undefined;

  const onNextGame = useCallback(() => {
    if (workout !== undefined) {
      workout.onNextGame();
      return;
    }
    if (derivedAdvance?.nextGameId) {
      router.push(
        gameHref(derivedAdvance.nextGameId, derivedAdvance.nextProvenance),
      );
    }
  }, [workout, derivedAdvance]);

  return (
    <View style={styles.section} testID={testId(gameId, 'results')}>
      {/* Painted Realm Victory / Results Shrine */}
      <View
        testID={testId(gameId, 'result-artifact')}
        accessibilityLiveRegion="polite"
        style={[
          styles.ceremonyCard,
          {
            backgroundColor: t.cardGlassStrong,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
            boxShadow: t.dark
              ? '0 14px 36px rgba(4, 7, 22, 0.46)'
              : '0 10px 28px rgba(56, 40, 24, 0.10)',
          },
        ]}>
        {showConfetti ? (
          <ConfettiBurst
            trigger={1}
            count={18}
            radius={96}
          />
        ) : null}

        {/* Painted realm emblem header banner */}
        <View
          style={[
            styles.realmHeaderBanner,
            { backgroundColor: t.dark ? world.darkBg : world.pastelBg },
          ]}>
          <Image
            source={world.art}
            style={styles.realmHeaderImg}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
          <View style={[styles.realmHeaderScrim, { pointerEvents: 'none' }]} />
          <View style={styles.realmHeaderBadgeRow}>
            <View
              style={[
                styles.gameTagPill,
                {
                  backgroundColor: t.dark
                    ? 'rgba(14, 21, 48, 0.86)'
                    : 'rgba(255, 252, 246, 0.92)',
                  borderColor: t.dark
                    ? 'rgba(205, 226, 255, 0.28)'
                    : 'rgba(255, 255, 255, 0.86)',
                },
              ]}>
              <View style={[styles.gameTagDot, { backgroundColor: world.accent }]} />
              <Text
                numberOfLines={1}
                style={[
                  styles.gameTagText,
                  { color: t.ink, fontFamily: BrioFonts.display },
                ]}>
                {world.realmTitle} · {definition?.name ?? world.name}
              </Text>
            </View>
          </View>
        </View>
        <View style={[styles.realmAccentSeam, { backgroundColor: world.accent }]} />

        <View style={styles.ceremonyBody}>
          <View style={styles.artStage}>
            <FloatingBob amplitude={3} duration={3400}>
              <View
                style={[
                  styles.artFrameOuter,
                  {
                    backgroundColor: t.cardGlassStrong,
                    borderColor: hexAlpha(world.accent, t.dark ? 0.65 : 0.48),
                    borderBottomColor: world.lip,
                    boxShadow: t.dark
                      ? `0 8px 22px ${hexAlpha(world.accent, 0.36)}`
                      : `0 8px 18px ${hexAlpha(world.accent, 0.22)}`,
                  },
                ]}>
                <View
                  style={[
                    styles.artFrame,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}>
                  <Image
                    source={heroArt}
                    style={styles.artImage}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                    testID={testId(gameId, 'result-world')}
                  />
                </View>
              </View>
            </FloatingBob>
          </View>

          <Text
            testID={testId(gameId, 'result-headline')}
            style={[
              styles.headline,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {headline}
          </Text>

          {hasScore ? (
            <View style={styles.scoreBlock}>
              <AnimatedNumber
                value={scorePercent}
                format={(n) => `${Math.round(n)}%`}
                type="numeralXl"
                themeColor="text"
                testID={testId(gameId, 'result-performance')}
              />
              <Text
                style={[
                  styles.scoreLabelCaption,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                Score
              </Text>
            </View>
          ) : null}

          {isOffDay && hasScore ? (
            <View
              testID={testId(gameId, 'off-day-copy')}
              style={[
                styles.offDayCard,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Text
                style={[
                  styles.offDayText,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                {offDayEncouragement(normalizedResult)}
              </Text>
            </View>
          ) : null}

          {inChallengeZone || showPersonalBest ? (
            <View style={styles.highlightBadgesRow}>
              {inChallengeZone ? (
                <View
                  testID={testId(gameId, 'challenge-zone-badge')}
                  style={[
                    styles.highlightPill,
                    {
                      backgroundColor: t.mintSoft,
                      borderColor: hexAlpha(t.mint, t.dark ? 0.5 : 0.36),
                    },
                  ]}>
                  <Compass size={13} color={t.mintText} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.highlightPillText,
                      { color: t.mintText, fontFamily: BrioFonts.display },
                    ]}>
                    In the Challenge Zone
                  </Text>
                </View>
              ) : null}
              {showPersonalBest ? (
                <View
                  testID={testId(gameId, 'personal-best-badge')}
                  style={[
                    styles.highlightPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.5 : 0.36),
                    },
                  ]}>
                  <Trophy size={13} color={t.amberText} strokeWidth={2.4} />
                  <Text
                    style={[
                      styles.highlightPillText,
                      { color: t.amberText, fontFamily: BrioFonts.display },
                    ]}>
                    Personal Best
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {resolvedMasteryStep ? (
            <View
              testID={testId(gameId, 'mastery-step')}
              style={[
                styles.masteryStepPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Sparkles size={13} color={world.accent} strokeWidth={2.3} />
              <Text
                style={[
                  styles.masteryStepText,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                {resolvedMasteryStep}
              </Text>
            </View>
          ) : null}

          {showReward ? (
            <Animated.View
              testID={testId(gameId, 'reward')}
              accessibilityLiveRegion="polite"
              style={[styles.unifiedRewardBlock, rewardAnimatedStyle]}>
              <Text
                style={[
                  styles.eyebrowText,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                Reward
              </Text>
              <View style={styles.rewardPillsRow}>
                {rewardXp > 0 ? (
                  <View
                    style={[
                      styles.rewardPill,
                      {
                        backgroundColor: t.violetSoft,
                        borderColor: hexAlpha(t.violet, t.dark ? 0.52 : 0.36),
                        borderBottomColor: hexAlpha(t.violetLip, t.dark ? 0.65 : 0.42),
                      },
                    ]}>
                    <Zap size={14} color={t.violetText} strokeWidth={2.4} />
                    <Text
                      style={[
                        styles.rewardPillText,
                        { color: t.violetText, fontFamily: BrioFonts.monoBold },
                      ]}>
                      +{Math.round(rewardXp)} XP
                    </Text>
                  </View>
                ) : null}
                {rewardCoins > 0 ? (
                  <View
                    style={[
                      styles.rewardPill,
                      {
                        backgroundColor: t.amberSoft,
                        borderColor: hexAlpha(t.amber, t.dark ? 0.52 : 0.38),
                        borderBottomColor: hexAlpha(t.amberLip, t.dark ? 0.65 : 0.42),
                      },
                    ]}>
                    <Coins size={14} color={t.amberText} strokeWidth={2.4} />
                    <Text
                      style={[
                        styles.rewardPillText,
                        { color: t.amberText, fontFamily: BrioFonts.monoBold },
                      ]}>
                      +{Math.round(rewardCoins)} coin{Math.round(rewardCoins) === 1 ? '' : 's'}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[
                  styles.rewardSavedCaption,
                  { color: t.inkMuted, fontFamily: BrioFonts.sans },
                ]}>
                Progress saved
              </Text>
            </Animated.View>
          ) : null}

          {badge ? <View style={styles.badgeSlot}>{badge}</View> : null}
        </View>
      </View>

      {effectivePersistState === 'failed' ? (
        <TactileCard
          backgroundColor={t.coralSoft}
          borderColor={hexAlpha(t.coral, 0.38)}
          lipColor={hexAlpha(t.coralLip, 0.36)}
          padding={14}
          radius={18}
          style={styles.persistErrorCard}>
          <ThemedText
            type="small"
            themeColor="dangerText"
            testID={testId(gameId, 'persist-error')}
            accessibilityLiveRegion="polite">
            Your session could not be saved. {effectiveError ?? ''}
          </ThemedText>
          <TactileButton
            testID={testId(gameId, 'persist-retry')}
            label={retryState === 'retrying' ? 'Saving…' : 'Retry Save'}
            tone="primary"
            compact
            disabled={retryState === 'retrying'}
            onPress={handleRetrySave}
          />
        </TactileCard>
      ) : null}

      {forced ? (
        <ThemedText type="caption" themeColor="warningText" testID={testId(gameId, 'forced-badge')}>
          QA-forced session
        </ThemedText>
      ) : null}

      {showWorkoutComplete ? (
        <View
          testID={testId(gameId, 'workout-complete')}
          accessibilityLiveRegion="polite"
          style={[
            styles.workoutCompleteCard,
            {
              backgroundColor: t.mintSoft,
              borderColor: hexAlpha(t.mint, t.dark ? 0.42 : 0.28),
              borderBottomColor: hexAlpha(t.mintLip, t.dark ? 0.62 : 0.36),
            },
          ]}>
          <View style={styles.completionHeader}>
            <Sparkles size={18} color={t.mint} strokeWidth={2.4} />
            <Text
              style={[
                styles.completionTitle,
                { color: t.mintText, fontFamily: BrioFonts.display },
              ]}>
              Workout complete
            </Text>
          </View>
          <Text
            testID={testId(gameId, 'workout-progress')}
            style={[
              styles.completionProgressText,
              { color: t.ink, fontFamily: BrioFonts.mono },
            ]}>
            {completionProgress}
          </Text>
          <Text
            style={[
              styles.subtleMeta,
              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
            ]}>
            This workout is saved. Nice work.
          </Text>
        </View>
      ) : null}

      {showNextGame ? (
        <TactileCard
          testID={testId(gameId, 'next-context')}
          backgroundColor={t.cardGlassStrong}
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
              testID={testId(gameId, 'next-title')}
              style={[
                styles.upNextTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {nextGameName}
            </Text>
            {nextPosition !== null ? (
              <Text
                style={[
                  styles.subtleMeta,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                Game {nextPosition}{workoutTotalGames ? ` of ${workoutTotalGames}` : ''} · progress saved
              </Text>
            ) : null}
          </View>
        </TactileCard>
      ) : null}

      {showAdvanceError ? (
        <TactileCard
          backgroundColor={t.coralSoft}
          borderColor={hexAlpha(t.coral, 0.38)}
          lipColor={hexAlpha(t.coralLip, 0.36)}
          padding={14}
          radius={18}>
          <ThemedText
            type="small"
            themeColor="dangerText"
            testID={testId(gameId, 'workout-advance-error')}
            accessibilityLiveRegion="polite">
            {advanceError}
          </ThemedText>
        </TactileCard>
      ) : null}

      <View style={styles.buttonRow}>
        {showAdvanceError ? (
          <TactileButton
            testID={testId(gameId, 'workout-advance-retry')}
            style={styles.fullRowButton}
            label="Retry workout progress"
            sublabel="Your game is already saved"
            tone="primary"
            onPress={retryWorkoutAdvance}
          />
        ) : null}
        {showNextGame ? (
          <TactileButton
            testID={testId(gameId, 'next-game')}
            style={styles.fullRowButton}
            label="Next Game"
            sublabel={nextGameDetail}
            tone="primary"
            rightIcon={<ArrowRight size={18} color={t.primaryOn} strokeWidth={2.5} />}
            onPress={onNextGame}
          />
        ) : null}
        {showWorkoutComplete ? (
          <TactileButton
            testID={testId(gameId, 'finish-workout')}
            style={styles.fullRowButton}
            label="Finish workout"
            sublabel="Back to Today"
            tone="mint"
            rightIcon={<ArrowRight size={18} color={mintOn} strokeWidth={2.5} />}
            // Next Game uses push, so the navigation stack contains the prior
            // legs. Finish must clear that stack and return to Today rather
            // than using the generic game-level back action.
            onPress={finishWorkout}
          />
        ) : null}
        <TactileButton
          testID={testId(gameId, 'restart')}
          style={styles.equalButton}
          label="Play Again"
          tone={showNextGame || showWorkoutComplete ? 'surface' : 'primary'}
          onPress={onRestart}
        />
        <TactileButton
          testID={testId(gameId, 'quit')}
          style={styles.equalButton}
          label="Done"
          tone="surface"
          onPress={onQuit}
        />
      </View>

      <TactileCard
        backgroundColor={t.cardGlassStrong}
        padding={16}
        radius={22}
        style={styles.factsCard}
        testID={testId(gameId, 'result-facts')}>
        {children}
      </TactileCard>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 16,
  },
  ceremonyCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 3.5,
    overflow: 'hidden',
  },
  realmHeaderBanner: {
    width: '100%',
    height: 92,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-start',
    alignItems: 'center',
  },
  realmHeaderImg: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  realmHeaderScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(10, 14, 32, 0.26)',
  },
  realmHeaderBadgeRow: {
    paddingTop: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  realmAccentSeam: {
    height: 3,
    width: '100%',
  },
  ceremonyBody: {
    paddingHorizontal: 22,
    paddingBottom: 24,
    alignItems: 'center',
    gap: 8,
  },
  gameTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  gameTagDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  gameTagText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.15,
  },
  artStage: {
    marginTop: -42,
    marginBottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artFrameOuter: {
    padding: 4,
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
  },
  artFrame: {
    width: 82,
    height: 82,
    borderRadius: 19,
    borderWidth: 1,
    overflow: 'hidden',
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  headline: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  scoreBlock: {
    alignItems: 'center',
    marginTop: 2,
    gap: 2,
  },
  scoreLabelCaption: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  offDayCard: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 4,
    maxWidth: '100%',
  },
  offDayText: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  highlightBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  highlightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  highlightPillText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  masteryStepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
    maxWidth: '100%',
  },
  masteryStepText: {
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: 'center',
    flexShrink: 1,
  },
  unifiedRewardBlock: {
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  rewardSavedCaption: {
    fontSize: 12,
    lineHeight: 16,
  },
  persistErrorCard: {
    gap: 10,
  },
  rewardPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 9,
  },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2.5,
  },
  rewardPillText: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  badgeSlot: {
    marginTop: 6,
    alignItems: 'center',
  },
  workoutCompleteCard: {
    borderRadius: 20,
    borderWidth: 1,
    borderBottomWidth: 3,
    padding: 16,
    gap: 6,
  },
  completionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  completionTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  completionProgressText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  subtleMeta: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  },
  upNextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  upNextThumb: {
    width: 54,
    height: 54,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  upNextArt: {
    width: '100%',
    height: '100%',
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrowText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  upNextTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fullRowButton: {
    flexBasis: '100%',
  },
  equalButton: {
    flexBasis: 0,
    flexGrow: 1,
  },
  factsCard: {
    gap: Spacing.half,
  },
});
