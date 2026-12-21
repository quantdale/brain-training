/**
 * Deal Hunter — practical mental-math discount, bundle & price-tag showdown.
 *
 * Built on `<GameHost>`, `useGameSession`, `<GameResults>`, `<TutorialFrame>`,
 * and `persistStudioGameSession`. Paused time is excluded from round budgets
 * and reveal auto-advance timers via `SessionLifecycle` + `useGameDeadlineTimeout`.
 */
import { Check, Clock, Flame, Sparkles, Tag, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme, type BrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameInterval,
  useGameSession,
  type GameHostView,
  type GameResultsPersistState,
} from '@/components/game-host';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
} from '@/components/game-host/studio-persist';
import {
  QaPanelShell,
  StatRow,
  TutorialFrame,
  usePrefersReducedMotion,
  type TutorialFeedback,
} from '@/components/game-ui';
import { ThemedText } from '@/components/themed-text';
import { useSafeBack } from '@/components/ui';
import {
  assertDevOnly,
  createTutorialLifecycle,
  isDevBuild,
  liveAudioHaptics,
  parseGameDefinitionJson,
  systemClock,
  testId,
  type Clock as SdkClock,
  type DifficultyLevel,
  type GameScreenProps,
} from '@/sdk';

import {
  ADAPTIVE_TIERS,
  GAME_ID,
  MISS_REVEAL_DURATION_MS,
  REVEAL_DURATION_MS,
  SCORING_VERSION,
  TIMEOUT_REVEAL_MS,
  TUTORIAL_DEAL_ROUND,
  adaptiveChallengeRatingForTierIndex,
  computeNormalizedDealPerformance,
  difficultyParamsRecord,
  formatCentsExact,
  generateDealRound,
  getDifficultyConfig,
  nextAdaptiveTierIndex,
  scoreDealRound,
  type BadgeTone,
  type DealRound,
  type DealSide,
  type DealTag,
} from './engine';
import gameJson from './game.json';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const TIMER_TICK_MS = 80;

const GAME_DEFINITION = parseGameDefinitionJson(gameJson);

export interface DealHunterScreenProps extends GameScreenProps {
  persistSession?: import("@/components/game-host/studio-persist").StudioSessionPersistence;
  /** Injectable monotonic clock for deterministic tests; defaults to systemClock. */
  clock?: SdkClock;
  /** Optional fixed seed for reproducible QA runs. */
  sessionSeed?: string | number;
}

type DealPhase = 'intro' | 'playing' | 'reveal' | 'results';
type RoundOutcome = 'correct' | 'wrong' | 'timeout';

interface DealGameState {
  readonly phase: DealPhase;
  readonly difficulty: DifficultyLevel;
  readonly adaptiveTierIndex: number;
  readonly sessionId: string | null;
  readonly seed: string;
  readonly startedAtMs: number | null;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly roundIndex: number;
  readonly totalRounds: number;
  readonly round: DealRound | null;
  readonly roundStartActiveMs: number;
  readonly roundElapsedMs: number;
  readonly chosenSide: DealSide | null;
  readonly lastOutcome: RoundOutcome | null;
  readonly lastPointsDelta: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly score: number;
  readonly roundsPlayed: number;
  readonly roundsCorrect: number;
  readonly timeouts: number;
  readonly totalSavedCents: number;
  readonly totalReactionMs: number;
  readonly totalSpeedRatioSum: number;
  readonly forced: boolean;
  readonly normalizedResult: number | null;
  readonly xp: number;
  readonly coins: number;
  readonly persistState: GameResultsPersistState;
  readonly lastError: string | null;
  readonly continuationEpoch: number;
}

type DealAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly seed: string;
      readonly sessionId: string;
      readonly startedAtMs: number;
    }
  | { readonly type: 'tick'; readonly activeMs: number }
  | { readonly type: 'pick-deal'; readonly side: DealSide; readonly activeMs: number }
  | { readonly type: 'timeout-round'; readonly activeMs: number }
  | { readonly type: 'advance-round'; readonly activeMs: number }
  | { readonly type: 'pause' }
  | { readonly type: 'resume' }
  | { readonly type: 'force-finish'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | {
      readonly type: 'persist-finished';
      readonly ok: boolean;
      readonly xp: number;
      readonly coins: number;
      readonly error?: string;
    };

function resolveTier(
  difficulty: DifficultyLevel,
  adaptiveTierIndex: number,
): Exclude<DifficultyLevel, 'adaptive'> {
  if (difficulty !== 'adaptive') return difficulty;
  const clamped = Math.max(0, Math.min(ADAPTIVE_TIERS.length - 1, adaptiveTierIndex));
  return ADAPTIVE_TIERS[clamped];
}

function createInitialState(): DealGameState {
  return {
    phase: 'intro',
    difficulty: 'normal',
    adaptiveTierIndex: 1,
    sessionId: null,
    seed: '0',
    startedAtMs: null,
    paused: false,
    tutorialOpen: false,
    roundIndex: 0,
    totalRounds: getDifficultyConfig('normal').rounds,
    round: null,
    roundStartActiveMs: 0,
    roundElapsedMs: 0,
    chosenSide: null,
    lastOutcome: null,
    lastPointsDelta: 0,
    streak: 0,
    bestStreak: 0,
    score: 0,
    roundsPlayed: 0,
    roundsCorrect: 0,
    timeouts: 0,
    totalSavedCents: 0,
    totalReactionMs: 0,
    totalSpeedRatioSum: 0,
    forced: false,
    normalizedResult: null,
    xp: 0,
    coins: 0,
    persistState: 'idle',
    lastError: null,
    continuationEpoch: 0,
  };
}

function applyRoundResolution(
  state: DealGameState,
  chosenSide: DealSide | null,
  activeMs: number,
): DealGameState {
  if (state.phase !== 'playing' || state.paused || state.round === null) {
    return state;
  }
  const round = state.round;
  const rawElapsed = Math.max(0, activeMs - state.roundStartActiveMs);
  const clampedElapsed = Math.min(round.budgetMs, rawElapsed);
  const timedOut = chosenSide === null || rawElapsed >= round.budgetMs;
  const remainingMs = timedOut ? 0 : Math.max(0, round.budgetMs - clampedElapsed);
  const isCorrect = !timedOut && chosenSide === round.winner;
  const outcome: RoundOutcome = timedOut ? 'timeout' : isCorrect ? 'correct' : 'wrong';

  const nextStreak = isCorrect ? state.streak + 1 : 0;
  const nextBestStreak = Math.max(state.bestStreak, nextStreak);
  const pointsDelta = scoreDealRound({
    correct: isCorrect,
    remainingMs,
    budgetMs: round.budgetMs,
    streakAfter: nextStreak,
  });
  const speedRatio =
    isCorrect && round.budgetMs > 0 ? Math.max(0, Math.min(1, remainingMs / round.budgetMs)) : 0;
  const nextAdaptiveIdx =
    state.difficulty === 'adaptive'
      ? nextAdaptiveTierIndex(state.adaptiveTierIndex, outcome, nextStreak)
      : state.adaptiveTierIndex;

  return {
    ...state,
    phase: 'reveal',
    adaptiveTierIndex: nextAdaptiveIdx,
    roundElapsedMs: clampedElapsed,
    chosenSide: timedOut ? null : chosenSide,
    lastOutcome: outcome,
    lastPointsDelta: pointsDelta,
    streak: nextStreak,
    bestStreak: nextBestStreak,
    score: state.score + pointsDelta,
    roundsPlayed: state.roundsPlayed + 1,
    roundsCorrect: state.roundsCorrect + (isCorrect ? 1 : 0),
    timeouts: state.timeouts + (timedOut ? 1 : 0),
    totalSavedCents: state.totalSavedCents + (isCorrect ? round.savingsCents : 0),
    totalReactionMs: state.totalReactionMs + (timedOut ? round.budgetMs : clampedElapsed),
    totalSpeedRatioSum: state.totalSpeedRatioSum + speedRatio,
    continuationEpoch: state.continuationEpoch + 1,
  };
}

function dealGameReducer(state: DealGameState, action: DealAction): DealGameState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return {
        ...state,
        difficulty: action.level,
        totalRounds: getDifficultyConfig(action.level).rounds,
      };

    case 'tutorial-open':
      return {
        ...state,
        tutorialOpen: true,
        continuationEpoch: state.continuationEpoch + 1,
      };

    case 'tutorial-close':
      return {
        ...state,
        tutorialOpen: false,
        continuationEpoch: state.continuationEpoch + 1,
      };

    case 'start-session': {
      const cfg = getDifficultyConfig(state.difficulty);
      const initialAdaptiveIdx = 1;
      const tier = resolveTier(state.difficulty, initialAdaptiveIdx);
      const firstRound = generateDealRound({
        seed: action.seed,
        roundIndex: 0,
        tier,
      });
      return {
        ...state,
        phase: 'playing',
        adaptiveTierIndex: initialAdaptiveIdx,
        sessionId: action.sessionId,
        seed: action.seed,
        startedAtMs: action.startedAtMs,
        paused: false,
        tutorialOpen: false,
        roundIndex: 0,
        totalRounds: cfg.rounds,
        round: firstRound,
        roundStartActiveMs: 0,
        roundElapsedMs: 0,
        chosenSide: null,
        lastOutcome: null,
        lastPointsDelta: 0,
        streak: 0,
        bestStreak: 0,
        score: 0,
        roundsPlayed: 0,
        roundsCorrect: 0,
        timeouts: 0,
        totalSavedCents: 0,
        totalReactionMs: 0,
        totalSpeedRatioSum: 0,
        forced: false,
        normalizedResult: null,
        xp: 0,
        coins: 0,
        persistState: 'idle',
        lastError: null,
        continuationEpoch: state.continuationEpoch + 1,
      };
    }

    case 'tick': {
      if (state.phase !== 'playing' || state.paused || state.round === null) {
        return state;
      }
      const elapsed = Math.max(0, action.activeMs - state.roundStartActiveMs);
      if (elapsed >= state.round.budgetMs) {
        return applyRoundResolution(state, null, action.activeMs);
      }
      return {
        ...state,
        roundElapsedMs: elapsed,
      };
    }

    case 'pick-deal':
      return applyRoundResolution(state, action.side, action.activeMs);

    case 'timeout-round':
      return applyRoundResolution(state, null, action.activeMs);

    case 'advance-round': {
      if (state.phase !== 'reveal' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      if (nextIndex >= state.totalRounds) {
        const normalized = computeNormalizedDealPerformance({
          roundsPlayed: state.roundsPlayed,
          roundsCorrect: state.roundsCorrect,
          timeouts: state.timeouts,
          score: state.score,
          bestStreak: state.bestStreak,
          totalSavedCents: state.totalSavedCents,
          totalReactionMs: state.totalReactionMs,
          totalSpeedRatioSum: state.totalSpeedRatioSum,
        });
        return {
          ...state,
          phase: 'results',
          normalizedResult: normalized,
          continuationEpoch: state.continuationEpoch + 1,
        };
      }
      const nextTier = resolveTier(state.difficulty, state.adaptiveTierIndex);
      const nextRound = generateDealRound({
        seed: state.seed,
        roundIndex: nextIndex,
        tier: nextTier,
        previousSignature: state.round?.signature ?? null,
      });
      return {
        ...state,
        phase: 'playing',
        roundIndex: nextIndex,
        round: nextRound,
        roundStartActiveMs: action.activeMs,
        roundElapsedMs: 0,
        chosenSide: null,
        lastOutcome: null,
        lastPointsDelta: 0,
        continuationEpoch: state.continuationEpoch + 1,
      };
    }

    case 'pause':
      if ((state.phase !== 'playing' && state.phase !== 'reveal') || state.paused) {
        return state;
      }
      return {
        ...state,
        paused: true,
        continuationEpoch: state.continuationEpoch + 1,
      };

    case 'resume':
      if (!state.paused) return state;
      return {
        ...state,
        paused: false,
        continuationEpoch: state.continuationEpoch + 1,
      };

    case 'force-finish': {
      const rounds = state.totalRounds;
      const win = action.outcome === 'win';
      const correct = win ? rounds : 0;
      const score = win ? rounds * 145 : 0;
      const totalSavedCents = win ? rounds * 325 : 0;
      return {
        ...state,
        phase: 'results',
        paused: false,
        adaptiveTierIndex:
          state.difficulty === 'adaptive'
            ? win
              ? ADAPTIVE_TIERS.length - 1
              : 0
            : state.adaptiveTierIndex,
        roundsPlayed: rounds,
        roundsCorrect: correct,
        timeouts: win ? 0 : rounds,
        score,
        streak: win ? rounds : 0,
        bestStreak: win ? rounds : 0,
        totalSavedCents,
        totalReactionMs: win ? rounds * 2200 : rounds * 9000,
        totalSpeedRatioSum: win ? rounds * 0.78 : 0,
        forced: true,
        normalizedResult: win ? 0.96 : 0.05,
        continuationEpoch: state.continuationEpoch + 1,
      };
    }

    case 'persist-started':
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };

    case 'persist-finished':
      return {
        ...state,
        persistState: action.ok ? 'succeeded' : 'failed',
        xp: action.xp,
        coins: action.coins,
        lastError: action.ok ? null : (action.error ?? 'Persistence error'),
      };

    default:
      return state;
  }
}

