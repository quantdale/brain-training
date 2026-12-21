/**
 * GridRecallScreen — the Grid Recall game (simultaneous pattern-recall variant).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Grid-Recall-specific — the reducer wiring, the study pacing
 * timer, the scoring/persistence pipeline, and the board view.
 *
 * The route (`app/game/[id].tsx`) renders this component with `GameScreenProps`
 * (injecting the hydrated `tutorialStore`); the remaining props are optional
 * injection seams for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer and cancels study
 * pacing; resuming re-shows the pattern for the remaining study window; the
 * board is covered by the opaque shared PauseOverlay and hidden from the
 * accessibility tree while paused, so the answer cannot be read off the UI
 * during a pause.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from '@/components/a11y';
import {
  assertDevOnly,
  isDevBuild,
  liveAudioHaptics,
  systemClock,
  testId,
} from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { GameButton, StatRow } from '@/components/game-ui';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameSession,
} from '@/components/game-host';

import type { CellVisualState } from './components/cell';
import { QaPanel } from './components/qa-panel';
import { Tutorial } from './components/tutorial';
import {
  gridRecallParamsFromProfile,
  sessionChallengeRating,
} from './difficulty';
import { gameDefinition } from './game-definition';
import {
  createGridRecallTutorialLifecycle,
} from './hooks';
import { gridRecallGameReducer } from './reducer';
import { normalizeGridRecallResult } from './scoring';
import {
  buildGridRecallRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistGridRecallSession,
} from './session';
import type { SessionPersistence } from './session';
import { SCORING_VERSION } from './versions';
import { continuationStamp, ownsContinuation, GAME_ID, createInitialGridRecallState } from './types';
import type { GridRecallAction, ResultContinuationStamp } from './types';

export interface GridRecallScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Persistent tutorial store injected by the game route (or a test double); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the shared pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

/** Study notice cadence only; measured display exposure owns the deadline. */
const STUDY_TICK_MS = 100;

interface ExposureWindow {
  readonly sessionId: string | null;
  readonly roundIndex: number;
  readonly index: number;
  elapsedMs: number;
  startedAtMs: number | null;
}
function exposureMs(window: ExposureWindow, nowMs: number): number {
  return window.elapsedMs + (window.startedAtMs === null ? 0 : Math.max(0, nowMs - window.startedAtMs));
}
function freezeExposure(window: ExposureWindow | null, nowMs: number): void {
  if (window === null || window.startedAtMs === null) return;
  window.elapsedMs = exposureMs(window, nowMs);
  window.startedAtMs = null;
}

