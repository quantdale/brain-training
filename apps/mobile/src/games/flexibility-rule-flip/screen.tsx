/**
 * RuleFlipScreen — the Flexibility game (block-based rule switching).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Rule-Flip-specific — the reducer wiring, the response-time
 * measurement against the monotonic clock, the "Rule Flipped" cue and its
 * switch-arm gate, the scoring/persistence pipeline, and the card grid view.
 *
 * The rule is constant within a BLOCK of trials; between blocks the rule may
 * flip. When it does, the first trial of the new block is a SWITCH trial: an
 * explicit "Rule Flipped" cue fires and input is briefly DISABLED (the
 * "arm" window, `params.switchArmMs`) so the player cannot react before they
 * have read the new rule — then input re-arms.
 *
 * Uncued windows (campaign 014, Packet F): trials from UNCUED blocks hide the
 * rule banner behind a neutral "Infer the active rule" placeholder and NEVER
 * announce flips — detection of the flip is the skill under test. Feedback
 * reveals the active rule: a correct pick confirms silently (the standard
 * explainer), a wrong pick names the rule that was active (see the
 * `rule-reveal` element). The switch-arm window still paces every switch
 * trial, cued or not: it equalizes response-time baselines and reveals only
 * THAT something changed, never WHICH rule is active.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every prop is an optional injection
 * seam for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer; response time measured
 * for the current trial excludes paused time (the trial's start reference is
 * shifted forward by the pause duration on resume); the arm deadline is
 * shifted forward by the same amount. The board is covered by the opaque
 * shared `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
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

import { QaPanel } from './components/qa-panel';
import { Stimulus } from './components/stimulus';
import type { StimulusVisualState } from './components/stimulus';
import { Tutorial } from './components/tutorial';
import { flexibilityRuleFlipParamsFromProfile, sessionChallengeRating } from './difficulty';
import { gameDefinition } from './game-definition';
import { createFlexibilityRuleFlipQaForceStateHooks, createFlexibilityRuleFlipTutorialLifecycle } from './hooks';
import { flexibilityRuleFlipReducer } from './reducer';
import { normalizeFlexibilityRuleFlipResult } from './scoring';
import {
  buildFlexibilityRuleFlipRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistFlexibilityRuleFlipSession,
} from './session';
import type { SessionPersistence } from './session';
import { SCORING_VERSION } from './versions';
import { continuationStamp, ownsContinuation, GAME_ID, RULE_LABELS, createInitialFlexibilityRuleFlipState } from './types';
import type { FlexibilityRuleFlipAction, Card } from './types';

export interface RuleFlipScreenProps {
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

function describeCard(card: Card): string {
  return `${card.color} ${card.shape} ${card.number}`;
}

export default function RuleFlipScreen(props: RuleFlipScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(flexibilityRuleFlipReducer, undefined, createInitialFlexibilityRuleFlipState);

  const stateRef = useRef(state);
  // Claim lifecycle boundaries synchronously: queued Next callbacks can run
  // before React commits the pause or continuation dispatch.
  const dispatchContinuation = useCallback((action: FlexibilityRuleFlipAction) => {
    stateRef.current = flexibilityRuleFlipReducer(stateRef.current, action);
    dispatch(action);
  }, [dispatch]);
  /** Monotonic-clock time the current trial became active (response origin). */
  const trialStartRef = useRef(0);
  /** Clock time a pause began inside the current trial, or null. */
  const pauseStartRef = useRef<number | null>(null);
  /** Clock time until which input is disabled after a rule flip (the arm window). */
  const armUntilRef = useRef<number | null>(null);
  const [armedTrial, setArmedTrial] = useState<{ sessionId: string | null; roundIndex: number } | null>(null);

  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'trialActive' || current.phase === 'trialResult') && !current.paused;
    },
    onPause: () => {
      // Record when the pause began inside the current trial: resume shifts
      // the response origin (and arm deadline) forward by this duration.
      const current = stateRef.current;
      if (current.phase === 'trialActive') {
        pauseStartRef.current = clock.now();
      }
      dispatchContinuation({ type: 'pause' });
    },
  });

  const renderedContinuation = useMemo(() => continuationStamp(state), [state]);
  const handleContinue = () => {
    if (session.status() !== 'active' || !session.isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    const action: FlexibilityRuleFlipAction = {
      type: 'next-round', stamp: renderedContinuation,
    };
    const next = flexibilityRuleFlipReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
  };

  const tutorial = useMemo(
    () => createFlexibilityRuleFlipTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const qaHooks = useMemo(() => createFlexibilityRuleFlipQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? flexibilityRuleFlipParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 10;
  const speedTargetMs = params?.speedTargetMs ?? 5000;
  const armMs = params?.switchArmMs ?? 800;
  const inputReady = !state.round?.isSwitch || armMs === 0 ||
    (armedTrial?.sessionId === state.sessionId && armedTrial?.roundIndex === state.roundIndex);
  const speedPercent =
    state.stats.scoredPicks > 0
      ? Math.min(1, Math.max(0, 1 - state.stats.totalResponseMs / state.stats.scoredPicks / speedTargetMs))
      : 0;
  const isLastRound = state.roundIndex + 1 >= rounds;
  const inSession =
    state.phase === 'trialActive' || state.phase === 'trialResult';

  // Trial start + arm window.
  useEffect(() => {
    if (state.phase === 'trialActive') {
      const isSwitch = state.round?.isSwitch ?? false;
      if (isSwitch && armMs > 0) {
        // Reserve the earliest arm deadline. The response origin is finalized
        // only when enabled choices commit, excluding an unready JS stall.
        trialStartRef.current = clock.now() + armMs;
        armUntilRef.current = trialStartRef.current;
      } else {
        trialStartRef.current = clock.now();
        armUntilRef.current = null;
      }
    }
  }, [state.phase, state.roundIndex, state.round, clock, armMs]);

  // Readiness is observable, not a silent press-time rejection. A captured
  // timer belongs to this trial/pause epoch; a late or cancelled timer may
  // neither enable a later cue nor charge time before enabled choices commit.
  useEffect(() => {
    if (state.phase !== 'trialActive' || state.paused ||
        !state.round?.isSwitch || armMs === 0 || armUntilRef.current === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const release = () => {
      if (cancelled || session.status() !== 'active' ||
          !session.isCurrentSession(renderedContinuation.sessionId) ||
          !ownsContinuation(stateRef.current, renderedContinuation)) return;
      const remaining = Math.max(0, (armUntilRef.current ?? clock.now()) - clock.now());
      if (remaining > 0) {
        timer = setTimeout(release, remaining);
        return;
      }
      setArmedTrial({ sessionId: renderedContinuation.sessionId, roundIndex: renderedContinuation.roundIndex });
    };
    timer = setTimeout(release, Math.max(0, armUntilRef.current - clock.now()));
    return () => { cancelled = true; clearTimeout(timer); };
  }, [state.phase, state.paused, state.round, armMs, renderedContinuation, session, clock]);

  useEffect(() => {
    if (state.phase === 'trialActive' && !state.paused && inputReady && armUntilRef.current !== null) {
      // Start response timing when enabled choices have actually committed.
      // A stalled JS callback must not turn the disabled wait into slow play.
      trialStartRef.current = clock.now();
      armUntilRef.current = null;
    }
  }, [state.phase, state.paused, inputReady, clock]);

  // First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // Session finalization: complete the lifecycle, run the SDK scoring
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
    const resolvedParams = flexibilityRuleFlipParamsFromProfile(state.profile);
    const finalSwitchRate = resolvedParams.flipRate;
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      finalSwitchRate,
    );

    const raw = buildFlexibilityRuleFlipRawResult({
      gameVersion: gameDefinition.gameVersion,
      generatorVersion: gameDefinition.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty,
      params: resolvedParams,
      finalSwitchRate,
      challengeRating,
      seed: state.seed,
      stats: state.stats,
      forced: state.forced,
      startedAtMs,
      activeDurationMs,
      pausedDurationMs,
    });
    const context = { gameId: GAME_ID, difficulty, durationMs: activeDurationMs };
    const normalized = normalizeFlexibilityRuleFlipResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Pipeline seam: pre-persist rating deltas are empty by design; the
    // authoritative outcome arrives via persistence below.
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
      // Rating pipeline reads the final computed challenge from the record
      // difficulty, not the SDK baseline profile (006r adaptive contract).
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistFlexibilityRuleFlipSession(record, persistSession).then((outcome) => {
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
    state.difficulty,
    session,
    xpHook,
    persistSession,
  ]);

  // Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    // Shift the trial's response-time origin (and arm deadline) by the pause
    // duration so the player never gains or loses time on a trial because of
    // pausing.
    if (pauseStartRef.current !== null) {
      const delta = clock.now() - pauseStartRef.current;
      trialStartRef.current += delta;
      if (armUntilRef.current !== null) {
        armUntilRef.current += delta;
      }
      pauseStartRef.current = null;
    }
    if (session.resumeIfPaused()) {
      dispatchContinuation({ type: 'resume' });
    }
  }, [session, clock, dispatchContinuation]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  // Bind the action to the cue that supplied this native press callback.
  // Claim the reducer transition before emitting feedback or dispatching:
  // React may batch several callbacks before it commits the result.
  const handlePick = (index: number) => {
    const current = stateRef.current;
    if (session.status() !== 'active' ||
        !session.isCurrentSession(renderedContinuation.sessionId) ||
        !ownsContinuation(current, renderedContinuation) ||
        current.phase !== 'trialActive' || current.round === null) return;
    if (!inputReady || (armUntilRef.current !== null && clock.now() < armUntilRef.current)) return;
    const responseMs = Math.max(0, clock.now() - trialStartRef.current);
    const action: FlexibilityRuleFlipAction = { type: 'pick-card', index, responseMs };
    const next = flexibilityRuleFlipReducer(current, action);
    if (next === current) return;
    stateRef.current = next;
    dispatch(action);
    liveAudioHaptics.feedback(index === current.round.correctIndex ? 'correct' : 'wrong');
  };

  const handleStart = () => {
    const current = stateRef.current;
    if ((state.phase !== 'intro' && state.phase !== 'results') ||
        current.phase !== state.phase || current.sessionId !== state.sessionId ||
        current.continuationEpoch !== state.continuationEpoch || current.tutorialOpen) return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    pauseStartRef.current = null;
    dispatchContinuation({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  };

  const handleRestart = handleStart;

  // Tutorial controls.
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

  // Trial card visuals (see StimulusVisualState). Depends only on
  // round-transition state: a wrong pick marks the picked card wrong AND the
  // correct card correct together (Vocabulary rule), rendered side by side
  // in the round-result grid below.
  const visualFor = (index: number): StimulusVisualState => {
    if (state.round === null) {
      return 'idle';
    }
    if (state.phase === 'trialResult') {
      if (index === state.round.correctIndex) {
        return 'correct';
      }
      if (state.roundOutcome === 'wrong' && index === state.lastPickIndex) {
        return 'error';
      }
    }
    return 'idle';
  };

  const cardGridTestID = testId(GAME_ID, 'card-grid');

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      view={
        state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session'
      }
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
        <ThemedText type="subtitle" testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))} themeColor="stageInk">
          Trial {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.stats.roundsPlayed, total: rounds }}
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
          {/* Live score: count-up readout mounted across the trial phases so a
          score change reads as movement the moment the round is scored. The
          GameHost `score` prop above is untouched (orchestrator-owned HUD). */}
          <View style={styles.scoreRow}>
            <ThemedText type="caption" themeColor="textSecondary">
              Score
            </ThemedText>
            <AnimatedNumber
              value={state.stats.score}
              type="numeral"
              testID={testId(GAME_ID, 'score-live')}
            />
          </View>
          {state.phase === 'trialActive' && state.round !== null ? (() => {
            // Inside an uncued window the banner hides the rule until the pick:
            // showing it (or announcing the flip) would nullify detection.
            const uncuedHidden = state.round.uncued === true;
            return (
              <>
                <View style={styles.cueBanner} testID={testId(GAME_ID, 'rule-banner')}>
                  {uncuedHidden ? (
                    <ThemedText
                      type="headline"
                      themeColor="textSecondary"
                      testID={testId(GAME_ID, 'rule-banner-uncued')}>
                      Infer the active rule
                    </ThemedText>
                  ) : (
                    <ThemedText
                      type="headline"
                      themeColor="text"
                      testID={testId(GAME_ID, 'rule-banner-text')}>
                      {RULE_LABELS[state.round.rule]}
                    </ThemedText>
                  )}
                  {/* The flip cue only exists in cued windows by design. */}
                  {state.round.isSwitch && !uncuedHidden ? (
                    <ThemedText type="caption" themeColor="warningText" testID={testId(GAME_ID, 'rule-switch')}>
                      {inputReady ? 'Rule flipped!' : 'Rule flipped! Get ready…'}
                    </ThemedText>
                  ) : null}
                </View>
                <View style={styles.targetRow} testID={testId(GAME_ID, 'target')}>
                  <Stimulus card={state.round.target} testID={testId(GAME_ID, 'target-card')} disabled />
                </View>
                <ThemedText
                  type="bodyLarge"
                  themeColor="text"
                  testID={testId(GAME_ID, 'pick-status')}>
                  {!inputReady
                    ? 'Get ready — choices will open shortly'
                    : uncuedHidden
                    ? 'Infer the rule — pick the matching card'
                    : state.round.isSwitch
                      ? 'New rule — pick the matching card'
                      : 'Pick the matching card'}
                </ThemedText>
                <View style={styles.grid} testID={cardGridTestID}>
                  {state.round.candidates.map((card, index) => (
                    <Stimulus
                      key={index}
                      card={card}
                      testID={`${cardGridTestID}.card.${index}`}
                      // eslint-disable-next-line react-hooks/refs -- handlePick reads refs only at press-time; this arrow is never invoked during render (same shape as flexibility-cue-shift's card grid).
                      onPress={() => handlePick(index)}
                      disabled={!inputReady || state.paused}
                      state={visualFor(index)}
                    />
                  ))}
                </View>
              </>
            );
          })() : null}

          {state.phase === 'trialResult' && state.round !== null ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              {/* The rule cue stays mounted through feedback: the verdict must
              never cover the stem (Imprint rule). The round is scored, so the
              banner always names the active rule here — even for uncued
              windows, whose explainer/rule-reveal below already state it. */}
              <View style={styles.cueBanner} testID={testId(GAME_ID, 'rule-banner')}>
                <ThemedText
                  type="headline"
                  themeColor="text"
                  testID={testId(GAME_ID, 'rule-banner-text')}>
                  {RULE_LABELS[state.round.rule]}
                </ThemedText>
                {state.round.isSwitch && !state.round.uncued ? (
                  <ThemedText type="caption" themeColor="warningText" testID={testId(GAME_ID, 'rule-switch')}>
                    Rule flipped!
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText
                type="headline"
                themeColor={state.roundOutcome === 'correct' ? 'successText' : 'dangerText'}
                testID={testId(GAME_ID, state.roundOutcome === 'correct' ? 'round-correct' : 'round-wrong')}>
                {state.roundOutcome === 'correct' ? 'Correct!' : 'Not quite'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'round-explainer')}>
                {state.roundOutcome === 'correct'
                  ? `Matched by ${state.round.rule}: ${describeCard(state.round.target)}`
                  : `The match was ${describeCard(
                      state.round.candidates[state.round.correctIndex],
                    )} — matched by ${state.round.rule}.`}
              </ThemedText>
              {/* Uncued reveal: after a miss, name the rule that was active so
                  inference has a teaching signal (correct picks confirm via
                  the standard explainer above — silent confirmation). */}
              {state.round.uncued && state.roundOutcome === 'wrong' ? (
                <ThemedText type="small" themeColor="warningText" testID={testId(GAME_ID, 'rule-reveal')}>
                  The active rule was: {RULE_LABELS[state.round.rule]}
                </ThemedText>
              ) : null}
              <View style={styles.grid} testID={testId(GAME_ID, 'round-result-grid')}>
                {state.round.candidates.map((card, index) => (
                  <Stimulus
                    key={index}
                    card={card}
                    testID={`${testId(GAME_ID, 'round-result-grid')}.card.${index}`}
                    onPress={() => handlePick(index)}
                    disabled
                    state={visualFor(index)}
                  />
                ))}
              </View>
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next trial'}
                onPress={handleContinue}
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
          <AnimatedNumber
            value={state.stats.score}
            type="numeralLg"
            testID={testId(GAME_ID, 'score-animated')}
          />
          <StatRow
            label="Accuracy"
            value={`${Math.round(
              (state.stats.roundsPlayed > 0
                ? state.stats.correctPicks / state.stats.roundsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Speed"
            value={`${Math.round(speedPercent * 100)}%`}
            testID={testId(GAME_ID, 'speed')}
          />
          <StatRow
            label="After rule flips"
            value={`${Math.round(
              (state.stats.switchPlayed > 0
                ? state.stats.switchCorrect / state.stats.switchPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'switch-accuracy')}
          />
          <StatRow
            label="Same-rule trials"
            value={`${Math.round(
              (state.stats.repeatPlayed > 0
                ? state.stats.repeatCorrect / state.stats.repeatPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'repeat-accuracy')}
          />
          <StatRow
            label="Uncued first picks"
            value={`${Math.round(
              (state.stats.uncuedPlayed > 0
                ? state.stats.uncuedCorrect / state.stats.uncuedPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'uncued-accuracy')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Mistakes"
            value={String(state.stats.mistakes)}
            testID={testId(GAME_ID, 'mistakes')}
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
  cueBanner: {
    alignItems: 'center',
    gap: Spacing.one,
  },
  targetRow: {
    alignItems: 'center',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
    justifyContent: 'center',
  },
});