export default function DealHunterScreen(props: DealHunterScreenProps = {}) {
  const { clock = systemClock, tutorialStore, sessionSeed } = props;
  const t = useBrioTheme();
  const goBack = useSafeBack('/games');
  const [state, dispatch] = useReducer(dealGameReducer, undefined, createInitialState);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  const tutorial = useMemo(
    () => createTutorialLifecycle(tutorialStore, GAME_DEFINITION.gameVersion),
    [tutorialStore],
  );

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const cur = stateRef.current;
      return (cur.phase === 'playing' || cur.phase === 'reveal') && !cur.paused;
    },
    onPause: () => dispatch({ type: 'pause' }),
  });

  // First-play tutorial gate.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  const inSession = state.phase === 'playing' || state.phase === 'reveal';
  const playingActive = state.phase === 'playing' && !state.paused && !state.tutorialOpen;
  const revealActive = state.phase === 'reveal' && !state.paused && !state.tutorialOpen;

  // Smooth countdown ticker; paused segments are excluded by SessionLifecycle.
  useGameInterval(
    playingActive,
    () => {
      const cur = stateRef.current;
      if (cur.phase !== 'playing' || cur.paused || cur.round === null) return;
      const activeMs = session.elapsedMs();
      if (activeMs - cur.roundStartActiveMs >= cur.round.budgetMs) {
        liveAudioHaptics.feedback('wrong');
        dispatch({ type: 'timeout-round', activeMs });
        return;
      }
      dispatch({ type: 'tick', activeMs });
    },
    TIMER_TICK_MS,
  );

  // Exact deadline backup so timeouts fire promptly even between visual ticks.
  useGameDeadlineTimeout(
    playingActive && state.round !== null,
    () => {
      if (stateRef.current.phase !== 'playing' || stateRef.current.paused) return;
      liveAudioHaptics.feedback('wrong');
      dispatch({ type: 'timeout-round', activeMs: session.elapsedMs() });
    },
    state.round?.budgetMs ?? 11000,
    clock,
    `round-${state.sessionId ?? 'none'}-${state.roundIndex}`,
    `${state.sessionId ?? 'none'}-${state.roundIndex}-play`,
  );

  // Pause-safe 750ms reveal on hit, extended 1400ms reveal on miss/timeout so
  // players can absorb the mental-math breakdown.
  const revealDurationMs =
    state.lastOutcome === 'correct'
      ? REVEAL_DURATION_MS
      : state.lastOutcome === 'timeout'
        ? TIMEOUT_REVEAL_MS
        : MISS_REVEAL_DURATION_MS;
  useGameDeadlineTimeout(
    revealActive,
    () => {
      dispatch({ type: 'advance-round', activeMs: session.elapsedMs() });
    },
    revealDurationMs,
    clock,
    `reveal-${state.sessionId ?? 'none'}-${state.roundIndex}-${state.lastOutcome ?? 'none'}`,
    `${state.sessionId ?? 'none'}-${state.roundIndex}-${state.lastOutcome ?? 'none'}-reveal`,
  );

  // Persist completed session atomically once per session.
  useEffect(() => {
    if (
      state.phase !== 'results' ||
      state.sessionId === null ||
      state.startedAtMs === null ||
      state.normalizedResult === null ||
      !session.claimFinalize()
    ) {
      return;
    }

    session.completeIfActive();
    const activeDurationMs = session.elapsedMs();
    const pausedDurationMs = session.pausedDurationMs();
    const { startedAtMs, completedAtMs } = session.completionWallClock(state.startedAtMs);
    const currentSessionId = state.sessionId;
    const accuracy =
      state.roundsPlayed > 0 ? state.roundsCorrect / state.roundsPlayed : 0;
    const avgReactionMs =
      state.roundsPlayed > 0 ? Math.round(state.totalReactionMs / state.roundsPlayed) : 0;

    const resolvedChallengeRating =
      state.difficulty === 'adaptive'
        ? adaptiveChallengeRatingForTierIndex(state.adaptiveTierIndex)
        : challengeRatingForDifficulty(state.difficulty);
    const baseParams = difficultyParamsRecord(state.difficulty);
    const difficultyParams =
      state.difficulty === 'adaptive'
        ? {
            ...baseParams,
            adaptiveTierIndex: state.adaptiveTierIndex,
            settledAdaptiveTier: resolveTier(state.difficulty, state.adaptiveTierIndex),
          }
        : baseParams;

    dispatch({ type: 'persist-started' });

    void persistStudioGameSession({
      sessionId: currentSessionId,
      gameId: GAME_ID,
      gameVersion: GAME_DEFINITION.gameVersion,
      generatorVersion: GAME_DEFINITION.generatorVersion,
      scoringVersion: SCORING_VERSION,
      difficulty: state.difficulty,
      challengeRating: resolvedChallengeRating,
      difficultyParams,
      seed: state.seed,
      normalizedResult: state.normalizedResult,
      rawMetrics: {
        score: state.score,
        roundsPlayed: state.roundsPlayed,
        roundsCorrect: state.roundsCorrect,
        timeouts: state.timeouts,
        accuracy,
        bestStreak: state.bestStreak,
        totalSavedCents: state.totalSavedCents,
        avgReactionMs,
        forced: state.forced,
      },
      startedAtMs,
      completedAtMs,
      activeDurationMs,
      pausedDurationMs,
    }, props.persistSession).then((outcome) => {
      if (!session.isCurrentSession(currentSessionId)) return;
      dispatch({
        type: 'persist-finished',
        ok: outcome.ok,
        xp: outcome.xp,
        coins: outcome.coins,
        error: outcome.error,
      });
    });
  }, [props.persistSession, 
    session,
    state.phase,
    state.sessionId,
    state.startedAtMs,
    state.normalizedResult,
    state.difficulty,
    state.adaptiveTierIndex,
    state.seed,
    state.score,
    state.roundsPlayed,
    state.roundsCorrect,
    state.timeouts,
    state.bestStreak,
    state.totalSavedCents,
    state.totalReactionMs,
    state.forced,
  ]);

  const handleStart = useCallback(() => {
    const cur = stateRef.current;
    if ((cur.phase !== 'intro' && cur.phase !== 'results') || cur.tutorialOpen) {
      return;
    }
    const seed = resolveSessionSeed(sessionSeed);
    session.beginIfIdle((identity) => {
      dispatch({
        type: 'start-session',
        seed,
        sessionId: identity.sessionId,
        startedAtMs: identity.startedAtMs,
      });
    });
  }, [session, sessionSeed]);

  const handlePause = useCallback(() => {
    session.requestPause();
  }, [session]);

  const handleResume = useCallback(() => {
    if (session.resumeIfPaused()) {
      dispatch({ type: 'resume' });
    }
  }, [session]);

  const handleQuit = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const handlePickDeal = useCallback(
    (side: DealSide) => {
      const cur = stateRef.current;
      if (cur.phase !== 'playing' || cur.paused || cur.round === null) return;
      const activeMs = session.elapsedMs();
      const timedOut = activeMs - cur.roundStartActiveMs >= cur.round.budgetMs;
      const isCorrect = !timedOut && side === cur.round.winner;
      liveAudioHaptics.feedback(isCorrect ? 'correct' : 'wrong');
      dispatch({ type: 'pick-deal', side, activeMs });
    },
    [session],
  );

  const openTutorial = useCallback(() => {
    if (stateRef.current.phase !== 'intro') return;
    tutorial.requestReplay(GAME_ID);
    dispatch({ type: 'tutorial-open' });
  }, [tutorial]);

  const completeTutorial = useCallback(() => {
    tutorial.complete(GAME_ID);
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const skipTutorial = useCallback(() => {
    if (isDevBuild()) {
      tutorial.skipForQa(GAME_ID);
    } else {
      tutorial.complete(GAME_ID);
    }
    dispatch({ type: 'tutorial-close' });
  }, [tutorial]);

  const handleForceWin = useCallback(() => {
    assertDevOnly();
    const cur = stateRef.current;
    if (cur.phase === 'intro') {
      const seed = resolveSessionSeed(sessionSeed);
      session.beginIfIdle((identity) => {
        dispatch({
          type: 'start-session',
          seed,
          sessionId: identity.sessionId,
          startedAtMs: identity.startedAtMs,
        });
        dispatch({ type: 'force-finish', outcome: 'win' });
      });
      return;
    }
    if (cur.phase === 'playing' || cur.phase === 'reveal') {
      dispatch({ type: 'force-finish', outcome: 'win' });
    }
  }, [session, sessionSeed]);

  const handleForceLose = useCallback(() => {
    assertDevOnly();
    const cur = stateRef.current;
    if (cur.phase === 'intro') {
      const seed = resolveSessionSeed(sessionSeed);
      session.beginIfIdle((identity) => {
        dispatch({
          type: 'start-session',
          seed,
          sessionId: identity.sessionId,
          startedAtMs: identity.startedAtMs,
        });
        dispatch({ type: 'force-finish', outcome: 'lose' });
      });
      return;
    }
    if (cur.phase === 'playing' || cur.phase === 'reveal') {
      dispatch({ type: 'force-finish', outcome: 'lose' });
    }
  }, [session, sessionSeed]);

  const view: GameHostView =
    state.phase === 'intro' ? 'intro' : state.phase === 'results' ? 'results' : 'session';

  const remainingMs =
    state.round !== null ? Math.max(0, state.round.budgetMs - state.roundElapsedMs) : 0;
  const timeFraction =
    state.round !== null && state.round.budgetMs > 0
      ? Math.max(0, Math.min(1, remainingMs / state.round.budgetMs))
      : 0;

  const timerColor =
    timeFraction <= 0.2
      ? t.coral
      : timeFraction <= 0.4
        ? t.amber
        : t.domains.math.accent;

  const accuracyPct =
    state.roundsPlayed > 0
      ? Math.round((state.roundsCorrect / state.roundsPlayed) * 100)
      : 0;
  const avgSec =
    state.roundsPlayed > 0
      ? `${(state.totalReactionMs / state.roundsPlayed / 1000).toFixed(1)}s`
      : '—';

  return (
    <GameHost
      gameId={GAME_ID}
      sessionId={state.sessionId}
      description={GAME_DEFINITION.description}
      view={view}
      paused={state.paused}
      difficulty={state.difficulty}
      onSelectDifficulty={(level) => dispatch({ type: 'select-difficulty', level })}
      onStart={handleStart}
      onHelp={openTutorial}
      onPause={handlePause}
      onResume={handleResume}
      onQuit={handleQuit}
      interceptBack={inSession}
      header={`Deal ${Math.min(state.roundIndex + 1, state.totalRounds)}/${state.totalRounds}`}
      score={String(Math.round(state.score))}
      roundProgress={{
        value: Math.min(state.roundIndex + 1, state.totalRounds),
        total: state.totalRounds,
      }}
      rewardHint="up to 45 XP"
      qaPanel={
        <QaPanelShell
          gameId={GAME_ID}
          onForceWin={handleForceWin}
          onForceLose={handleForceLose}
        />
      }
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <DealHunterTutorial
          onComplete={completeTutorial}
          onSkip={skipTutorial}
        />
      }>
      {inSession && state.round !== null ? (
        <View
          style={styles.playArea}
          testID={testId(GAME_ID, 'round', String(state.roundIndex + 1))}>
          {/* Top variety pill + live streak + countdown strip */}
          <View style={styles.hudRow}>
            <View
              style={[
                styles.varietyPill,
                {
                  backgroundColor: t.domains.math.soft,
                  borderColor: t.domains.math.softBorder,
                },
              ]}>
              <Tag size={12} color={t.domains.math.softText} strokeWidth={2.5} />
              <Text
                style={[
                  styles.varietyText,
                  { color: t.domains.math.softText, fontFamily: BrioFonts.display },
                ]}>
                {state.round.varietyLabel}
              </Text>
            </View>

            <View style={styles.hudRightGroup}>
              {state.streak >= 2 ? (
                <View
                  testID={testId(GAME_ID, 'streak-badge')}
                  style={[
                    styles.streakPill,
                    {
                      backgroundColor: t.amberSoft,
                      borderColor: hexAlpha(t.amber, t.dark ? 0.55 : 0.4),
                    },
                  ]}>
                  <Flame size={13} color={t.amber} strokeWidth={2.5} />
                  <Text
                    style={[
                      styles.streakText,
                      { color: t.amberText, fontFamily: BrioFonts.monoBold },
                    ]}>
                    {state.streak}x
                  </Text>
                </View>
              ) : null}

              <View
                style={[
                  styles.clockPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: hexAlpha(timerColor, t.dark ? 0.55 : 0.38),
                  },
                ]}>
                <Clock size={12} color={timerColor} strokeWidth={2.4} />
                <Text
                  testID={testId(GAME_ID, 'timer')}
                  style={[
                    styles.clockText,
                    { color: timerColor, fontFamily: BrioFonts.monoBold },
                  ]}>
                  {(remainingMs / 1000).toFixed(1)}s
                </Text>
              </View>
            </View>
          </View>

          <ShinyProgressBar
            progress={timeFraction}
            color={timerColor}
            height={7}
          />

          {/* Crisp 1-line comparison objective */}
          <Text
            testID={testId(GAME_ID, 'prompt')}
            style={[
              styles.promptText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {state.round.prompt}
          </Text>

          {/* Side-by-side Sculpted Clockwork Merchant Price Tag Cards */}
          <View style={styles.tagsRow}>
            <PriceTagCard
              tagLabel="OFFER A"
              tag={state.round.left}
              revealed={state.phase === 'reveal'}
              showBreakdown={state.phase === 'reveal' && state.lastOutcome !== 'correct'}
              isWinner={state.round.winner === 'left'}
              wasPicked={state.chosenSide === 'left'}
              savingsLabel={state.round.savingsLabel}
              disabled={state.phase !== 'playing' || state.paused}
              onPress={() => handlePickDeal('left')}
              testID={testId(GAME_ID, 'deal-left')}
            />
            <PriceTagCard
              tagLabel="OFFER B"
              tag={state.round.right}
              revealed={state.phase === 'reveal'}
              showBreakdown={state.phase === 'reveal' && state.lastOutcome !== 'correct'}
              isWinner={state.round.winner === 'right'}
              wasPicked={state.chosenSide === 'right'}
              savingsLabel={state.round.savingsLabel}
              disabled={state.phase !== 'playing' || state.paused}
              onPress={() => handlePickDeal('right')}
              testID={testId(GAME_ID, 'deal-right')}
            />
          </View>

          {/* Compact feedback footer strip during the 750ms reveal beat */}
          <View style={styles.revealFooterSlot}>
            {state.phase === 'reveal' && state.lastOutcome !== null ? (
              <RevealBanner
                outcome={state.lastOutcome}
                savingsLabel={state.round.savingsLabel}
                pointsDelta={state.lastPointsDelta}
                t={t}
              />
            ) : (
              <View style={styles.vsBadgeRow}>
                <View style={[styles.vsHairline, { backgroundColor: t.border }]} />
                <Text
                  style={[
                    styles.vsLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.display },
                  ]}>
                  TAP THE BETTER DEAL
                </Text>
                <View style={[styles.vsHairline, { backgroundColor: t.border }]} />
              </View>
            )}
          </View>
        </View>
      ) : null}

      {state.phase === 'results' ? (
        <GameResults
          gameId={GAME_ID}
          normalizedResult={state.normalizedResult ?? undefined}
          forced={state.forced}
          persistState={state.persistState}
          lastError={state.lastError}
          reward={{ xp: state.xp, coins: state.coins }}
          onRestart={handleStart}
          onQuit={handleQuit}>
          <StatRow
            label="Score"
            value={String(Math.round(state.score))}
            testID={testId(GAME_ID, 'result-score')}
          />
          <StatRow
            label="Accuracy"
            value={`${accuracyPct}%`}
            testID={testId(GAME_ID, 'result-accuracy')}
          />
          <StatRow
            label="Deals spotted"
            value={`${state.roundsCorrect}/${state.roundsPlayed}`}
            testID={testId(GAME_ID, 'result-correct')}
          />
          <StatRow
            label="Total saved"
            value={formatCentsExact(state.totalSavedCents)}
            testID={testId(GAME_ID, 'result-saved')}
          />
          <StatRow
            label="Best streak"
            value={String(state.bestStreak)}
            testID={testId(GAME_ID, 'result-streak')}
          />
          <StatRow
            label="Avg speed"
            value={avgSec}
            testID={testId(GAME_ID, 'result-speed')}
          />
          <StatRow
            label="XP"
            value={String(state.xp)}
            testID={testId(GAME_ID, 'result-xp')}
          />
        </GameResults>
      ) : null}
    </GameHost>
  );
}