export default function GridRecallScreen(props: GridRecallScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const t = useBrioTheme();
  const goBack = useSafeBack('/games');
  const [state, reactDispatch] = useReducer(
    gridRecallGameReducer,
    undefined,
    createInitialGridRecallState,
  );

  const stateRef = useRef(state);
  const exposureRef = useRef<ExposureWindow | null>(null);
  const deliveredPresses = useRef(new WeakSet<object>());
  // Claim accepted gameplay and lifecycle boundaries before React commits.
  // Stale events cannot act on a newly queued round or emit optimistic cues.
  const dispatch = useCallback((action: GridRecallAction) => {
    const current = stateRef.current;
    const next = gridRecallGameReducer(current, action);
    if (next === current) return null;
    if (next.paused || next.tutorialOpen || next.sessionId !== current.sessionId ||
        next.roundIndex !== current.roundIndex || next.phase !== current.phase) {
      freezeExposure(exposureRef.current, clock.now());
    }
    stateRef.current = next;
    reactDispatch(action);
    return next;
  }, [clock]);
  const dispatchContinuation = dispatch;
  useLayoutEffect(() => { stateRef.current = state; });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'study' ||
          current.phase === 'input' ||
          current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => dispatchContinuation({ type: 'pause' }),
  });

  const renderedContinuation = continuationStamp(state);
  const handleContinue = () => {
    if (session.status() !== 'active' || !session.isCurrentSession(renderedContinuation.sessionId)) {
      return;
    }
    const current = stateRef.current;
    const action: GridRecallAction = {
      type: 'next-round', stamp: renderedContinuation,
    };
    const next = gridRecallGameReducer(current, action);
    if (next === current) return;
    dispatch(action);
  };

  const tutorial = useMemo(
    () => createGridRecallTutorialLifecycle(tutorialStore),
    [tutorialStore],
  );
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);

  const params =
    state.profile !== null ? gridRecallParamsFromProfile(state.profile) : null;
  const studyMs = params?.studyMs ?? 1800;
  const gridSize = params?.gridSize ?? 16;
  const rounds = params?.rounds ?? 5;
  const inSession =
    state.phase === 'study' ||
    state.phase === 'input' ||
    state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;

  const renderedCue = useMemo<ResultContinuationStamp>(() => ({ sessionId: state.sessionId, roundIndex: state.roundIndex,
    phase: state.phase, epoch: state.continuationEpoch }), [state.sessionId, state.roundIndex, state.phase, state.continuationEpoch]);
  const readStatus = session.status;

  useLayoutEffect(() => {
    if (state.phase !== 'study' || state.paused || state.tutorialOpen || readStatus() !== 'active') return;
    const previous = exposureRef.current;
    const same = previous !== null && previous.sessionId === state.sessionId && previous.roundIndex === state.roundIndex;
    const window: ExposureWindow = { sessionId: state.sessionId, roundIndex: state.roundIndex, index: 0,
      elapsedMs: same ? previous.elapsedMs : 0, startedAtMs: clock.now() };
    exposureRef.current = window;
    return () => freezeExposure(window, clock.now());
  }, [state.phase, state.paused, state.tutorialOpen, state.sessionId, state.roundIndex, renderedCue, readStatus, clock]);

  // Refresh cadence only; measured display exposure owns the study window.
  useEffect(() => {
    if (state.phase !== 'study' || state.paused || state.tutorialOpen) return;
    const observed = exposureRef.current;
    if (observed === null) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (cancelled || readStatus() !== 'active' || exposureRef.current !== observed || !ownsContinuation(stateRef.current, renderedCue)) return;
      if (exposureMs(observed, clock.now()) >= studyMs) dispatch({ type: 'study-tick', stamp: renderedCue });
    }, STUDY_TICK_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [state.phase, state.paused, state.tutorialOpen, renderedCue, readStatus, clock, studyMs, dispatch]);

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial, dispatch]);

  // ---- Session finalization: complete the lifecycle, run the SDK scoring
  // pipeline (raw → normalized → XP hook), and persist atomically.
  // `claimFinalize()` guards against double submission (once per session).
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      state.profile === null ||
      state.sessionId === null ||
      state.startedAtMs === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const difficulty = state.difficulty ?? 'normal';
    const resolvedParams = gridRecallParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.targetCount,
    );

    const raw = buildGridRecallRawResult({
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
    const context = {
      gameId: GAME_ID,
      difficulty,
      durationMs: activeDurationMs,
    };
    const normalized = normalizeGridRecallResult(raw, context);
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
    void persistGridRecallSession(record, persistSession).then((outcome) => {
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
        dispatch({
          type: 'persistence-failed',
          message: String(outcome.error),
        });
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
    state.targetCount,
    state.difficulty,
    session,
    xpHook,
    persistSession,
    dispatch,
  ]);

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatchContinuation({ type: 'resume' });
    }
  }, [session, dispatchContinuation]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleTapCell = useCallback((index: number, event?: GestureResponderEvent) => {
    const current = stateRef.current;
    if (readStatus() !== 'active' || current.phase !== 'input' || current.roundScored || !ownsContinuation(current, renderedCue)) return;
    const nativePress = event?.nativeEvent;
    if (nativePress != null) {
      if (deliveredPresses.current.has(nativePress)) return;
      deliveredPresses.current.add(nativePress);
    }
    if (dispatch({ type: 'tap-cell', index, stamp: renderedCue }) !== null) liveAudioHaptics.feedback('tap');
  }, [renderedCue, readStatus, dispatch]);

  const handleSubmit = useCallback(() => {
    if (readStatus() !== 'active' || !ownsContinuation(stateRef.current, renderedCue)) return;
    dispatch({ type: 'submit', stamp: renderedCue });
  }, [renderedCue, readStatus, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.sessionId !== renderedCue.sessionId || current.phase !== renderedCue.phase ||
        current.roundIndex !== renderedCue.roundIndex || current.continuationEpoch !== renderedCue.epoch) return;
    if ((current.phase !== 'intro' && current.phase !== 'results') || current.paused || current.tutorialOpen) return;
    const status = session.status();
    if (status !== null && status !== 'completed' && status !== 'abandoned') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch, renderedCue]);

  const handleRestart = handleStart;

  // ---- Tutorial controls.
  const openTutorial = useCallback(() => {
    if (stateRef.current.phase !== 'intro') return;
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

  // ---- Cell visuals. Stable across per-round re-renders; depends only on
  // round-transition state, never on study ticks, so the memoized board skips
  // re-rendering cells whose visual is unchanged.
  const visualFor = useCallback(
    (index: number): CellVisualState => {
      if (state.phase === 'study') {
        return state.targets.includes(index) ? 'target' : 'idle';
      }
      if (state.phase === 'input') {
        return state.selections.includes(index) ? 'selected' : 'idle';
      }
      if (state.phase === 'roundResult') {
        const isTarget = state.targets.includes(index);
        const isSelected = state.selections.includes(index);
        if (isTarget && isSelected) {
          return 'found';
        }
        if (isTarget && !isSelected) {
          return 'missed';
        }
        if (!isTarget && isSelected) {
          return 'extra';
        }
        return 'idle';
      }
      return 'idle';
    },
    [state.phase, state.targets, state.selections],
  );

  const view =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) =>
        dispatch({ type: 'select-difficulty', level })
      }
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={pauseSession}
      onResume={resumeSession}
      onQuit={quitToLibrary}
      interceptBack={inSession}
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      header={
        <>
          <ThemedText
            type="subtitle"
            testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}
           themeColor="stageInk">
            Round {state.roundIndex + 1}/{rounds}
          </ThemedText>
          {state.phase === 'study' ? (
            <ThemedText
              type="small"
              themeColor="stageMuted"
              testID={testId(GAME_ID, 'study-status')}
            >
              Memorize {state.targetCount} cells
            </ThemedText>
          ) : null}
        </>
      }
      qaPanel={<QaPanel onForceWin={forceWin} onForceLose={forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'study' ? (
            <View style={styles.section}>
              <LanternBoard
                gridSize={gridSize}
                testID={testId(GAME_ID, 'study-board')}
                visualFor={visualFor}
                disabled
                onPressCell={handleTapCell}
                phaseBadge={
                  <View style={styles.phaseBar}>
                    <View
                      style={[
                        styles.phasePill,
                        {
                          backgroundColor: t.dark
                            ? 'rgba(217, 75, 106, 0.22)'
                            : 'rgba(253, 232, 238, 0.96)',
                          borderColor: t.dark
                            ? 'rgba(255, 122, 150, 0.52)'
                            : '#F2B2C2',
                        },
                      ]}
                    >
                      <View
                        importantForAccessibility="no-hide-descendants"
                        style={[
                          styles.phaseDot,
                          {
                            backgroundColor: LANTERN_ROSE_GLOW,
                            borderColor: 'rgba(255, 255, 255, 0.65)',
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.phaseLabel,
                          { color: t.dark ? '#FFB5C6' : '#9E2441' },
                        ]}
                        testID={testId(GAME_ID, 'reveal-status')}
                      >
                        WATCH THE LANTERNS
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.countChip,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                    >
                      <Text style={[styles.countChipText, { color: t.inkSecondary }]}>
                        {state.targetCount} LIT
                      </Text>
                    </View>
                  </View>
                }
              />
            </View>
          ) : null}

          {state.phase === 'input' ? (
            <View style={styles.section}>
              <LanternBoard
                gridSize={gridSize}
                testID={testId(GAME_ID, 'input-board')}
                visualFor={visualFor}
                onPressCell={handleTapCell}
                phaseBadge={
                  <View style={styles.phaseBar}>
                    <View
                      style={[
                        styles.phasePill,
                        {
                          backgroundColor: t.dark
                            ? 'rgba(28, 155, 116, 0.22)'
                            : 'rgba(230, 248, 240, 0.96)',
                          borderColor: t.dark
                            ? 'rgba(110, 235, 192, 0.45)'
                            : '#A9DFC9',
                        },
                      ]}
                    >
                      <View
                        importantForAccessibility="no-hide-descendants"
                        style={[
                          styles.phaseDot,
                          {
                            backgroundColor: JADE_RECALL,
                            borderColor: 'rgba(255, 255, 255, 0.65)',
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.phaseLabel,
                          { color: t.dark ? '#8CF2CE' : '#0E664A' },
                        ]}
                        testID={testId(GAME_ID, 'input-status')}
                      >
                        RECALL THE PATTERN
                      </Text>
                    </View>
                    <View
                      style={styles.dots}
                      testID={testId(GAME_ID, 'progress')}
                      accessibilityLabel={`${state.selections.length} of ${state.targetCount} cells selected`}
                    >
                      {Array.from({ length: state.targetCount }, (_, i) => {
                        const filled = i < state.selections.length;
                        return (
                          <View
                            key={i}
                            style={[
                              styles.dot,
                              {
                                backgroundColor: filled
                                  ? LANTERN_ROSE
                                  : t.track,
                                borderColor: filled
                                  ? LANTERN_ROSE_GLOW
                                  : t.border,
                              },
                            ]}
                          />
                        );
                      })}
                    </View>
                  </View>
                }
              />
              <GameButton
                testID={testId(GAME_ID, 'submit')}
                label="Check answer"
                onPress={handleSubmit}
              />
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View
              style={styles.section}
              testID={testId(GAME_ID, 'round-result')}
            >
              <LanternBoard
                gridSize={gridSize}
                testID={testId(GAME_ID, 'round-result-board')}
                visualFor={visualFor}
                disabled
                onPressCell={handleTapCell}
                phaseBadge={
                  <View style={styles.resultHeader}>
                    <View
                      style={[
                        styles.phasePill,
                        state.roundOutcome === 'passed'
                          ? {
                              backgroundColor: t.mintSoft,
                              borderColor: hexAlpha(JADE_RECALL, t.dark ? 0.52 : 0.4),
                            }
                          : {
                              backgroundColor: t.coralSoft,
                              borderColor: hexAlpha(CORAL_WRONG, t.dark ? 0.52 : 0.4),
                            },
                      ]}
                    >
                      <View
                        importantForAccessibility="no-hide-descendants"
                        style={[
                          styles.phaseDot,
                          {
                            backgroundColor:
                              state.roundOutcome === 'passed'
                                ? JADE_RECALL
                                : CORAL_WRONG,
                            borderColor: 'rgba(255, 255, 255, 0.65)',
                          },
                        ]}
                      />
                      <Text
                        style={[
                          styles.phaseLabel,
                          {
                            color:
                              state.roundOutcome === 'passed'
                                ? t.mintText
                                : t.coralText,
                          },
                        ]}
                        testID={testId(
                          GAME_ID,
                          state.roundOutcome === 'passed'
                            ? 'round-passed'
                            : 'round-failed',
                        )}
                      >
                        {state.roundOutcome === 'passed'
                          ? 'PATTERN REBUILT!'
                          : 'NOT QUITE'}
                      </Text>
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      You recalled {state.roundCorrectTargets} of{' '}
                      {state.targetCount} cells
                      {state.roundWrongTaps > 0
                        ? ` (${state.roundWrongTaps} wrong tap${state.roundWrongTaps > 1 ? 's' : ''})`
                        : ''}
                    </ThemedText>
                  </View>
                }
              />
              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={isLastRound ? 'See results' : 'Next round'}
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
              (state.stats.roundsPlayed > 0
                ? state.stats.roundsPassed / state.stats.roundsPlayed
                : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Rounds passed"
            value={`${state.stats.roundsPassed}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-passed')}
          />
          <StatRow
            label="Best recall"
            value={String(state.stats.bestRecall)}
            testID={testId(GAME_ID, 'best-recall')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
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

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Blossom Lanterns jewel-gouache pigments. */
const LANTERN_ROSE = '#D94B6A';
const LANTERN_ROSE_GLOW = '#FF7A96';
const LANTERN_ROSE_LIP = '#94223E';
const LANTERN_SELECTED = '#C83E5E';
const LANTERN_SELECTED_LIP = '#871C36';
const JADE_RECALL = '#1C9B74';
const JADE_RIM = '#5DE0B5';
const JADE_LIP = '#0E664B';
const CORAL_WRONG = '#D64257';
const CORAL_RIM = '#FF8697';
const CORAL_LIP = '#912032';
const AMBER_GHOST = '#CF8121';

const TILE_LIP_IDLE = 4;
const TILE_LIP_PRESSED = 1.5;

export interface LanternGridMetrics {
  readonly stagePadH: number;
  readonly trayPad: number;
  readonly gap: number;
  readonly tileSize: number;
  readonly gridWidth: number;
  readonly hitSlop: number;
}

/**
 * Compute responsive lantern tile geometry from viewport width and grid side
 * (3..6) so 5×5 and 6×6 boards never overflow `stoneTray` on 360px/390px
 * Android phones while maximizing tap target size.
 */
export function computeLanternGridMetrics(
  windowWidth: number,
  side: number,
): LanternGridMetrics {
  const safeSide = Math.max(1, side);
  const stageWidth = Math.min(356, Math.max(240, windowWidth - 66));
  const stagePadH = safeSide >= 5 ? 10 : 12;
  const trayPad = safeSide >= 5 ? 6 : 8;
  // Account for 1.5px borders on both lanternStage (3px) and stoneTray (3px).
  const innerWidth = stageWidth - (stagePadH * 2 + 3) - (trayPad * 2 + 3);
  const gap = safeSide >= 6 ? 4 : safeSide === 5 ? 5 : 8;
  const tileSize = Math.max(
    32,
    Math.min(92, Math.floor((innerWidth - (safeSide - 1) * gap) / safeSide)),
  );
  const gridWidth = safeSide * tileSize + (safeSide - 1) * gap;
  const neededSlop = Math.ceil((MIN_TOUCH_TARGET - tileSize) / 2);
  const hitSlop =
    tileSize < MIN_TOUCH_TARGET
      ? Math.min(neededSlop, Math.max(2, Math.ceil(gap / 2)))
      : 0;
  return { stagePadH, trayPad, gap, tileSize, gridWidth, hitSlop };
}

interface LanternBoardProps {
  readonly gridSize: number;
  readonly testID: string;
  readonly visualFor: (index: number) => CellVisualState;
  readonly disabled?: boolean;
  readonly onPressCell: (index: number, event?: GestureResponderEvent) => void;
  readonly phaseBadge?: ReactNode;
}

const LanternBoard = memo(function LanternBoard({
  gridSize,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
  phaseBadge,
}: LanternBoardProps) {
  const t = useBrioTheme();
  const { width: windowWidth } = useWindowDimensions();
  const side = Math.round(Math.sqrt(gridSize));
  const metrics = computeLanternGridMetrics(windowWidth, side);

  return (
    <View
      style={[
        styles.lanternStage,
        {
          paddingHorizontal: metrics.stagePadH,
          backgroundColor: t.cardGlass,
          borderColor: t.dark
            ? 'rgba(255, 168, 188, 0.24)'
            : 'rgba(217, 75, 106, 0.22)',
          borderBottomColor: t.cardLip,
        },
      ]}
    >
      {/* Subtle luminous top specular rim on the outer stage card */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.stageSpecular,
          {
            pointerEvents: 'none',
            backgroundColor: t.rimHighlight,
          },
        ]}
      />

      {phaseBadge}

      {/* Sculpted sunken stone tray holding the 3D lantern tiles */}
      <View
        style={[
          styles.stoneTray,
          {
            padding: metrics.trayPad,
            backgroundColor: t.surfaceAlt,
            borderColor: t.dark
              ? 'rgba(168, 200, 255, 0.22)'
              : 'rgba(186, 160, 134, 0.62)',
            borderTopColor: t.dark
              ? 'rgba(6, 10, 26, 0.65)'
              : 'rgba(164, 138, 114, 0.52)',
          },
        ]}
        testID={testID}
        accessibilityLabel="Grid Recall board"
      >
        <View
          style={[
            styles.grid,
            {
              width: metrics.gridWidth,
              gap: metrics.gap,
            },
          ]}
        >
          {Array.from({ length: gridSize }, (_, index) => (
            <LanternTile
              key={index}
              index={index}
              visual={visualFor(index)}
              disabled={disabled}
              tileSize={metrics.tileSize}
              hitSlop={metrics.hitSlop}
              onPressCell={onPressCell}
            />
          ))}
        </View>
      </View>
    </View>
  );
});

interface LanternTileProps {
  readonly index: number;
  readonly visual: CellVisualState;
  readonly disabled?: boolean;
  readonly tileSize: number;
  readonly hitSlop: number;
  readonly onPressCell?: (index: number, event?: GestureResponderEvent) => void;
}

const LanternTile = memo(function LanternTile({
  index,
  visual,
  disabled = false,
  tileSize,
  hitSlop,
  onPressCell,
}: LanternTileProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();

  const [scaleAnim] = useState(() => new Animated.Value(1));
  const [shakeAnim] = useState(() => new Animated.Value(0));
  const prevVisualRef = useRef<CellVisualState>(visual);

  useEffect(() => {
    const prev = prevVisualRef.current;
    prevVisualRef.current = visual;
    if (prev === visual) return;

    if (reducedMotion) {
      scaleAnim.setValue(1);
      shakeAnim.setValue(0);
      return;
    }

    if (visual === 'extra') {
      scaleAnim.setValue(0.95);
      shakeAnim.setValue(0);
      const anim = Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 6,
          tension: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.sequence([
          Animated.timing(shakeAnim, { toValue: -5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: -3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 0, duration: 30, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
      ]);
      anim.start();
      return () => anim.stop();
    }

    if (visual === 'target' || visual === 'found') {
      scaleAnim.setValue(0.9);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 5.5,
        tension: 250,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      pop.start();
      return () => pop.stop();
    }

    if (visual === 'selected' || visual === 'missed') {
      scaleAnim.setValue(0.92);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 220,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      pop.start();
      return () => pop.stop();
    }
  }, [visual, reducedMotion, scaleAnim, shakeAnim]);

  const isMissed = visual === 'missed';

  const faceBg =
    visual === 'target'
      ? LANTERN_ROSE
      : visual === 'selected'
        ? LANTERN_SELECTED
        : visual === 'found'
          ? JADE_RECALL
          : visual === 'extra'
            ? CORAL_WRONG
            : visual === 'missed'
              ? t.amberSoft
              : t.dark
                ? '#1B274F'
                : t.surface;

  const borderColor =
    visual === 'target' || visual === 'selected'
      ? LANTERN_ROSE_GLOW
      : visual === 'found'
        ? JADE_RIM
        : visual === 'extra'
          ? CORAL_RIM
          : visual === 'missed'
            ? t.amber
            : t.dark
              ? 'rgba(186, 212, 255, 0.28)'
              : 'rgba(214, 192, 168, 0.92)';

  const lipColor =
    visual === 'target'
      ? LANTERN_ROSE_LIP
      : visual === 'selected'
        ? LANTERN_SELECTED_LIP
        : visual === 'found'
          ? JADE_LIP
          : visual === 'extra'
            ? CORAL_LIP
            : t.dark
              ? '#090F26'
              : t.cardLip;

  const topSpecularColor =
    visual === 'target' || visual === 'selected'
      ? 'rgba(255, 224, 232, 0.62)'
      : visual === 'found'
        ? 'rgba(202, 255, 236, 0.55)'
        : visual === 'extra'
          ? 'rgba(255, 222, 228, 0.52)'
          : t.dark
            ? 'rgba(215, 232, 255, 0.22)'
            : 'rgba(255, 255, 255, 0.92)';

  const verdictIcon =
    visual === 'found' ? 'check' : visual === 'extra' ? 'close' : null;

  const accessibilityLabel =
    visual === 'found'
      ? `Correct: Cell ${index + 1}`
      : visual === 'missed'
        ? `Missed target: Cell ${index + 1}`
        : visual === 'extra'
          ? `Wrong pick: Cell ${index + 1}`
          : visual === 'target'
            ? `Cell ${index + 1}, highlighted`
            : `Cell ${index + 1}`;

  const compactTile = tileSize < 48;
  const tileRadius = compactTile ? 11 : 16;
  const lipIdle = compactTile ? 3 : TILE_LIP_IDLE;
  const sealSize = compactTile ? 22 : 28;
  const iconSize = compactTile ? 14 : 17;

  return (
    <Animated.View
      style={[
        styles.slot,
        {
          width: tileSize,
          height: tileSize,
          transform: [{ translateX: shakeAnim }, { scale: scaleAnim }],
        },
      ]}
    >
      <Pressable
        testID={testId(GAME_ID, 'cell', String(index))}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled, selected: visual === 'selected' }}
        disabled={disabled}
        hitSlop={hitSlop > 0 ? hitSlop : undefined}
        onPress={onPressCell ? (event) => onPressCell(index, event) : undefined}
        style={({ pressed }) => {
          const depressed = pressed && !disabled && !isMissed;
          return [
            styles.keycap,
            { width: tileSize, height: tileSize, borderRadius: tileRadius },
            isMissed
              ? {
                  backgroundColor: faceBg,
                  borderColor,
                  borderWidth: 2,
                  borderStyle: 'dashed',
                }
              : {
                  backgroundColor: faceBg,
                  borderColor,
                  borderWidth: 1.5,
                  borderBottomColor: lipColor,
                  borderBottomWidth: depressed ? TILE_LIP_PRESSED : lipIdle,
                  marginTop: depressed ? lipIdle - TILE_LIP_PRESSED : 0,
                },
          ];
        }}
      >
        {/* Subtle inner top specular highlight on every physical 3D tile */}
        {!isMissed ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.tileSpecular,
              {
                pointerEvents: 'none',
                backgroundColor: topSpecularColor,
              },
            ]}
          />
        ) : null}

        {/* Soft inner warm lantern aura when lit during preview */}
        {visual === 'target' ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.lanternGlowAura,
              { pointerEvents: 'none' },
            ]}
          />
        ) : null}

        {/* Tactile recessed dimple on idle stone tiles */}
        {visual === 'idle' ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.idleDimple,
              {
                pointerEvents: 'none',
                backgroundColor: t.dark
                  ? 'rgba(186, 212, 255, 0.16)'
                  : 'rgba(190, 168, 144, 0.45)',
              },
            ]}
          />
        ) : null}

        {/* Warm blossom lantern diamond crest during preview */}
        {visual === 'target' ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.lanternDiamond, { pointerEvents: 'none' }]}
          >
            <View style={styles.lanternCore} />
          </View>
        ) : null}

        {/* Selected recall lock-in glowing lantern pearl */}
        {visual === 'selected' ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.selectedHalo, { pointerEvents: 'none' }]}
          >
            <View style={styles.selectedNucleus} />
          </View>
        ) : null}

        {/* Verdict seal for found (✓) and extra (✕) */}
        {verdictIcon !== null ? (
          <View
            testID={testId(GAME_ID, 'cell-verdict', String(index))}
            style={[
              styles.verdictSeal,
              {
                width: sealSize,
                height: sealSize,
                backgroundColor: 'rgba(255, 255, 255, 0.22)',
                borderColor: 'rgba(255, 255, 255, 0.56)',
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon name={verdictIcon} color="#FFFFFF" size={iconSize} />
          </View>
        ) : null}

        {/* Missed target amber ghost ring (NEVER green ✓, AT-07) */}
        {isMissed ? (
          <View
            testID={testId(GAME_ID, 'cell-verdict', String(index))}
            style={[
              styles.verdictSeal,
              styles.missedBadge,
              {
                width: sealSize,
                height: sealSize,
                backgroundColor: t.dark
                  ? hexAlpha(AMBER_GHOST, 0.18)
                  : '#FFFDF8',
                borderColor: t.amber,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <View
              testID={testId(GAME_ID, 'cell-verdict-missed', String(index))}
              style={[styles.missedRing, { borderColor: t.amber }]}
            />
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  section: {
    gap: Spacing.three,
  },
  lanternStage: {
    position: 'relative',
    width: '100%',
    maxWidth: 356,
    alignSelf: 'center',
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    overflow: 'hidden',
  },
  stageSpecular: {
    position: 'absolute',
    top: 1,
    left: 20,
    right: 20,
    height: 2,
    borderRadius: 99,
  },
  phaseBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  resultHeader: {
    alignItems: 'center',
    gap: 5,
  },
  phasePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.pill,
    borderWidth: 1.25,
  },
  phaseDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
    borderWidth: 1,
  },
  phaseLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '800',
    letterSpacing: 1.0,
  },
  countChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  countChipText: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.7,
    fontVariant: ['tabular-nums'],
  },
  stoneTray: {
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 8,
    alignItems: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignSelf: 'center',
  },
  slot: {
    flexShrink: 0,
  },
  keycap: {
    flex: 1,
    position: 'relative',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  tileSpecular: {
    position: 'absolute',
    top: 2,
    left: 7,
    right: 7,
    height: 3,
    borderRadius: 99,
  },
  lanternGlowAura: {
    position: 'absolute',
    width: '72%',
    height: '72%',
    borderRadius: 99,
    backgroundColor: 'rgba(255, 166, 186, 0.28)',
  },
  idleDimple: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  lanternDiamond: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: 'rgba(255, 196, 210, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '45deg' }],
  },
  lanternCore: {
    width: 7,
    height: 7,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  selectedHalo: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 218, 228, 0.75)',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedNucleus: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: '#FFFFFF',
  },
  verdictSeal: {
    width: 28,
    height: 28,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missedBadge: {
    borderWidth: 1.5,
  },
  missedRing: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2.2,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 99,
    borderWidth: 1.25,
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
