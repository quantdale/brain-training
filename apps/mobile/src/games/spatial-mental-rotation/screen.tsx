/**
 * SpatialScreen — the Mental Rotation game.
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Mental-Rotation-specific — the reducer wiring, the round-clock
 * polling (250 ms interval reading the shared lifecycle's active elapsed
 * time), the scoring/persistence pipeline, and the board view.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer — and therefore the
 * round budget, because the poll derives remaining time from lifecycle
 * elapsed time — and covers the board with the opaque shared `PauseOverlay`,
 * hidden from the accessibility tree while paused.
 */
import { type ReactNode, useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { assertDevOnly, isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { GameButton, StatRow } from '@/components/game-ui';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameInterval,
  useGameSession,
} from '@/components/game-host';

import { BlockShape, responsiveShapeCanvasSize } from './components/block-shape';
import { AnswerButton, type AnswerVerdict } from './components/button';
import { QaPanel } from './components/qa-panel';
import { TimerBar } from './components/timer-bar';
import { Tutorial } from './components/tutorial';
import { sessionChallengeRating, spatialParamsFromProfile } from './difficulty';
import { gameDefinition } from './game-definition';
import { createSpatialTutorialLifecycle } from './hooks';
import { spatialGameReducer } from './reducer';
import { normalizeSpatialResult, speedOf } from './scoring';
import {
  buildSessionRecord,
  buildSpatialRawResult,
  dbSessionPersister,
  persistSpatialSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialSpatialState } from './types';
import type { RoundKind, SpatialAction } from './types';
import { SCORING_VERSION } from './versions';

export interface SpatialScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed optimistic hook. */
  xpHook?: XpRatingHook;
}

/** Round-clock polling period in ms. */
const CLOCK_TICK_MS = 250;

/**
 * CitadelStoneTablet — Carved Monument Valley architectural stone tablet
 * framing each polyomino (`borderRadius: 22`, `borderBottomWidth: 4`, crisp
 * sunlit ivory/cobalt shadows and glowing active selection rims).
 */
function CitadelStoneTablet({
  label,
  role,
  badgeText,
  verdictTone,
  children,
}: {
  label: string;
  role: 'target' | 'candidate';
  badgeText?: string;
  verdictTone?: 'passed' | 'failed' | 'timeout' | null;
  children: ReactNode;
}) {
  const bt = useBrioTheme();
  const spatial = bt.domains.spatial;
  const isCandidate = role === 'candidate';

  const activeRimColor =
    verdictTone === 'passed'
      ? bt.mint
      : verdictTone === 'timeout'
        ? bt.amber
        : verdictTone === 'failed'
          ? bt.coral
          : isCandidate
            ? bt.dark
              ? '#7C90FF'
              : spatial.accent
            : bt.dark
              ? 'rgba(148, 166, 245, 0.34)'
              : '#C3CBF2';

  const tabletLipColor =
    verdictTone === 'passed'
      ? bt.mintLip
      : verdictTone === 'timeout'
        ? bt.amberLip
        : verdictTone === 'failed'
          ? bt.coralLip
          : isCandidate
            ? bt.dark
              ? '#2B3A91'
              : '#3644A8'
            : bt.dark
              ? '#090F29'
              : '#B7C0E8';

  const tabletBg = bt.dark
    ? isCandidate
      ? '#16204A'
      : '#121A3C'
    : isCandidate
      ? '#FAF9FF'
      : '#FFFDF7';

  const tabletShadow =
    verdictTone === 'passed'
      ? bt.dark
        ? '0 10px 26px rgba(25, 148, 110, 0.38)'
        : '0 10px 24px rgba(25, 148, 110, 0.2)'
      : verdictTone === 'failed'
        ? bt.dark
          ? '0 10px 26px rgba(214, 66, 87, 0.36)'
          : '0 10px 24px rgba(214, 66, 87, 0.2)'
        : verdictTone === 'timeout'
          ? bt.dark
            ? '0 10px 26px rgba(212, 126, 30, 0.34)'
            : '0 10px 24px rgba(212, 126, 30, 0.18)'
          : isCandidate
            ? bt.dark
              ? '0 10px 28px rgba(89, 106, 224, 0.42)'
              : '0 12px 26px rgba(56, 72, 178, 0.2)'
            : bt.dark
              ? '0 10px 24px rgba(6, 10, 28, 0.44)'
              : '0 10px 22px rgba(64, 72, 126, 0.12)';

  const recessBg = bt.dark ? 'rgba(9, 14, 34, 0.72)' : 'rgba(235, 239, 252, 0.62)';
  const recessBorder = bt.dark ? 'rgba(138, 156, 240, 0.22)' : 'rgba(154, 166, 224, 0.42)';

  return (
    <View
      style={[
        styles.stoneTablet,
        {
          backgroundColor: tabletBg,
          borderColor: activeRimColor,
          borderBottomColor: tabletLipColor,
          boxShadow: tabletShadow,
        },
      ]}>
      {/* Carved sunlit cornice bar */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.tabletCornice,
          {
            pointerEvents: 'none',
            backgroundColor: activeRimColor,
            opacity: isCandidate || verdictTone ? 0.95 : 0.6,
          },
        ]}
      />
      <View style={styles.tabletHeaderRow}>
        <View style={styles.tabletLabelGroup}>
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.architectDiamond,
              { backgroundColor: activeRimColor },
            ]}
          />
          <ThemedText
            type="caption"
            themeColor="textSecondary"
            numberOfLines={1}
            style={[
              styles.tabletLabel,
              (isCandidate || verdictTone) && {
                color: bt.dark ? '#DCE3FF' : '#2E3A8F',
              },
            ]}>
            {label}
          </ThemedText>
        </View>
        {badgeText ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.tabletBadge,
              {
                backgroundColor: hexAlpha(activeRimColor, bt.dark ? 0.24 : 0.12),
                borderColor: hexAlpha(activeRimColor, bt.dark ? 0.46 : 0.32),
              },
            ]}>
            <Text
              style={[
                styles.tabletBadgeText,
                { color: bt.dark ? '#DCE3FF' : '#2E3A8F' },
              ]}>
              {badgeText}
            </Text>
          </View>
        ) : null}
      </View>
      <View
        style={[
          styles.tabletRecess,
          {
            backgroundColor: recessBg,
            borderColor: recessBorder,
          },
        ]}>
        {children}
      </View>
    </View>
  );
}

