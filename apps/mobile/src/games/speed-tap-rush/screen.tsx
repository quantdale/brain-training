/**
 * TapRushScreen — the Tap Rush game (rapid serial response variant).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Tap-Rush-specific — the reducer wiring, the per-target
 * window-expiry timer, the scoring/persistence pipeline, and the playfield
 * view.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer and cancels the expiry
 * timer; resuming re-schedules expiry with the exact remaining time
 * (`deadlineMs - clock.now()`). The field is covered by the opaque shared
 * `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { Countdown, GameButton, StatRow } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Motion } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
} from '@/components/game-host';

import { Playfield } from './components/playfield';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { sessionChallengeRating, tapRushParamsFromProfile } from './difficulty';
import { gameDefinition } from './game-definition';
import { createTapRushQaForceStateHooks, createTapRushTutorialLifecycle } from './hooks';
import { tapRushGameReducer } from './reducer';
import { bestOf, normalizeTapRushResult } from './scoring';
import {
  buildSessionRecord,
  buildTapRushRawResult,
  dbSessionPersister,
  persistTapRushSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialTapRushState, type TapRushAction, type FieldGeometry, type TargetVerdict } from './types';
import { SCORING_VERSION } from './versions';

export interface TapRushScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the shared pipeline-backed hook. */
  xpHook?: XpRatingHook;
  /** Optional override for screen-reader accessible grid mode (tests/QA). */
  accessibleGridMode?: boolean;
}
/**
 * TapVerdictCue — instant multi-channel verdict for the just-resolved target.
 *
 * Drops speed-round model (dye + glyph badge), not a bottom sheet: a sheet
 * would cover the next live target and break the ≤3s mechanic. Fill plus a
 * `✓`/`✕` shape cue plus a text label, so a hit never reads like a miss.
 * The cue remounts per target (`key={targetIndex}` at the call site),
 * replaying a short pop that collapses to a static badge under reduced
 * motion. Fixed-size and non-interactive, so showing/clearing it never
 * shifts the surrounding layout or steals taps.
 */
