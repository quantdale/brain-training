/**
 * SpeedScreen — the Reaction Time game (precision-reaction variant).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Reaction-Time-specific — the GO-signal timer, the
 * reaction-window timeout, trigger handling (including NO-GO withhold
 * trials), and the scoring/persistence pipeline.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Timing contract (constitution §20): all gameplay timing uses the injected
 * `Clock` (default `systemClock`, monotonic). The GO timer is a wall-clock
 * `setTimeout` for the seeded delay, but the GO signal's timestamp (`goAtMs`)
 * is captured from the monotonic clock at the moment the timer actually fires,
 * and the reaction time is `clock.now() - goAtMs` at tap time — so timer
 * jitter can never inflate or deflate a measured reaction, and the same
 * measurement works identically on 60 Hz and 120 Hz displays (the displayed
 * signal and the measured timestamp share one event).
 *
 * Pause semantics: pausing freezes both timers. Resuming continues each
 * active window from its remaining budget and shifts the monotonic GO origin
 * by the paused span, so a pause can neither grant extra response time nor
 * manufacture reaction time. The trigger is covered by the opaque
 * `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { GameButton, StatRow } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';
import type { GameHostView } from '@/components/game-host';

import { TriggerButton } from './components/trigger';
import { VerdictCue } from './components/verdict-cue';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import { sessionChallengeRating, speedParamsFromProfile } from './difficulty';
import { gameDefinition } from './game-definition';
import { createSpeedQaForceStateHooks, createSpeedTutorialLifecycle } from './hooks';
import { speedGameReducer } from './reducer';
import { normalizeSpeedResult } from './scoring';
import {
  buildSessionRecord,
  buildSpeedRawResult,
  dbSessionPersister,
  persistSpeedSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialSpeedState } from './types';
import type { SpeedAction, SpeedRoundStamp } from './types';
import { SCORING_VERSION } from './versions';

export interface SpeedScreenProps {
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
}

export default function SpeedScreen(props: SpeedScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(speedGameReducer, undefined, createInitialSpeedState);

  const stateRef = useRef(state);
  const pauseStartedAtRef = useRef<number | null>(null);
  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: SpeedAction) => {
    const current = stateRef.current;
    const next = speedGameReducer(current, action);
    // Claim before React renders: queued native work observes the transition.
    stateRef.current = next;
    dispatch(action);
    return next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'wait' || current.phase === 'go' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => {
      pauseStartedAtRef.current = clock.now();
      applyGameplayAction({ type: 'pause' });
    },
  });
  const sessionStatus = session.status;

  const tutorial = useMemo(() => createSpeedTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createSpeedQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? speedParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 10;
  const timeoutMs = params?.timeoutMs ?? 2200;
  const falseStartBudget = params?.falseStartBudget ?? 1;
  const inSession =
    state.phase === 'wait' || state.phase === 'go' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  const liveStamp = useMemo<SpeedRoundStamp>(() => ({
    sessionId: state.sessionId, roundIndex: state.roundIndex, inputEpoch: state.inputEpoch,
  }), [state.sessionId, state.roundIndex, state.inputEpoch]);

  // ---- Committed presentation onset: anchor `goAtMs` to the exact monotonic
  // timestamp when the GO/HOLD stimulus finishes committing to the screen.
  useLayoutEffect(() => {
    if (state.phase !== 'go' || state.paused || state.goOnsetCommitted) {
      return;
    }
    if (sessionStatus() !== 'active') return;
    applyGameplayAction({
      type: 'commit-go-onset',
      goAtMs: clock.now(),
      stamp: liveStamp,
    });
  }, [state.phase, state.paused, state.goOnsetCommitted, clock, liveStamp, applyGameplayAction, sessionStatus]);

  // Capture this exact window, including its pause epoch. clearTimeout alone
  // cannot retract a native callback already queued for delivery to JS.
  useEffect(() => {
    if (state.paused || (state.phase !== 'wait' && state.phase !== 'go')) return;
    const deadlineMs = state.phase === 'wait'
      ? (state.waitAtMs ?? clock.now()) + state.delayMs
      : (state.goAtMs ?? clock.now()) + timeoutMs;
    const phase = state.phase;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || sessionStatus() !== 'active') return;
      if (phase === 'wait') {
        applyGameplayAction({ type: 'go', goAtMs: clock.now(), stamp: liveStamp });
      } else {
        applyGameplayAction({ type: 'round-timeout', nowMs: clock.now(), stamp: liveStamp });
      }
    }, Math.ceil(Math.max(0, deadlineMs - clock.now())));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.waitAtMs, state.delayMs, state.goAtMs, timeoutMs, clock, liveStamp, applyGameplayAction, sessionStatus]);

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
    const resolvedParams = speedParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.delayMinMs,
    );

    const raw = buildSpeedRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeSpeedResult(raw, context);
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
    void persistSpeedSession(record, persistSession).then((outcome) => {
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
    state.delayMinMs,
    state.forced,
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
      const pausedMs =
        pauseStartedAtRef.current === null
          ? 0
          : Math.max(0, clock.now() - pauseStartedAtRef.current);
      pauseStartedAtRef.current = null;
      applyGameplayAction({ type: 'resume', pausedMs });
    }
  }, [clock, session, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTrigger = useCallback((stamp: SpeedRoundStamp) => {
    const current = stateRef.current;
    if (current.paused || sessionStatus() !== 'active') {
      return;
    }
    if (current.phase === 'wait') {
      // False start: tapped before the GO signal. Resolve through the same pure
      // transition the dispatch below commits so the sensory feedback derives
      // from the reducer's outcome, not from tap optimism (R4).
      const action = { type: 'false-start' as const, stamp };
      const next = applyGameplayAction(action);
      if (next.stats.falseStarts > current.stats.falseStarts) {
        liveAudioHaptics.playSfx('speed-false-start');
        liveAudioHaptics.haptic('warning');
      }
      return;
    }
    if (current.phase !== 'go' || current.goAtMs === null) {
      return;
    }
    // Valid reaction, measured with the monotonic clock against the moment the
    // GO signal was displayed.
    const rtMs = clock.now() - current.goAtMs;
    if (rtMs < 0) {
      return; // monotonic-clock invariant; never negative in practice
    }
    const action = { type: 'tap' as const, rtMs, stamp };
    const next = applyGameplayAction(action);
    if (next === current) {
      // Authoritative rejection (e.g. a tap past the response window): the
      // expiry timer owns the resolution, so no feedback may present here.
      return;
    }
    if (next.stats.falseStarts > current.stats.falseStarts) {
      // NO-GO tap (within or over budget): the reducer applies the
      // false-start-class penalty; feedback matches the mistake, not speed.
      liveAudioHaptics.playSfx('speed-false-start');
      liveAudioHaptics.haptic('warning');
      return;
    }
    liveAudioHaptics.playSfx('speed-trigger');
    liveAudioHaptics.haptic(rtMs <= (params?.passMs ?? 600) ? 'success' : 'warning');
  }, [clock, applyGameplayAction, params, sessionStatus]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    applyGameplayAction({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
      nowMs: clock.now(),
    });
  }, [session, sessionSeed, applyGameplayAction, clock]);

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

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const falseStartsLeft = Math.max(0, falseStartBudget - state.stats.falseStarts);
  const reactionMs =
    state.stats.medianReactionMs !== null ? `${Math.round(state.stats.medianReactionMs)} ms` : '—';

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
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={
        <QaPanel
          onForceWin={qaHooks.forceWin}
          onForceLose={qaHooks.forceLose}
          onForceTimeout={qaHooks.forceTimeout}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'wait' ? (
            <View style={styles.section}>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                accessibilityLabel={
                  params !== null && params.noGoProbability > 0
                    ? 'Wait for green — hold on red X'
                    : 'Wait for green — tap fast'
                }
                testID={testId(GAME_ID, 'wait-status')}>
                {params !== null && params.noGoProbability > 0
                  ? 'Wait for green — hold on red ✕'
                  : 'Wait for green — tap fast'}
              </ThemedText>
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'false-starts-left')}>
                False starts left: {falseStartsLeft}
              </ThemedText>
              <TriggerButton
                active={false}
                testID={testId(GAME_ID, 'trigger')}
                onPress={() => handleTrigger(liveStamp)}
              />
            </View>
          ) : null}

          {state.phase === 'go' ? (
            <View style={styles.section}>
              <ThemedText
                type="display"
                themeColor={state.isNoGoRound ? 'dangerText' : 'text'}
                testID={testId(GAME_ID, state.isNoGoRound ? 'hold-status' : 'go-status')}>
                {state.isNoGoRound ? 'HOLD!' : 'GO!'}
              </ThemedText>
              <TriggerButton
                active
                hold={state.isNoGoRound}
                testID={testId(GAME_ID, 'trigger')}
                onPress={() => handleTrigger(liveStamp)}
              />
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              {/* Verdict cue: resolved from the reducer's outcome, never from
              the tap handler; fill + glyph badge + label + live region. */}
              <VerdictCue outcome={state.roundOutcome} />
              <ThemedText
                type="headline"
                themeColor={
                  state.roundOutcome === 'passed' || state.roundOutcome === 'withheld'
                    ? 'successText'
                    : state.roundOutcome === 'failed' || state.roundOutcome === 'no-go-false-start'
                      ? 'dangerText'
                      : 'warningText'
                }
                testID={testId(GAME_ID, `round-${state.roundOutcome ?? 'failed'}`)}>
                {state.roundOutcome === 'passed'
                  ? 'Fast!'
                  : state.roundOutcome === 'withheld'
                    ? 'Held!'
                    : state.roundOutcome === 'no-go-false-start'
                      ? "Don't tap!"
                      : state.roundOutcome === 'failed'
                        ? 'Too slow'
                        : state.roundOutcome === 'false-start'
                          ? 'False start!'
                          : 'No reaction'}
              </ThemedText>
              <ThemedText
                type="bodyLarge"
                themeColor="text"
                testID={testId(GAME_ID, 'reaction-ms')}>
                {state.roundOutcome === 'passed' || state.roundOutcome === 'failed'
                  ? `Reaction ${Math.round(state.stats.reactions[state.stats.reactions.length - 1])} ms`
                  : state.roundOutcome === 'withheld'
                    ? 'You held still on the ✕ signal — nicely done.'
                    : state.roundOutcome === 'no-go-false-start'
                      ? 'That signal asked you to hold — it costs a false start.'
                      : state.roundOutcome === 'false-start'
                        ? 'You tapped before the signal — the round is lost.'
                        : 'The signal went unanswered.'}
              </ThemedText>
              {/* Prompt recap: the live GO/HOLD signal is transient by mechanic,
              so the result card keeps the task visible under the verdict (R3). */}
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID={testId(GAME_ID, 'round-prompt')}>
                {state.isNoGoRound
                  ? 'Prompt: hold — do not tap the ✕ signal'
                  : 'Prompt: tap the instant it turns green'}
              </ThemedText>
              {state.roundOutcome === 'passed' || state.roundOutcome === 'failed' ? (
                <ThemedText
                  type="caption"
                  themeColor="textSecondary"
                  testID={testId(GAME_ID, 'round-reaction')}>
                  Best so far:{' '}
                  {state.stats.bestReactionMs !== null
                    ? `${Math.round(state.stats.bestReactionMs)} ms`
                    : '—'}
                </ThemedText>
              ) : null}
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
                onPress={() => applyGameplayAction({ type: 'next-round', nowMs: clock.now(), stamp: liveStamp })}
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
          // Campaign 055 resumption: only the aborted outcome keeps a
          // game-specific title; a normal completion falls through to the
          // shared honest performance band (state.normalized).
          title={state.stats.falseStartAborted ? 'Session ended early' : undefined}
          badge={
            state.stats.falseStartAborted ? (
              <ThemedText
                type="small"
                themeColor="stageWarn"
                testID={testId(GAME_ID, 'aborted-badge')}>
                Too many false starts
              </ThemedText>
            ) : undefined
          }
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          onRestart={handleRestart}
          onQuit={quitToLibrary}>
          {/* Count-up final score beside the existing rows; StatRows below
          (including the plain `score` row) stay as-is. */}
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
            label="Median reaction"
            value={reactionMs}
            testID={testId(GAME_ID, 'median-reaction')}
          />
          <StatRow
            label="Best reaction"
            value={
              state.stats.bestReactionMs !== null
                ? `${Math.round(state.stats.bestReactionMs)} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'best-reaction')}
          />
          <StatRow
            label="Mean reaction"
            value={
              state.stats.meanReactionMs !== null
                ? `${Math.round(state.stats.meanReactionMs)} ms`
                : '—'
            }
            testID={testId(GAME_ID, 'mean-reaction')}
          />
          <StatRow
            label="Rounds passed"
            value={`${state.stats.roundsPassed}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-passed')}
          />
          {state.stats.noGoTrials > 0 ? (
            <StatRow
              label="✕ signals held"
              value={`${state.stats.noGoWithheld}/${state.stats.noGoTrials}`}
              testID={testId(GAME_ID, 'no-go-held')}
            />
          ) : null}
          <StatRow
            label="False starts"
            value={String(state.stats.falseStarts)}
            testID={testId(GAME_ID, 'false-starts')}
          />
          <StatRow
            label="XP"
            value={String(state.authoritativeXp ?? state.xp)}
            testID={testId(GAME_ID, 'xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