// ---------------------------------------------------------------------------
// Sculpted Clockwork Merchant Price Tag Card
// ---------------------------------------------------------------------------

function resolveBadgePalette(tone: BadgeTone, t: BrioTheme) {
  switch (tone) {
    case 'mint':
      return {
        bg: t.mint,
        lip: t.mintLip,
        fg: t.mintOn,
      };
    case 'amber':
      return {
        bg: t.amber,
        lip: t.amberLip,
        fg: t.amberOn,
      };
    case 'violet':
      return {
        bg: t.violet,
        lip: t.violetLip,
        fg: '#FFFFFF',
      };
    case 'coral':
      return {
        bg: t.coral,
        lip: t.coralLip,
        fg: t.coralOn,
      };
    case 'cobalt':
    default:
      return {
        bg: t.domains.math.accent,
        lip: t.domains.math.lip,
        fg: t.domains.math.onAccent,
      };
  }
}

interface PriceTagCardProps {
  readonly tagLabel: string;
  readonly tag: DealTag;
  readonly revealed: boolean;
  readonly showBreakdown?: boolean;
  readonly isWinner: boolean;
  readonly wasPicked: boolean;
  readonly savingsLabel: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly testID: string;
  readonly compact?: boolean;
}

function PriceTagCard({
  tagLabel,
  tag,
  revealed,
  showBreakdown = false,
  isWinner,
  wasPicked,
  savingsLabel,
  disabled,
  onPress,
  testID,
  compact = false,
}: PriceTagCardProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [pressScale] = useState(() => new Animated.Value(1));
  const [stampScale] = useState(() => new Animated.Value(0.86));
  const badgeColors = resolveBadgePalette(tag.badgeTone, t);

  useEffect(() => {
    if (!revealed) {
      stampScale.setValue(0.86);
      return;
    }
    if (reducedMotion) {
      stampScale.setValue(1);
      return;
    }
    Animated.spring(stampScale, {
      toValue: 1,
      stiffness: 380,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [revealed, reducedMotion, stampScale]);

  const showWinnerGlow = revealed && isWinner;
  const showWrongHighlight = revealed && !isWinner && wasPicked;

  const cardBg = showWinnerGlow
    ? t.mintSoft
    : showWrongHighlight
      ? t.coralSoft
      : t.dark
        ? 'rgba(22, 33, 72, 0.92)'
        : '#FFFDF8';

  const cardBorder = showWinnerGlow
    ? t.mint
    : showWrongHighlight
      ? t.coral
      : t.dark
        ? 'rgba(155, 192, 255, 0.34)'
        : 'rgba(196, 172, 144, 0.85)';

  const cardLip = showWinnerGlow
    ? t.mintLip
    : showWrongHighlight
      ? t.coralLip
      : t.dark
        ? 'rgba(6, 10, 26, 0.96)'
        : '#CDB599';

  const eyeletRing = showWinnerGlow
    ? t.mint
    : showWrongHighlight
      ? t.coral
      : t.dark
        ? '#E6B85C'
        : '#B5893D';

  const isLongHeadline = tag.headline.length >= 8;
  const isLongBadge = tag.badge.length >= 11;

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${tagLabel}: ${tag.headline}, ${tag.badge}${revealed ? `, final price ${tag.revealLabel}${isWinner ? `, better deal, saved ${savingsLabel}` : ''}` : ''}`}
      onPress={onPress}
      onPressIn={() => {
        if (disabled || reducedMotion) return;
        Animated.spring(pressScale, {
          toValue: 0.96,
          stiffness: 500,
          damping: 24,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reducedMotion) return;
        Animated.spring(pressScale, {
          toValue: 1,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={styles.tagPressable}>
      <Animated.View
        style={[
          styles.priceTagCard,
          compact ? styles.priceTagCardCompact : null,
          {
            backgroundColor: cardBg,
            borderColor: cardBorder,
            borderBottomColor: cardLip,
            boxShadow: showWinnerGlow
              ? `0 10px 26px ${hexAlpha(t.mint, t.dark ? 0.36 : 0.24)}`
              : t.dark
                ? '0 10px 24px rgba(4, 8, 24, 0.42)'
                : '0 8px 20px rgba(72, 52, 28, 0.10)',
            transform: [{ scale: pressScale }],
          },
        ]}>
        {/* Sculpted merchant tag eyelet notch + brass cord tick */}
        <View style={[styles.eyeletCluster, { pointerEvents: 'none' }]}>
          <View
            style={[
              styles.eyeletCord,
              { backgroundColor: hexAlpha(eyeletRing, 0.65) },
            ]}
          />
          <View
            style={[
              styles.eyeletRing,
              {
                borderColor: eyeletRing,
                backgroundColor: t.dark ? '#0B122B' : '#EFE3D1',
              },
            ]}
          />
        </View>

        {/* Subtle offer header */}
        <Text
          style={[
            styles.tagIndexLabel,
            { color: t.inkMuted, fontFamily: BrioFonts.display },
          ]}>
          {tagLabel}
        </Text>

        {/* Bold tabular price headline */}
        <View style={styles.priceBlock}>
          <Text
            numberOfLines={1}
            style={[
              styles.priceHeadline,
              isLongHeadline ? styles.priceHeadlineCompact : null,
              compact ? styles.priceHeadlineTutorial : null,
              { color: t.ink, fontFamily: BrioFonts.monoBold },
            ]}>
            {tag.headline}
          </Text>
          {tag.subline ? (
            <Text
              numberOfLines={1}
              style={[
                styles.priceSubline,
                { color: t.inkSecondary, fontFamily: BrioFonts.sans },
              ]}>
              {tag.subline}
            </Text>
          ) : null}
        </View>

        {/* Vibrant merchant discount / bundle ribbon badge */}
        <View
          style={[
            styles.ribbonBadge,
            {
              backgroundColor: badgeColors.bg,
              borderBottomColor: badgeColors.lip,
            },
          ]}>
          <Text
            numberOfLines={1}
            style={[
              styles.ribbonText,
              isLongBadge ? styles.ribbonTextCompact : null,
              { color: badgeColors.fg, fontFamily: BrioFonts.display },
            ]}>
            {tag.badge}
          </Text>
        </View>

        {/* Reveal strip: exact computed price + glowing winner stamp */}
        <View style={styles.revealSlot}>
          {revealed ? (
            <Animated.View
              style={[
                styles.revealContent,
                { transform: [{ scale: stampScale }] },
              ]}>
              <View
                style={[
                  styles.finalPricePill,
                  {
                    backgroundColor: showWinnerGlow
                      ? hexAlpha(t.mint, t.dark ? 0.28 : 0.16)
                      : showWrongHighlight
                        ? hexAlpha(t.coral, t.dark ? 0.28 : 0.16)
                        : t.surfaceAlt,
                    borderColor: showWinnerGlow
                      ? hexAlpha(t.mint, 0.55)
                      : showWrongHighlight
                        ? hexAlpha(t.coral, 0.5)
                        : t.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.finalPriceValue,
                    {
                      color: showWinnerGlow
                        ? t.mintText
                        : showWrongHighlight
                          ? t.coralText
                          : t.ink,
                      fontFamily: BrioFonts.monoBold,
                    },
                  ]}>
                  {tag.revealLabel}
                </Text>
              </View>

              {showWinnerGlow ? (
                <View
                  style={[
                    styles.winnerStamp,
                    {
                      backgroundColor: t.mint,
                      borderBottomColor: t.mintLip,
                    },
                  ]}>
                  <Check size={12} color={t.mintOn} strokeWidth={3} />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.winnerStampText,
                      { color: t.mintOn, fontFamily: BrioFonts.display },
                    ]}>
                    SAVED {savingsLabel}!
                  </Text>
                </View>
              ) : showWrongHighlight ? (
                <View
                  style={[
                    styles.higherStamp,
                    {
                      backgroundColor: hexAlpha(t.coral, t.dark ? 0.28 : 0.16),
                      borderColor: hexAlpha(t.coral, 0.45),
                    },
                  ]}>
                  <X size={11} color={t.coralText} strokeWidth={2.8} />
                  <Text
                    style={[
                      styles.higherStampText,
                      { color: t.coralText, fontFamily: BrioFonts.display },
                    ]}>
                    COSTLIER
                  </Text>
                </View>
              ) : (
                <Text
                  style={[
                    styles.mutedCompareText,
                    { color: t.inkMuted, fontFamily: BrioFonts.sans },
                  ]}>
                  higher price
                </Text>
              )}

              {showBreakdown ? (
                <Text
                  testID={testId(GAME_ID, 'deal-breakdown', tagLabel.toLowerCase().replace(/\s+/g, '-'))}
                  numberOfLines={2}
                  style={[
                    styles.breakdownText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  {tag.breakdown}
                </Text>
              ) : null}
            </Animated.View>
          ) : (
            <View
              style={[
                styles.perforationLine,
                { borderColor: hexAlpha(t.inkMuted, t.dark ? 0.28 : 0.25) },
              ]}
            />
          )}
        </View>
      </Animated.View>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Compact Reveal Feedback Strip
// ---------------------------------------------------------------------------

function RevealBanner({
  outcome,
  savingsLabel,
  pointsDelta,
  t,
}: {
  readonly outcome: RoundOutcome;
  readonly savingsLabel: string;
  readonly pointsDelta: number;
  readonly t: BrioTheme;
}) {
  const isWin = outcome === 'correct';
  const accent = isWin ? t.mint : outcome === 'timeout' ? t.amber : t.coral;
  const bg = isWin ? t.mintSoft : outcome === 'timeout' ? t.amberSoft : t.coralSoft;
  const fg = isWin ? t.mintText : outcome === 'timeout' ? t.amberText : t.coralText;

  const message = isWin
    ? `Sharp eye! Saved ${savingsLabel} · +${pointsDelta} pts`
    : outcome === 'timeout'
      ? `Time's up! Better deal saved ${savingsLabel}`
      : `Closer look — the other deal saved ${savingsLabel}`;

  return (
    <View
      testID={testId(GAME_ID, 'reveal-banner')}
      accessibilityLiveRegion="polite"
      style={[
        styles.revealBanner,
        {
          backgroundColor: bg,
          borderColor: hexAlpha(accent, t.dark ? 0.52 : 0.36),
        },
      ]}>
      {isWin ? (
        <Sparkles size={15} color={accent} strokeWidth={2.5} />
      ) : outcome === 'timeout' ? (
        <Clock size={15} color={accent} strokeWidth={2.5} />
      ) : (
        <X size={15} color={accent} strokeWidth={2.6} />
      )}
      <Text
        numberOfLines={1}
        style={[
          styles.revealBannerText,
          { color: fg, fontFamily: BrioFonts.display },
        ]}>
        {message}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Interactive First-Play Tutorial
// ---------------------------------------------------------------------------

function DealHunterTutorial({
  onComplete,
  onSkip,
}: {
  readonly onComplete: () => void;
  readonly onSkip?: () => void;
}) {
  const t = useBrioTheme();
  const [picked, setPicked] = useState<DealSide | null>(null);
  const solved = picked === TUTORIAL_DEAL_ROUND.winner;

  const feedback: TutorialFeedback | null =
    picked === null
      ? null
      : solved
        ? {
            status: 'correct',
            message: '$80 − 25% = $60.00, beating $70 − 10% ($63.00) by $3.00!',
            actionLabel: 'Start Playing',
            onAction: onComplete,
          }
        : {
            status: 'wrong',
            message: '$70 − 10% is $63.00, while $80 − 25% is $60.00. Tap the left tag!',
          };

  return (
    <TutorialFrame
      gameId={GAME_ID}
      feedback={feedback}
      onSkip={onSkip}
      skipLabel="Skip">
      <View style={styles.tutorialBody}>
        <ThemedText type="subtitle" themeColor="text">
          Spot the better bargain
        </ThemedText>
        <Text
          style={[
            styles.tutorialLead,
            { color: t.inkSecondary, fontFamily: BrioFonts.sans },
          ]}>
          Compare both price tags and tap the lower final price before time runs out.
        </Text>

        <View style={styles.tagsRow}>
          <PriceTagCard
            tagLabel="OFFER A"
            tag={TUTORIAL_DEAL_ROUND.left}
            revealed={solved}
            isWinner={TUTORIAL_DEAL_ROUND.winner === 'left'}
            wasPicked={picked === 'left'}
            savingsLabel={TUTORIAL_DEAL_ROUND.savingsLabel}
            disabled={solved}
            compact
            onPress={() => {
              liveAudioHaptics.feedback('correct');
              setPicked('left');
            }}
            testID={testId(GAME_ID, 'tutorial-left')}
          />
          <PriceTagCard
            tagLabel="OFFER B"
            tag={TUTORIAL_DEAL_ROUND.right}
            revealed={solved}
            isWinner={TUTORIAL_DEAL_ROUND.winner === 'right'}
            wasPicked={picked === 'right'}
            savingsLabel={TUTORIAL_DEAL_ROUND.savingsLabel}
            disabled={solved}
            compact
            onPress={() => {
              liveAudioHaptics.feedback('wrong');
              setPicked('right');
            }}
            testID={testId(GAME_ID, 'tutorial-right')}
          />
        </View>
      </View>
    </TutorialFrame>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  playArea: {
    gap: 14,
  },
  hudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  varietyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  varietyText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  hudRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  clockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    minWidth: 66,
    justifyContent: 'center',
  },
  clockText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  promptText: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginTop: 2,
  },
  tagsRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'stretch',
  },
  tagPressable: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
  },
  priceTagCard: {
    flex: 1,
    minHeight: 214,
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingTop: 10,
    paddingBottom: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  priceTagCardCompact: {
    minHeight: 192,
    paddingHorizontal: 10,
  },
  eyeletCluster: {
    alignItems: 'center',
    gap: 2,
  },
  eyeletCord: {
    width: 2,
    height: 6,
    borderRadius: 1,
  },
  eyeletRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  tagIndexLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginTop: -2,
  },
  priceBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    minHeight: 54,
    gap: 2,
  },
  priceHeadline: {
    fontSize: 30,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  priceHeadlineCompact: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.5,
  },
  priceHeadlineTutorial: {
    fontSize: 26,
    lineHeight: 30,
  },
  priceSubline: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  ribbonBadge: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 11,
    borderBottomWidth: 2.5,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ribbonText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.3,
    fontVariant: ['tabular-nums'],
  },
  ribbonTextCompact: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
  revealSlot: {
    width: '100%',
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perforationLine: {
    width: '82%',
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
  },
  revealContent: {
    width: '100%',
    alignItems: 'center',
    gap: 6,
  },
  finalPricePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  finalPriceValue: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  winnerStamp: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderBottomWidth: 2,
    maxWidth: '100%',
  },
  winnerStampText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  higherStamp: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  higherStampText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  mutedCompareText: {
    fontSize: 11,
    fontWeight: '600',
  },
  breakdownText: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  revealFooterSlot: {
    minHeight: 40,
    justifyContent: 'center',
  },
  vsBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
  },
  vsHairline: {
    flex: 1,
    height: 1,
  },
  vsLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  revealBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  revealBannerText: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  tutorialBody: {
    gap: 12,
  },
  tutorialLead: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
  },
});
