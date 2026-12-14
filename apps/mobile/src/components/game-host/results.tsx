/**
 * `<GameResults>` — shared results-view chrome for GameHost-based games
 * (campaign 010, architecture-debt D1; campaign 023 reward moment).
 *
 * Owns the results layout every game duplicated: the outcome headline, an
 * optional game-specific badge slot (e.g. Reaction Time's "ended early"
 * notice), the game's stat rows, the persistence-failure error line, the
 * bounded reward, workout continuation/completion, and the Play again / Done
 * actions. Games pass their stat rows as children.
 *
 * Campaign 023: games may pass `reward` with the authoritative XP/coin
 * outcome. When persistence succeeds, the results view plays a bounded
 * entrance-animated reward card and fires the canonical `reward` feedback
 * event once per completion (sound/haptics resolve through the global
 * sensory service, so mute settings are always respected).
 */
import { router } from 'expo-router';
import { finishWorkout } from '@/routing/finish-workout';
import { Crown, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';

import { liveAudioHaptics, testId } from '@/sdk';
import { trackSessionPersist } from '@/sdk/perf';
import type { PerfMeasure } from '@/sdk/perf';
import { ThemedText } from '@/components/themed-text';
import { performanceBand } from '@/components/shell/format';
import { AnimatedNumber } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { GameButton } from '@/components/game-ui';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { Motion, Spacing } from '@/constants/theme';
import { CORTEX_HERO_ART, getCortexDomainByCategory } from '@/reboot/artwork';
import { DisplayHead, LiveSparkPulse, MonoLabel } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { getGameDefinition } from '@/registry/registry';
import { Fonts } from '@/theme/tokens';
import { SessionResultRewardCard } from './session-result-summary';
import {
  advanceWorkoutForSession,
  type WorkoutSessionAdvanceResult,
} from '@/workout/session-advance';
import { emitWorkoutChanged } from '@/workout/events';
import { useWorkoutSessionLaunch } from '@/workout/session-launch-context';
import { gameHref } from '@/workout/routing';
import type { WorkoutSessionProvenance } from '@/workout/session-provenance';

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
  reward,
  workout,
  onRestart,
  onQuit,
  children,
}: GameResultsProps) {
  const p = useCortexTheme();
  const definition = getGameDefinition(gameId);
  const domainMeta = getCortexDomainByCategory(definition?.primaryCategory);
  // Dev-only perf seam (campaign 010, debt D4): bracket the session-completion
  // DB write as observed through the persistence lifecycle — from the first
  // render showing 'started' to the terminal 'succeeded'/'failed', or back to
  // 'idle' when a restart supersedes an in-flight write. Includes a little
  // React scheduling slack around the awaited write; unmounting mid-write
  // drops the sample instead of recording a truncated duration.
  const persistMeasureRef = useRef<PerfMeasure | null>(null);
  useEffect(() => {
    if (persistState === 'started') {
      if (persistMeasureRef.current === null) {
        persistMeasureRef.current = trackSessionPersist(gameId);
      }
      return;
    }
    const open = persistMeasureRef.current;
    if (open !== null) {
      persistMeasureRef.current = null;
      open.end({ outcome: persistState === 'idle' ? 'superseded' : persistState });
    }
  }, [persistState, gameId]);

  // ---- Campaign 023 reward moment. The card appears only after the
  // authoritative write succeeds, so the shown XP/coins can never precede (or
  // contradict) persistence. Feedback fires exactly once per completion; the
  // ref re-arms when a restart moves the lifecycle back to idle/started.
  const prefersReducedMotion = usePrefersReducedMotion();
  const entrance = useMemo(() => new Animated.Value(0), []);
  const rewardFiredRef = useRef(false);

  const rewardXp = reward?.xp ?? 0;
  const rewardCoins = reward?.coins ?? 0;
  const showReward =
    persistState === 'succeeded' && reward !== undefined && (rewardXp > 0 || rewardCoins > 0);

  // ---- Campaign 055 honest result logic. The band is derived from the
  // session's own normalized performance when the game provides it; a weak
  // outcome never borrows success colour, copy or confetti. Strong and
  // personal-best outcomes keep the celebration beat.
  const band =
    normalizedResult !== undefined && Number.isFinite(normalizedResult)
      ? performanceBand(normalizedResult)
      : null;
  const headline = title ?? band?.label ?? 'Session complete';
  const strongOutcome =
    band !== null && (band.label === 'Outstanding' || band.label === 'Strong run');
  const weakOutcome = band !== null && !strongOutcome && band.label !== 'Session complete';

  useEffect(() => {
    if (persistState === 'idle' || persistState === 'started') {
      rewardFiredRef.current = false;
      entrance.setValue(0);
      return;
    }
    if (!showReward || rewardFiredRef.current) {
      return;
    }
    rewardFiredRef.current = true;
    // Canonical feedback event: resolves to the reward SFX + success haptic
    // only when the user's sensory settings allow it. Weak outcomes still
    // acknowledge the saved session but never borrow the success sting.
    liveAudioHaptics.feedback(weakOutcome ? 'tap' : 'reward');
    if (prefersReducedMotion) {
      entrance.setValue(1);
      return;
    }
    // 061: launchAnimation stops the driver on unmount (fast Done/Next taps
    // orphan it). Curves and reduced-motion behavior are unchanged.
    return launchAnimation(
      Animated.timing(entrance, {
        toValue: 1,
        duration: Motion.entrance,
        easing: Easing.out(Easing.back(1.4)),
        useNativeDriver: true,
      }),
    );
  }, [persistState, showReward, prefersReducedMotion, entrance, weakOutcome]);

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

  // ---- Workout continuation (frontier audit `in-game-workout-next-leg`).
  // A workout-launched session advances the SAME durable CAS `/results` uses,
  // only after the session itself persisted. The route supplies ownership via
  // the launch context, so the 42 screens inherit this without new props.
  const workoutLaunch = useWorkoutSessionLaunch();
  const launchOwnsThisGame = workoutLaunch !== null && workoutLaunch.gameId === gameId;
  const [derivedAdvance, setDerivedAdvance] =
    useState<WorkoutSessionAdvanceResult | null>(null);
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [advanceAttempt, setAdvanceAttempt] = useState(0);
  // Re-arms on restart (idle/started) so a replayed session resolves fresh
  // navigation from durable state instead of reusing the previous leg's view.
  const advancedLaunchRef = useRef<string | null>(null);

  useEffect(() => {
    if (workout !== undefined || !launchOwnsThisGame) {
      return;
    }
    if (persistState !== 'succeeded') {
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
        // Home keeps its durable row fresh without a focus event (the /results
        // hook emits the same event after a committed advance).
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
  }, [persistState, workout, launchOwnsThisGame, workoutLaunch, gameId, advanceAttempt]);

  const retryWorkoutAdvance = useCallback(() => {
    // Retry only the durable workout CAS, never the already-saved session or
    // its rewards. Clearing the visible error also removes this retry action
    // while the request is pending, preventing repeated submissions.
    if (advanceError === null) return;
    advancedLaunchRef.current = null;
    setAdvanceError(null);
    setAdvanceAttempt((attempt) => attempt + 1);
  }, [advanceError]);

  const succeeded = persistState === 'succeeded';
  const nextGameId = workout !== undefined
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
  const nextDomainMeta = nextGameDef ? getCortexDomainByCategory(nextGameDef.primaryCategory) : null;
  const hasScore = normalizedResult !== undefined && Number.isFinite(normalizedResult);
  const scorePercent = hasScore ? Math.round(normalizedResult * 100) : 0;
  const heroArt = strongOutcome ? CORTEX_HERO_ART.achievementCrown : domainMeta.artwork;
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
      {/* CORTEX Observatory Result Hero */}
      <View
        testID={testId(gameId, 'result-artifact')}
        accessibilityLiveRegion="polite"
        style={[
          styles.heroCard,
          {
            backgroundColor: p.stage,
            borderColor: strongOutcome ? p.brass : p.stageBorder,
          },
        ]}>
        <View style={styles.heroTopRow}>
          <View style={styles.heroPlate}>
            {strongOutcome ? (
              <Crown size={13} color={p.brass} strokeWidth={2.4} />
            ) : (
              <LiveSparkPulse color={p.phosphor} size={6} />
            )}
            <MonoLabel color={strongOutcome ? p.brass : p.phosphor} size={10}>
              {strongOutcome
                ? 'HONOR RUN'
                : `${domainMeta.chapter} / ${domainMeta.category}`}
            </MonoLabel>
          </View>
          {definition?.name ? (
            <MonoLabel color={p.stageMuted} size={10}>
              {definition.name}
            </MonoLabel>
          ) : null}
        </View>

        <View style={styles.heroMainRow}>
          <View
            style={[
              styles.heroArtFrame,
              {
                borderColor: strongOutcome ? p.brass : p.stageBorder,
                backgroundColor: p.stageRaised,
              },
            ]}>
            <Image
              source={heroArt}
              style={styles.heroArtImage}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
              testID={testId(gameId, 'result-world')}
            />
          </View>

          <View style={styles.heroCopy}>
            <DisplayHead size={28} color={p.stageInk}>
              <Text testID={testId(gameId, 'result-headline')}>{headline}</Text>
            </DisplayHead>
            {hasScore ? (
              <View style={styles.scoreRow}>
                <AnimatedNumber
                  value={scorePercent}
                  format={(n) => `${Math.round(n)}%`}
                  type="numeralLg"
                  themeColor="stageInk"
                  testID={testId(gameId, 'result-performance')}
                />
                <MonoLabel color={p.stageMuted} size={10}>
                  PERFORMANCE
                </MonoLabel>
              </View>
            ) : null}
          </View>
        </View>

        {badge ? <View style={styles.badgeSlot}>{badge}</View> : null}
      </View>

      {persistState === 'failed' ? (
        <ThemedText
          type="small"
          themeColor="dangerText"
          testID={testId(gameId, 'persist-error')}
          accessibilityLiveRegion="polite">
          Your session could not be saved. {lastError ?? ''}
        </ThemedText>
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
              backgroundColor: p.emeraldSoft,
              borderColor: p.emerald,
            },
          ]}>
          <View style={styles.completionHeader}>
            <Sparkles size={18} color={p.emerald} strokeWidth={2.4} />
            <Text
              style={[
                styles.completionTitle,
                { color: p.emerald, fontFamily: Fonts.sans },
              ]}>
              Workout complete
            </Text>
          </View>
          <Text
            testID={testId(gameId, 'workout-progress')}
            style={[
              styles.completionProgressText,
              { color: p.ink, fontFamily: Fonts.mono },
            ]}>
            {completionProgress}
          </Text>
          <ThemedText type="bodySmall" themeColor="textSecondary">
            This workout is saved. Nice work.
          </ThemedText>
        </View>
      ) : null}
      {showReward ? (
        <SessionResultRewardCard
          testID={testId(gameId, 'reward')}
          reward={{
            xp: rewardXp,
            coins: rewardCoins,
            caption: 'Progress saved',
            tone: strongOutcome ? 'success' : 'neutral',
            animatedStyle: rewardAnimatedStyle,
            celebrate: strongOutcome,
            confettiSeed: `reward-${gameId}`,
            confettiCount: 14,
          }}
        />
      ) : null}
      {showNextGame ? (
        <View
          testID={testId(gameId, 'next-context')}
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
            <Text
              testID={testId(gameId, 'next-title')}
              style={[
                styles.upNextTitle,
                { color: p.ink, fontFamily: Fonts.sans },
              ]}>
              {nextGameName}
            </Text>
            {nextPosition !== null ? (
              <ThemedText type="caption" themeColor="textSecondary">
                Game {nextPosition}{workoutTotalGames ? ` of ${workoutTotalGames}` : ''} · progress saved
              </ThemedText>
            ) : null}
          </View>
        </View>
      ) : null}
      {showAdvanceError ? (
        <ThemedText
          type="small"
          themeColor="dangerText"
          testID={testId(gameId, 'workout-advance-error')}
          accessibilityLiveRegion="polite">
          {advanceError}
        </ThemedText>
      ) : null}

      <View style={styles.buttonRow}>
        {showAdvanceError ? (
          <GameButton
            testID={testId(gameId, 'workout-advance-retry')}
            style={styles.fullRowButton}
            label="Retry workout progress"
            sublabel="Your game is already saved"
            onPress={retryWorkoutAdvance}
          />
        ) : null}
        {showNextGame ? (
          <GameButton
            testID={testId(gameId, 'next-game')}
            style={styles.fullRowButton}
            label="Next game"
            sublabel={nextGameDetail}
            onPress={onNextGame}
          />
        ) : null}
        {showWorkoutComplete ? (
          <GameButton
            testID={testId(gameId, 'finish-workout')}
            style={styles.fullRowButton}
            label="Finish workout"
            sublabel="Back to Today"
            // Next Game uses push, so the navigation stack contains the prior
            // legs. Finish must clear that stack and return to Today rather
            // than using the generic game-level back action (which would land
            // on the previous result screen).
            onPress={finishWorkout}
          />
        ) : null}
        <GameButton
          testID={testId(gameId, 'restart')}
          style={styles.equalButton}
          label="Play again"
          variant={showNextGame || showWorkoutComplete ? 'secondary' : 'primary'}
          onPress={onRestart}
        />
        <GameButton
          testID={testId(gameId, 'quit')}
          style={styles.equalButton}
          label="Done"
          variant="secondary"
          onPress={onQuit}
        />
      </View>
      <View style={styles.facts} testID={testId(gameId, 'result-facts')}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  heroCard: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 18,
    gap: 14,
    overflow: 'hidden',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroPlate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  heroArtFrame: {
    width: 78,
    height: 78,
    borderRadius: 16,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  heroArtImage: {
    width: '100%',
    height: '100%',
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  badgeSlot: {
    marginTop: 2,
  },
  workoutCompleteCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  completionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  completionProgressText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  upNextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  upNextThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  upNextTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  facts: {
    gap: Spacing.half,
  },
  completionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  fullRowButton: {
    flexBasis: '100%',
  },
  equalButton: {
    flexBasis: 0,
    flexGrow: 1,
  },
});