function TapVerdictCue({ verdict }: { verdict: TargetVerdict | null }) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion || verdict === null) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.6);
    const pop = Animated.timing(scale, {
      toValue: 1,
      duration: Motion.quick,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    pop.start();
    return () => {
      pop.stop();
    };
  }, [reducedMotion, scale, verdict]);

  if (verdict === null) {
    return (
      <View
        style={[styles.cue, styles.cueEmpty, { borderColor: theme.border }]}
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  const positive = verdict === 'hit' || verdict === 'avoid';
  return (
    <View
      testID={testId(GAME_ID, 'verdict')}
      style={[styles.cue, { backgroundColor: positive ? theme.success : theme.danger }]}
      accessible
      accessibilityLabel={
        verdict === 'hit'
          ? 'Last tap: hit'
          : verdict === 'avoid'
            ? 'Last tap: decoy avoided'
            : verdict === 'wrong'
              ? 'Last tap: wrong'
              : 'Last tap: missed'
      }
      accessibilityLiveRegion="polite">
      <Animated.View style={{ transform: [{ scale }] }}>
        <AppIcon
          name={positive ? 'check' : 'close'}
          size={24}
          tone={positive ? 'successOn' : 'dangerOn'}
          testID={`status-icon-${positive ? 'check' : 'close'}`}
        />
      </Animated.View>
    </View>
  );
}

export default function TapRushScreen(props: TapRushScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
    accessibleGridMode: accessibleGridOverride,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(tapRushGameReducer, undefined, createInitialTapRushState);
  const [screenReaderEnabled, setScreenReaderEnabled] = useState(false);
  const [layoutReadyRoundKey, setLayoutReadyRoundKey] = useState<string | null>(null);

  useEffect(() => {
    if (accessibleGridOverride !== undefined) {
      return;
    }
    let mounted = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (mounted) {
          setScreenReaderEnabled(enabled);
        }
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      if (mounted) {
        setScreenReaderEnabled(enabled);
      }
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, [accessibleGridOverride]);

  const useGridMode = accessibleGridOverride ?? screenReaderEnabled;

  const stateRef = useRef(state);
  /** Window time left when pausing; the resume action re-anchors from it. */
  const pauseRemainingRef = useRef(0);

  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: TapRushAction) => {
    const current = stateRef.current;
    const next = tapRushGameReducer(current, action);
    // Claim the transition before React commits so replayed native callbacks
    // cannot emit another verdict or consume the next unseen target.
    stateRef.current = next;
    dispatch(action);
    return next === current ? null : next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'active' || current.phase === 'roundResult') && !current.paused;
    },
    onPause: () => {
      // Freeze the live target's window: the remaining time is what resume
      // re-anchors the deadline from, so pausing never buys or loses time.
      const current = stateRef.current;
      pauseRemainingRef.current =
        current.deadlineMs !== null ? Math.max(0, current.deadlineMs - clock.now()) : 0;
      applyGameplayAction({ type: 'pause' });
    },
  });

  const tutorial = useMemo(() => createTapRushTutorialLifecycle(tutorialStore), [tutorialStore]);
  const forceWin = useCallback(() => {
    createTapRushQaForceStateHooks(applyGameplayAction).forceWin();
  }, [applyGameplayAction]);
  const forceLose = useCallback(() => {
    createTapRushQaForceStateHooks(applyGameplayAction).forceLose();
  }, [applyGameplayAction]);

  const params = state.profile !== null ? tapRushParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 4;
  const radius = params?.targetRadius ?? 0.075;
  const inSession = state.phase === 'active' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  // ---- The reducer owns the monotonic deadline, including its pause budget.
  // Key resume to its re-anchored deadline: effect cleanup may run later than
  // the pause handler, so the hook's own remaining budget can be shorter.
  const liveStamp = useMemo(() => ({
    sessionId: state.sessionId,
    roundIndex: state.roundIndex,
    targetIndex: state.targetIndex,
    inputEpoch: state.inputEpoch,
  }), [
    state.sessionId, state.roundIndex, state.targetIndex, state.inputEpoch,
  ]);
  const currentRoundLayoutKey = `${state.sessionId ?? 'idle'}:${state.roundIndex}`;
  const fieldLayoutReady = layoutReadyRoundKey === currentRoundLayoutKey;

  const handleFieldLayoutReady = useCallback((_geometry: FieldGeometry) => {
    const current = stateRef.current;
    setLayoutReadyRoundKey(`${current.sessionId ?? 'idle'}:${current.roundIndex}`);
  }, []);

  // Gate clock start on `onLayout` + committed presentation onset (PR-17).
  useLayoutEffect(() => {
    if (
      state.phase !== 'active' ||
      state.paused ||
      state.spawnedAtMs !== null ||
      (!fieldLayoutReady && !useGridMode)
    ) {
      return;
    }
    applyGameplayAction({
      type: 'commit-onset',
      nowMs: clock.now(),
      stamp: liveStamp,
    });
  }, [
    state.phase,
    state.paused,
    state.spawnedAtMs,
    fieldLayoutReady,
    useGridMode,
    clock,
    liveStamp,
    applyGameplayAction,
  ]);

  // Native timer delays are integer milliseconds. Round up, and refresh the
  // absolute budget on rerender, so an early fractional wakeup cannot be the
  // only expiry attempt for a still-live target.
  const remainingWindowMs = Math.ceil(Math.max(
    0,
    state.deadlineMs !== null ? state.deadlineMs - clock.now() : 0,
  ));
  useGameDeadlineTimeout(
    state.phase === 'active' && !state.paused && state.deadlineMs !== null,
    () => applyGameplayAction({ type: 'target-expired', nowMs: clock.now(), stamp: liveStamp }),
    remainingWindowMs,
    clock,
    `${state.sessionId ?? 'idle'}:${state.roundIndex}:${state.targetIndex}:${state.deadlineMs ?? 'idle'}:${remainingWindowMs}`,
  );

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      !session.claimFinalize() ||
      state.profile === null ||
      state.sessionId === null ||
      state.startedAtMs === null
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = tapRushParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(difficulty, state.profile, state.windowMs);

    const raw = buildTapRushRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      finalWindowMs: state.windowMs,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeTapRushResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    xpHook.computeRatingDeltas(normalized, context);

    dispatch({
      type: 'session-finalized',
      xp,
      normalized: normalized.value,
      activeDurationMs,
      pausedDurationMs,
      completedAtMs,
    });

    const record = buildSessionRecord({
      sessionId: state.sessionId,
      rawResult: raw,
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistTapRushSession(record, persistSession).then((outcome) => {
      if (!session.isCurrentSession(record.id)) return;
      if (outcome.ok) {
        dispatch({ type: 'persistence-succeeded' });
        const co = outcome.result.completionOutcome;
        if (co) {
          dispatch({
            type: 'completion-outcome-received',
            xp: co.xp,
            currency: co.currency,
            deltas: co.deltas,
          });
        }
      } else {
        dispatch({ type: 'persistence-failed', message: String(outcome.error) });
      }
    });
  }, [
    state.phase,
    state.profile,
    state.sessionId,
    state.startedAtMs,
    state.seed,
    state.stats,
    state.forced,
    state.windowMs,
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyGameplayAction({
        type: 'resume',
        nowMs: clock.now(),
        remainingMs: pauseRemainingRef.current,
      });
    }
  }, [session, clock, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleFieldTap = useCallback(
    (x: number, y: number, geometry: FieldGeometry) => {
      const current = stateRef.current;
      if (current.phase !== 'active' || current.paused || session.status() !== 'active') {
        return;
      }
      const nowMs = clock.now();
      // Sensory feedback follows the authoritative verdict, not tap optimism:
      // resolve through the same pure transition the dispatch below commits,
      // so a raced (ignored) tap stays silent. Misses resolve on the expiry
      // timer and stay silent there — the timeout owns that verdict.
      const next = applyGameplayAction({ type: 'tap', x, y, nowMs, geometry, stamp: liveStamp });
      if (next === null || next.lastVerdict === null) {
        return;
      }
      if (next.lastVerdict === 'hit') {
        liveAudioHaptics.playSfx('correct');
        liveAudioHaptics.haptic('light');
      } else {
        liveAudioHaptics.playSfx('wrong');
        liveAudioHaptics.haptic('warning');
      }
    },
    [clock, applyGameplayAction, liveStamp, session],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    const status = session.status();
    if ((current.phase !== 'intro' && current.phase !== 'results') ||
        current.inputEpoch !== state.inputEpoch ||
        (status !== null && status !== 'completed' && status !== 'abandoned')) return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    applyGameplayAction({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      spawnedAtMs: null,
    });
  }, [session, sessionSeed, state.inputEpoch, applyGameplayAction]);

  const handleRestart = handleStart;

  // ---- Tutorial controls.
  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID); // dev-only (assertDevOnly inside)
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const view: 'intro' | 'session' | 'results' =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const liveTarget = state.phase === 'active' ? state.targets[state.targetIndex] ?? null : null;

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={forceWin} onForceLose={forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'active' ? (
            <>
              <View style={styles.statusRow}>
                <ThemedText
                  type="bodyLarge"
                  themeColor={liveTarget?.kind === 'decoy' ? 'dangerText' : 'text'}
                  testID={testId(GAME_ID, 'active-status')}>
                  {liveTarget?.kind === 'decoy' ? 'Hold off — X decoy!' : 'Tap the target!'}
                </ThemedText>
                {/* Instant per-tap verdict: remounts every target so the pop
                replays; the prompt above stays visible at all times. */}
                <TapVerdictCue key={state.targetIndex} verdict={state.lastVerdict} />
                <ThemedText
                  type="smallBold"
                  themeColor={state.stats.streak > 0 ? 'accentText' : 'textSecondary'}
                  testID={testId(GAME_ID, 'streak')}>
                  Streak {state.stats.streak}
                </ThemedText>
              </View>
              {state.deadlineMs !== null ? (
                <Countdown
                  deadlineMs={state.deadlineMs}
                  windowMs={state.windowMs}
                  clock={clock}
                  testID={testId(GAME_ID, 'countdown')}
                />
              ) : null}
              <Playfield
                target={liveTarget}
                radius={radius}
                disabled={state.paused}
                deadlineMs={state.deadlineMs}
                windowMs={state.windowMs}
                clock={clock}
                accessibleGridMode={useGridMode}
                gridSize={
                  state.difficulty === 'hard' || state.difficulty === 'expert' ? 4 : 3
                }
                onLayoutReady={handleFieldLayoutReady}
                targetTestID={testId(GAME_ID, 'target', String(state.targetIndex))}
                testID={testId(GAME_ID, 'field')}
                onTap={handleFieldTap}
              />
            </>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              <ThemedText
                type="headline"
                themeColor={state.roundOutcome === 'passed' ? 'successText' : 'dangerText'}
                testID={testId(GAME_ID, state.roundOutcome === 'passed' ? 'round-passed' : 'round-failed')}>
                {state.roundOutcome === 'passed' ? 'Round passed!' : 'Round failed'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {state.roundHits} hit · {state.roundMisses} missed · {state.roundWrongs} wrong
              </ThemedText>
              {state.roundOutcome === 'passed' ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Perfect round — the next window shrinks to {state.windowMs} ms.
                </ThemedText>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  The window holds at {state.windowMs} ms.
                </ThemedText>
              )}
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={() => applyGameplayAction({ type: 'next-round', spawnedAtMs: null, stamp: liveStamp })}
              />
            </View>
          ) : null}
        </>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          reward={{
            xp: state.authoritativeXp ?? state.xp,
            coins: state.authoritativeCurrency ?? 0,
          }}
          gameId={GAME_ID}
          normalizedResult={state.normalized ?? undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          {/* Animated final score beside the existing rows; StatRows below stay as-is. */}
          <View style={styles.finalScore}>
            <ThemedText type="small" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              themeColor="text"
              testID={testId(GAME_ID, 'score-final')}
            />
          </View>
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.targetsHit + state.stats.targetsMissed > 0
                ? state.stats.targetsHit / (state.stats.targetsHit + state.stats.targetsMissed)
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Targets hit"
            value={`${state.stats.targetsHit}/${state.stats.targetsHit + state.stats.targetsMissed}`}
            testID={testId(GAME_ID, 'targets-hit')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Perfect rounds"
            value={`${state.stats.perfectRounds}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'perfect-rounds')}
          />
          <StatRow
            label="Best reaction"
            value={
              state.stats.reactions.length > 0
                ? `${Math.round(bestOf(state.stats.reactions) ?? Number.NaN)} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'best-reaction')}
          />
          <StatRow label="XP" value={String(state.authoritativeXp ?? state.xp)} testID={testId(GAME_ID, 'xp')} />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  cue: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cueEmpty: {
    borderWidth: 1.5,
  },
});
