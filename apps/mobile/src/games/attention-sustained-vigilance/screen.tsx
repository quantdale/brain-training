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
import { StatRow } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';

import { QaPanel } from './components/qa-panel';
import { StimulusStage } from './components/stimulus-stage';
import { Tutorial } from './components/tutorial';
import {
  sessionChallengeRating,
  vigilanceParamsFromProfile,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createVigilanceQaForceStateHooks,
  createVigilanceTutorialLifecycle,
} from './hooks';
import { computeNextPhaseDeadline, vigilanceGameReducer } from './reducer';
import { meanOf, normalizeVigilanceResult } from './scoring';
import {
  buildSessionRecord,
  buildVigilanceRawResult,
  dbSessionPersister,
  persistVigilanceSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialVigilanceState } from './types';
import type { TrialVerdict, VigilanceAction } from './types';
import { SCORING_VERSION } from './versions';

function playTrialFeedback(outcome: TrialVerdict) {
  if (outcome === 'hit') {
    liveAudioHaptics.feedback('correct');
  } else if (outcome === 'commission') {
    liveAudioHaptics.feedback('wrong');
  } else if (outcome === 'omission') {
    liveAudioHaptics.feedback('failure');
  } else {
    liveAudioHaptics.feedback('success');
  }
}

export interface VigilanceScreenProps {
  clock?: Clock;
  tutorialStore?: TutorialStore;
  sessionSeed?: string | number;
  persistSession?: SessionPersistence;
  xpHook?: XpRatingHook;
}