export default function SpatialScreen(props: SpatialScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const bt = useBrioTheme();
  const { width: windowWidth } = useWindowDimensions();
  const shapeCanvasSize = responsiveShapeCanvasSize(windowWidth);
  const candidateBadgeText = windowWidth < 390 ? 'ROT?' : 'ROTATED?';
  const [state, reactDispatch] = useReducer(spatialGameReducer, undefined, createInitialSpatialState);

  const stateRef = useRef(state);
  // Claim each accepted transition before the next React commit. The rendered
  // caller's epoch also rejects presses queued before a round change or pause.
  const dispatch = useCallback((action: SpatialAction) => {
    const current = stateRef.current;
    const next = spatialGameReducer(current, action);
    if (next === current) return false;
    stateRef.current = next;
    reactDispatch(action);
    return true;
  }, []);
  const inputEpoch = state.inputEpoch;

  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (current.phase === 'play' || current.phase === 'roundResult') && !current.paused;
    },
    onPause: () => dispatch({ type: 'pause' }),
  });

  const tutorial = useMemo(() => createSpatialTutorialLifecycle(tutorialStore), [tutorialStore]);
  const forceWin = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-win' }); }, [dispatch]);
  const forceLose = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-lose' }); }, [dispatch]);
  const forceTimeout = useCallback(() => { assertDevOnly(); dispatch({ type: 'qa/force-timeout' }); }, [dispatch]);

  const inSession = state.phase === 'play' || state.phase === 'roundResult';

  // ---- Round clock: poll the lifecycle's active elapsed time and feed the
  // reducer. Pausing deactivates the poll AND freezes the lifecycle clock, so
  // the budget freezes too; resume re-schedules from the same round anchor.
  useGameInterval(
    state.phase === 'play' && !state.paused,
    () => {
      const current = stateRef.current;
      if (current.phase !== 'play' || current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) {
        return;
      }
      const spent = session.elapsedMs() - current.roundStartedElapsedMs;
      const remaining = Math.max(0, current.timeBudgetMs - spent);
      dispatch({ type: 'clock-tick', remainingMs: remaining });
    },
    CLOCK_TICK_MS,
  );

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
    const resolvedParams = spatialParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.adaptivePosition,
    );

    const raw = buildSpatialRawResult({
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
    const normalized = normalizeSpatialResult(raw, context);
    const xp = xpHook.computeXp(normalized, context);
    // Phase-2 seam: rating deltas are computed but unused while the shared
    // hook is a no-op.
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
    void persistSpatialSession(record, persistSession).then((outcome) => {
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
    state.adaptivePosition,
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
      dispatch({ type: 'resume' });
    }
  }, [session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handleAnswer = useCallback(
    (answer: RoundKind) => {
      const current = stateRef.current;
      if (current.phase !== 'play' || current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) {
        return;
      }
      const spent = Math.max(0, session.elapsedMs() - current.roundStartedElapsedMs);
      // Preserve fractional milliseconds: flooring a still-positive budget
      // would expire a valid answer just before the actual deadline.
      const remainingMs = Math.max(0, current.timeBudgetMs - spent);
      if (!dispatch({ type: 'answer', answer, remainingMs }) || stateRef.current.roundOutcome === 'timeout') return;
      if (answer === current.kind) {
        liveAudioHaptics.playSfx('spatial-answer-correct');
        liveAudioHaptics.haptic('success');
      } else {
        liveAudioHaptics.playSfx('spatial-answer-wrong');
        liveAudioHaptics.haptic('warning');
      }
    },
    [session, inputEpoch, dispatch],
  );

  const handleNextRound = useCallback(() => {
    const current = stateRef.current;
    if (current.paused || session.status() !== 'active' || inputEpoch !== stateRef.current.inputEpoch) return;
    dispatch({
      type: 'next-round',
      roundStartedElapsedMs: session.elapsedMs(),
    });
  }, [session, inputEpoch, dispatch]);

  const handleStart = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== 'intro' && current.phase !== 'results') return;
    const seed = current.seedOverride ?? resolveSessionSeed(sessionSeed);
    const identity = session.begin();
    dispatch({
      type: 'start-session',
      seed,
      sessionId: identity.sessionId,
      startedAtMs: identity.startedAtMs,
    });
  }, [session, sessionSeed, dispatch]);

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

  const outcomeText =
    state.roundOutcome === 'passed'
      ? 'Correct!'
      : state.roundOutcome === 'timeout'
        ? 'Time’s up'
        : 'Not quite';

  // Answer verdicts derived from the reducer's resolved outcome — never the
  // tap handler's optimistic guess. The correct answer always reads correct;
  // on a failed round the player's pick — necessarily the other answer,
  // since the reducer only fails when answer !== kind — reads as the wrong
  // pick. A timeout has no pick, so only the correct answer is marked.
  const pickedAnswer: RoundKind | null =
    state.roundOutcome === 'passed'
      ? state.kind
      : state.roundOutcome === 'failed'
        ? state.kind === 'same'
          ? 'different'
          : 'same'
        : null;
  const verdictFor = (answer: RoundKind): AnswerVerdict =>
    answer === state.kind ? 'correct' : answer === pickedAnswer ? 'wrong' : 'neutral';

  // Candidate was rotated counter-clockwise in screen coordinates by
  // `candidateDegrees` (90° → +90° CW spin-back, 180° → +180°, 270° → -90°).
  const spinBackDegrees =
    state.candidateDegrees === 90
      ? 90
      : state.candidateDegrees === 180
        ? 180
        : state.candidateDegrees === 270
          ? -90
          : 0;
  const spinBadgeText =
    spinBackDegrees === 90
      ? '↻ 90°'
      : spinBackDegrees === 180
        ? '↻ 180°'
        : spinBackDegrees === -90
          ? '↺ 90°'
          : '0°';

  const spatial = bt.domains.spatial;
  const verdictSurface =
    state.roundOutcome === 'passed'
      ? {
          bg: bt.mintSoft,
          border: bt.mint,
          lip: bt.mintLip,
        }
      : state.roundOutcome === 'timeout'
        ? {
            bg: bt.amberSoft,
            border: bt.amber,
            lip: bt.amberLip,
          }
        : {
            bg: bt.coralSoft,
            border: bt.coral,
            lip: bt.coralLip,
          };

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={gameDefinition.description}
      view={inSession ? 'session' : state.phase === 'results' ? 'results' : 'intro'}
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
          Round {state.roundIndex + 1}/{state.rounds}
        </ThemedText>
      }
      score={String(Math.round(state.stats.score))}
      roundProgress={{ value: state.roundIndex + 1, total: state.rounds }}
      qaPanel={
        <QaPanel
          onForceWin={forceWin}
          onForceLose={forceLose}
          onForceTimeout={forceTimeout}
        />
      }
      // Dev-only QA controls anchored ABOVE the tall board content so they
      // stay reachable by automation (the board pushes anything rendered
      // below it past several viewport-heights).
      qaPanelPosition="above"
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {inSession ? (
        <>
          {state.phase === 'play' ? (
            <View style={styles.section}>
              <View
                style={[
                  styles.timerPlinth,
                  {
                    backgroundColor: bt.dark ? 'rgba(18, 26, 60, 0.84)' : 'rgba(255, 253, 248, 0.94)',
                    borderColor: bt.dark ? 'rgba(148, 166, 245, 0.28)' : '#CFD6F6',
                    borderBottomColor: bt.dark ? '#080D24' : '#BAC4EE',
                  },
                ]}>
                <TimerBar
                  remainingMs={state.timeRemainingMs}
                  budgetMs={state.timeBudgetMs}
                  testID={testId(GAME_ID, 'timer')}
                />
              </View>

              <View
                style={[
                  styles.promptPlaque,
                  {
                    backgroundColor: bt.dark ? 'rgba(24, 34, 78, 0.82)' : 'rgba(245, 246, 255, 0.94)',
                    borderColor: bt.dark ? 'rgba(148, 166, 245, 0.34)' : '#C8D0F8',
                    borderBottomColor: bt.dark ? '#0B112E' : '#B5C0F0',
                  },
                ]}>
                <View
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.promptOrnament, { backgroundColor: spatial.accent }]}
                />
                <ThemedText
                  type="bodyLarge"
                  themeColor="text"
                  style={styles.promptCopy}
                  testID={testId(GAME_ID, 'play-status')}>
                  Is the candidate the target rotated?
                </ThemedText>
              </View>

              <View style={styles.shapesRow}>
                <View style={styles.shapeSlot}>
                  <CitadelStoneTablet label="Target" role="target" badgeText="REF">
                    <BlockShape blocks={state.target} kind="target" size={shapeCanvasSize} />
                  </CitadelStoneTablet>
                </View>
                <View style={styles.shapeSlot}>
                  <CitadelStoneTablet label="Candidate" role="candidate" badgeText={candidateBadgeText}>
                    <BlockShape blocks={state.candidate} kind="candidate" size={shapeCanvasSize} />
                  </CitadelStoneTablet>
                </View>
              </View>

              <View style={styles.answerRow}>
                <AnswerButton
                  testID={testId(GAME_ID, 'same')}
                  label="Same"
                  answer="same"
                  style={styles.answerKeycap}
                  onPressAnswer={handleAnswer}
                />
                <AnswerButton
                  testID={testId(GAME_ID, 'different')}
                  label="Different"
                  variant="secondary"
                  answer="different"
                  style={[
                    styles.answerKeycap,
                    {
                      borderColor: bt.dark ? 'rgba(148, 166, 245, 0.38)' : '#BFC8F2',
                      borderBottomColor: bt.dark ? '#090F29' : '#9AA6DF',
                    },
                  ]}
                  onPressAnswer={handleAnswer}
                />
              </View>
            </View>
          ) : null}

          {state.phase === 'roundResult' ? (
            <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
              {/* The play prompt stays mounted through feedback: the verdict
               * must never cover the stem (Imprint rule). */}
              <View
                style={[
                  styles.promptPlaque,
                  {
                    backgroundColor: bt.dark ? 'rgba(24, 34, 78, 0.82)' : 'rgba(245, 246, 255, 0.94)',
                    borderColor: bt.dark ? 'rgba(148, 166, 245, 0.34)' : '#C8D0F8',
                    borderBottomColor: bt.dark ? '#0B112E' : '#B5C0F0',
                  },
                ]}>
                <View
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.promptOrnament, { backgroundColor: spatial.accent }]}
                />
                <ThemedText
                  type="bodyLarge"
                  themeColor="text"
                  style={styles.promptCopy}
                  testID={testId(GAME_ID, 'play-status')}>
                  Is the candidate the target rotated?
                </ThemedText>
              </View>

              <View
                style={[
                  styles.verdictPlaque,
                  {
                    backgroundColor: verdictSurface.bg,
                    borderColor: verdictSurface.border,
                    borderBottomColor: verdictSurface.lip,
                  },
                ]}>
                <ThemedText
                  type="headline"
                  themeColor={
                    state.roundOutcome === 'passed' ? 'successText' : state.roundOutcome === 'timeout' ? 'warningText' : 'dangerText'
                  }
                  style={styles.verdictTitle}
                  testID={testId(GAME_ID, state.roundOutcome === 'passed' ? 'round-passed' : 'round-failed')}>
                  {outcomeText}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.verdictSubcopy}>
                  {state.roundOutcome === 'passed'
                    ? `Correct — the candidate is ${state.kind === 'same' ? 'a rotation of' : 'not a rotation of'} the target.`
                    : state.roundOutcome === 'timeout'
                      ? `The timer ran out. The correct answer was ${state.kind === 'same' ? '“Same”' : '“Different”'}.`
                      : `The correct answer was ${state.kind === 'same' ? '“Same”' : '“Different”'}.`}
                </ThemedText>
              </View>

              {/* Both verdict states stay visible together: the correct answer
               * reads correct and the wrong pick — when there is one — reads
               * as the wrong pick, while the transformed stimulus (both
               * shapes) stays visible below. */}
              <View style={styles.answerRow}>
                <AnswerButton
                  testID={testId(GAME_ID, 'same')}
                  label="Same"
                  answer="same"
                  verdict={verdictFor('same')}
                />
                <AnswerButton
                  testID={testId(GAME_ID, 'different')}
                  label="Different"
                  variant="secondary"
                  answer="different"
                  verdict={verdictFor('different')}
                />
              </View>

              <View style={styles.shapesRow}>
                <View style={styles.shapeSlot}>
                  <CitadelStoneTablet label="Target" role="target" badgeText="REF">
                    <BlockShape blocks={state.target} kind="target" size={shapeCanvasSize} />
                  </CitadelStoneTablet>
                </View>
                <View style={styles.shapeSlot}>
                  <CitadelStoneTablet
                    label="Candidate"
                    role="candidate"
                    badgeText={spinBadgeText}
                    verdictTone={state.roundOutcome}>
                    <BlockShape
                      blocks={state.candidate}
                      kind="candidate"
                      size={shapeCanvasSize}
                      spinBackDegrees={spinBackDegrees}
                      animateSpinBack
                    />
                  </CitadelStoneTablet>
                </View>
              </View>

              <GameButton
                testID={testId(GAME_ID, 'next-round')}
                label={state.roundIndex + 1 >= state.rounds ? 'See results' : 'Next round'}
                style={styles.nextKeycap}
                onPress={handleNextRound}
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
          persistState={state.persistState}
          lastError={state.lastError}
          forced={state.forced}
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
              (state.stats.roundsPlayed > 0 ? state.stats.roundsPassed / state.stats.roundsPlayed : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Speed"
            value={`${Math.round(speedOf(state.stats.totalRemainingMs, state.stats.totalBudgetMs) * 100)}%`}
            testID={testId(GAME_ID, 'speed')}
          />
          <StatRow
            label="Rounds passed"
            value={`${state.stats.roundsPassed}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-passed')}
          />
          <StatRow
            label="Best streak"
            value={String(state.stats.bestStreak)}
            testID={testId(GAME_ID, 'best-streak')}
          />
          <StatRow
            label="Correct answers"
            value={`${state.stats.correctAnswers}/${state.stats.totalAnswers}`}
            testID={testId(GAME_ID, 'correct-answers')}
          />
          <StatRow
            label="Timeouts"
            value={String(state.stats.timeouts)}
            testID={testId(GAME_ID, 'timeouts')}
          />
          <StatRow label="XP" value={String(state.authoritativeXp ?? state.xp)} testID={testId(GAME_ID, 'xp')} />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.twoHalf,
    width: '100%',
  },
  timerPlinth: {
    alignSelf: 'stretch',
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: Spacing.three,
    paddingVertical: 5,
  },
  promptPlaque: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    paddingHorizontal: Spacing.twoHalf,
    paddingVertical: 8,
  },
  promptOrnament: {
    width: 8,
    height: 8,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
  promptCopy: {
    textAlign: 'center',
    flexShrink: 1,
  },
  shapesRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: Spacing.two,
    width: '100%',
  },
  shapeSlot: {
    flex: 1,
    alignItems: 'center',
  },
  stoneTablet: {
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 6,
    paddingTop: 10,
    paddingBottom: 8,
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  tabletCornice: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 3,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  tabletHeaderRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: 2,
  },
  tabletLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  architectDiamond: {
    width: 6,
    height: 6,
    borderRadius: 1.5,
    transform: [{ rotate: '45deg' }],
  },
  tabletLabel: {
    fontWeight: '700',
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  tabletBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  tabletBadgeText: {
    fontFamily: BrioFonts.mono,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    fontVariant: ['tabular-nums'],
  },
  tabletRecess: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 2,
  },
  verdictPlaque: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 4,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: Spacing.four,
    paddingVertical: 12,
  },
  verdictTitle: {
    textAlign: 'center',
  },
  verdictSubcopy: {
    textAlign: 'center',
  },
  answerRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
  },
  answerKeycap: {
    flex: 1,
    borderRadius: 18,
    borderBottomWidth: 4,
  },
  nextKeycap: {
    alignSelf: 'stretch',
    borderRadius: 18,
    borderBottomWidth: 4,
  },
});
