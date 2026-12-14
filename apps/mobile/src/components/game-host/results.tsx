/**
 * `<GameResults>` — PRISM Opal-style Crystal Reveal Ceremony for GameHost games.
 *
 * Centered floating 3D optical sculpture (`PRISM_HERO_ART.apexRelic` on strong
 * outcomes, domain 3D sculpture otherwise) with radial AuraHalo and
 * `<ParticleBurst />` on strong outcomes, monumental Instrument Serif outcome
 * headline, huge tabular JetBrainsMono score `%`, clean hairline-separated
 * stat rows, and luminous white/obsidian pill action buttons.
 *
 * Preserves ALL workout-advance CAS logic, persistence error handling,
 * SessionResultRewardCard display, perf instrumentation, and testIDs.
 */
import { router } from 'expo-router';
import { ArrowRight, Sparkles } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { performanceBand } from '@/components/shell/format';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber } from '@/components/ui';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, Spacing } from '@/constants/theme';
import { PRISM_HERO_ART, getPrismWorldByCategory } from '@/prism/artwork';
import { AuraHalo, LevitatingFloat, ParticleBurst } from '@/prism/juice';
import { LuminousButton, QuietLabel, SerifHeading } from '@/prism/primitives';
import { PrismFonts, hexAlpha, usePrismTheme } from '@/prism/theme';
import { getGameDefinition } from '@/registry/registry';
import { finishWorkout } from '@/routing/finish-workout';
import { liveAudioHaptics, testId } from '@/sdk';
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
import { SessionResultRewardCard } from './session-result-summary';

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
  const p = usePrismTheme();
  const definition = getGameDefinition(gameId);
  const world = getPrismWorldByCategory(definition?.primaryCategory);

  // Dev-only perf seam (campaign 010, debt D4): bracket the session-completion
  // DB write as observed through the persistence lifecycle.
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

  // ---- Campaign 023 reward moment.
  const prefersReducedMotion = usePrefersReducedMotion();
  const entrance = useMemo(() => new Animated.Value(0), []);
  const rewardFiredRef = useRef(false);

  const rewardXp = reward?.xp ?? 0;
  const rewardCoins = reward?.coins ?? 0;
  const showReward =
    persistState === 'succeeded' && reward !== undefined && (rewardXp > 0 || rewardCoins > 0);

  // ---- Campaign 055 honest result logic.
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
    liveAudioHaptics.feedback(weakOutcome ? 'tap' : 'reward');
    if (prefersReducedMotion) {
      entrance.setValue(1);
      return;
    }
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
    if (advanceError === null) return;
    advancedLaunchRef.current = null;
    setAdvanceError(null);
    setAdvanceAttempt((attempt) => attempt + 1);
  }, [advanceError]);

  const succeeded = persistState === 'succeeded';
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
  const nextWorld = nextGameDef ? getPrismWorldByCategory(nextGameDef.primaryCategory) : null;
  const hasScore = normalizedResult !== undefined && Number.isFinite(normalizedResult);
  const scorePercent = hasScore ? Math.round(normalizedResult * 100) : 0;
  const heroArt = strongOutcome ? PRISM_HERO_ART.apexRelic : world.artwork;
  const heroGlow = strongOutcome ? '#F5C953' : world.glow;
  const heroSecondaryGlow = strongOutcome ? '#A5B4FC' : world.secondaryGlow;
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
      {/* PRISM Opal-Style Crystal Reveal Ceremony */}
      <View
        testID={testId(gameId, 'result-artifact')}
        accessibilityLiveRegion="polite"
        style={[
          styles.ceremonyStage,
          {
            backgroundColor: '#000000',
            borderColor: p.dark ? 'transparent' : 'rgba(12, 13, 17, 0.08)',
            borderWidth: p.dark ? 0 : 1,
          },
        ]}>
        <ParticleBurst
          trigger={strongOutcome ? 1 : 0}
          color={heroGlow}
          radius={136}
        />

        <QuietLabel color="rgba(247, 248, 250, 0.56)" size={11}>
          {definition?.name ?? world.name}
        </QuietLabel>

        <View style={styles.sculptureWrap}>
          <AuraHalo
            color={heroGlow}
            secondaryColor={heroSecondaryGlow}
            size={240}
            intensity={strongOutcome ? 0.48 : 0.36}
            style={StyleSheet.absoluteFill}
          />
          <LevitatingFloat amplitude={5.5} duration={3400}>
            <Image
              source={heroArt}
              style={styles.sculptureImage}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
              testID={testId(gameId, 'result-world')}
            />
          </LevitatingFloat>
        </View>

        <SerifHeading size={38} color="#F7F8FA" align="center">
          <Text testID={testId(gameId, 'result-headline')}>{headline}</Text>
        </SerifHeading>

        {hasScore ? (
          <View style={styles.scoreBlock}>
            <AnimatedNumber
              value={scorePercent}
              format={(n) => `${Math.round(n)}%`}
              type="numeralXl"
              themeColor="stageInk"
              testID={testId(gameId, 'result-performance')}
            />
          </View>
        ) : null}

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
              borderColor: hexAlpha(p.emerald, 0.34),
            },
          ]}>
          <View style={styles.completionHeader}>
            <Sparkles size={17} color={p.emerald} strokeWidth={2.2} />
            <Text
              style={[
                styles.completionTitle,
                { color: p.emerald, fontFamily: PrismFonts.sans },
              ]}>
              Workout complete
            </Text>
          </View>
          <Text
            testID={testId(gameId, 'workout-progress')}
            style={[
              styles.completionProgressText,
              { color: p.ink, fontFamily: PrismFonts.mono },
            ]}>
            {completionProgress}
          </Text>
          <Text
            style={[
              styles.subtleMeta,
              { color: p.inkSecondary, fontFamily: PrismFonts.sans },
            ]}>
            This workout is saved. Nice work.
          </Text>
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
              testID={testId(gameId, 'next-title')}
              style={[
                styles.upNextTitle,
                { color: p.ink, fontFamily: PrismFonts.sans },
              ]}>
              {nextGameName}
            </Text>
            {nextPosition !== null ? (
              <Text
                style={[
                  styles.subtleMeta,
                  { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                ]}>
                Game {nextPosition}{workoutTotalGames ? ` of ${workoutTotalGames}` : ''} · progress saved
              </Text>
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
          <LuminousButton
            testID={testId(gameId, 'workout-advance-retry')}
            style={styles.fullRowButton}
            label="Retry workout progress"
            sublabel="Your game is already saved"
            variant="luminous"
            onPress={retryWorkoutAdvance}
          />
        ) : null}
        {showNextGame ? (
          <LuminousButton
            testID={testId(gameId, 'next-game')}
            style={styles.fullRowButton}
            label="Next game"
            sublabel={nextGameDetail}
            variant="luminous"
            trailing={<ArrowRight size={18} color={p.ctaInk} strokeWidth={2.2} />}
            onPress={onNextGame}
          />
        ) : null}
        {showWorkoutComplete ? (
          <LuminousButton
            testID={testId(gameId, 'finish-workout')}
            style={styles.fullRowButton}
            label="Finish workout"
            sublabel="Back to Today"
            variant="luminous"
            trailing={<ArrowRight size={18} color={p.ctaInk} strokeWidth={2.2} />}
            // Next Game uses push, so the navigation stack contains the prior
            // legs. Finish must clear that stack and return to Today rather
            // than using the generic game-level back action.
            onPress={finishWorkout}
          />
        ) : null}
        <LuminousButton
          testID={testId(gameId, 'restart')}
          style={styles.equalButton}
          label="Play again"
          variant={showNextGame || showWorkoutComplete ? 'glass' : 'luminous'}
          onPress={onRestart}
        />
        <LuminousButton
          testID={testId(gameId, 'quit')}
          style={styles.equalButton}
          label="Done"
          variant="glass"
          onPress={onQuit}
        />
      </View>

      <View
        style={[
          styles.facts,
          { borderTopColor: p.hairline },
        ]}
        testID={testId(gameId, 'result-facts')}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 18,
  },
  ceremonyStage: {
    borderRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 26,
    alignItems: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  sculptureWrap: {
    width: 196,
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  sculptureImage: {
    width: 174,
    height: 174,
  },
  scoreBlock: {
    alignItems: 'center',
    marginTop: 2,
  },
  badgeSlot: {
    marginTop: 6,
    alignItems: 'center',
  },
  workoutCompleteCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 6,
  },
  completionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  completionTitle: {
    fontSize: 17,
    fontWeight: '700',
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
    fontWeight: '500',
  },
  upNextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 22,
    borderWidth: 1,
  },
  upNextThumb: {
    width: 58,
    height: 58,
    borderRadius: 16,
    backgroundColor: '#050608',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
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
    fontWeight: '700',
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
  facts: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    gap: Spacing.half,
  },
});