export default function VigilanceScreen(props: VigilanceScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(
    vigilanceGameReducer,
    undefined,
    createInitialVigilanceState,
  );

  const stateRef = useRef(state);

  useLayoutEffect(() => {
    stateRef.current = state;
  });

  const applyGameplayAction = useCallback((action: VigilanceAction) => {
    const current = stateRef.current;
    const next = vigilanceGameReducer(current, action);
    if (next === current) return null;
    stateRef.current = next;
    dispatch(action);
    return next;
  }, []);

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return current.phase === 'stream' && !current.paused;
    },
    onPause: () => { applyGameplayAction({ type: 'pause' }); },
  });
  const sessionElapsedMs = session.elapsedMs;
  const sessionStatus = session.status;

  const tutorial = useMemo(() => createVigilanceTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createVigilanceQaForceStateHooks(dispatch), [dispatch]);

  const params = useMemo(
    () => (state.profile !== null ? vigilanceParamsFromProfile(state.profile) : null),
    [state.profile],
  );
  const trials = params?.trials ?? 30;
  const inStream = state.phase === 'stream';

  useLayoutEffect(() => {
    if (!inStream || state.paused || state.trialPresented || sessionStatus() !== 'active') return;
    applyGameplayAction({
      type: 'trial-presented',
      atActiveMs: sessionElapsedMs(),
      trial: { sessionId: state.sessionId, trialIndex: state.trialIndex, inputEpoch: state.inputEpoch },
    });
  }, [inStream, state.paused, state.trialPresented, state.sessionId, state.trialIndex, state.inputEpoch, sessionStatus, sessionElapsedMs, applyGameplayAction]);

  useEffect(() => {
    if (!inStream || state.paused || !state.trialPresented || params === null) return;
    const trial = {
      sessionId: state.sessionId,
      trialIndex: state.trialIndex,
      inputEpoch: state.inputEpoch,
    };
    const deadline = computeNextPhaseDeadline(
      { outcome: state.outcome, responseWindowMs: state.responseWindowMs },
      params,
      Math.max(0, sessionElapsedMs() - state.trialStartActiveMs),
    );
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      timer = setTimeout(() => {
        if (cancelled || sessionStatus() !== 'active') return;
        const nowActive = sessionElapsedMs();
        const unresolved = stateRef.current.outcome === null;
        const next = applyGameplayAction({ type: 'trial-tick', atActiveMs: nowActive, trial });
        if (unresolved && next !== null && next.outcome !== null) {
          playTrialFeedback(next.outcome);
        }
        const latest = stateRef.current;
        if (
          !cancelled &&
          latest.phase === 'stream' &&
          !latest.paused &&
          latest.trialPresented &&
          latest.sessionId === trial.sessionId &&
          latest.trialIndex === trial.trialIndex &&
          latest.inputEpoch === trial.inputEpoch
        ) {
          const latestElapsed = Math.max(0, nowActive - latest.trialStartActiveMs);
          if (latestElapsed < deadline.targetElapsedMs) {
            schedule(Math.max(1, deadline.targetElapsedMs - latestElapsed));
          }
        }
      }, delayMs);
    };

    schedule(deadline.delayMs);
    return () => {
      cancelled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [
    inStream,
    state.paused,
    state.trialPresented,
    state.sessionId,
    state.trialIndex,
    state.inputEpoch,
    state.outcome,
    state.trialElapsedMs,
    state.trialStartActiveMs,
    state.responseWindowMs,
    params,
    sessionStatus,
    sessionElapsedMs,
    applyGameplayAction,
  ]);

  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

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
    const resolvedParams = vigilanceParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.responseWindowMs,
    );

    const raw = buildVigilanceRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      finalResponseWindowMs: state.responseWindowMs,
      challengeRating,
      seed: state.seed,
      stopDigit: state.stopDigit,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeVigilanceResult(raw, context);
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
    void persistVigilanceSession(record, persistSession).then((outcome) => {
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
    state.responseWindowMs,
    state.stopDigit,
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      applyGameplayAction({ type: 'resume' });
    }
  }, [session, applyGameplayAction]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleGo = useCallback(() => {
    const current = stateRef.current;
    if (sessionStatus() !== 'active' || current.phase !== 'stream' || current.paused || current.outcome !== null) {
      return;
    }
    const next = applyGameplayAction({
      type: 'respond',
      atActiveMs: sessionElapsedMs(),
      trial: { sessionId: state.sessionId, trialIndex: state.trialIndex, inputEpoch: state.inputEpoch },
    });
    if (next === null || next.outcome === null) {
      return;
    }
    liveAudioHaptics.feedback('tap');
    playTrialFeedback(next.outcome);
  }, [sessionStatus, sessionElapsedMs, state.sessionId, state.trialIndex, state.inputEpoch, applyGameplayAction]);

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
    });
  }, [session, sessionSeed, applyGameplayAction]);

  const handleRestart = handleStart;

  const openTutorial = useCallback(() => {
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial, dispatch]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const skipTutorial = useCallback(() => {
    tutorial.skipForQa(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial, dispatch]);

  const view: 'intro' | 'session' | 'results' =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const trial = state.stream[state.trialIndex];
  const digitVisible =
    inStream &&
    trial !== undefined &&
    !state.paused &&
    state.outcome === null &&
    state.trialElapsedMs < (params?.stimulusOnMs ?? 0);
  const meanReactionMs = meanOf(state.stats.reactions);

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
      interceptBack={inStream}
      header={
        <ThemedText
          type="subtitle"
          testID={testId(GAME_ID, 'trial', String(state.trialIndex + 1))} themeColor="stageInk">
          Trial {state.trialIndex + 1}/{trials}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{
        value: state.phase === 'results' ? trials : Math.min(state.trialIndex + 1, trials),
        total: trials,
      }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inStream && params !== null && trial !== undefined ? (
        <StimulusStage
          digit={digitVisible ? trial.digit : null}
          stopDigit={state.stopDigit}
          outcome={state.outcome}
          responded={state.responded}
          disabled={state.paused}
          onGo={handleGo}
        />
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
          <View
            style={styles.scoreHero}
            accessibilityLabel={`Final score ${state.stats.score}`}>
            <ThemedText type="caption" themeColor="textSecondary">
              Final score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeralLg"
              testID={testId(GAME_ID, 'score-animated')}
            />
          </View>
          <StatRow
            label="Go hits"
            value={`${state.stats.hits}/${state.stats.hits + state.stats.omissions}`}
            testID={testId(GAME_ID, 'hits')}
          />
          <StatRow
            label="Stop numbers held"
            value={`${state.stats.correctHolds}/${state.stats.correctHolds + state.stats.commissions}`}
            testID={testId(GAME_ID, 'holds')}
          />
          <StatRow
            label="Commissions"
            value={String(state.stats.commissions)}
            testID={testId(GAME_ID, 'commissions')}
          />
          <StatRow
            label="Mean reaction"
            value={meanReactionMs !== null ? `${Math.round(meanReactionMs)} ms` : '—'}
            testID={testId(GAME_ID, 'mean-rt')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow label="XP" value={String(state.authoritativeXp ?? state.xp)} testID={testId(GAME_ID, 'xp')} />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  scoreHero: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
