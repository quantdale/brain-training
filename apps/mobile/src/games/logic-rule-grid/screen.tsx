/**
 * RuleGridScreen — the Rule Grid game (Latin-square constraint inference).
 *
 * GameHost-based slice (campaign 010, architecture-debt D1): shared session
 * lifecycle, auto-pause, tutorial/QA gating, intro/pause/results chrome and
 * the Android back-guard live in `@/components/game-host`; this module keeps
 * only what is Rule-Grid-specific — the reducer wiring, the per-round timeout,
 * the scoring/persistence pipeline, and the grid view.
 *
 * The route (`app/game/[id].tsx`) renders this component with no props; every
 * prop is an optional injection seam for deterministic tests.
 *
 * Pause semantics: pausing freezes the lifecycle timer; resuming continues
 * from the same position with the remaining active round budget. The board is covered by the opaque
 * shared `PauseOverlay` and hidden from the accessibility tree while paused.
 */
import { AppIcon } from '@/components/ui/app-icon';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { isDevBuild, liveAudioHaptics, systemClock, testId } from '@/sdk';
import type { Clock, TutorialStore, XpRatingHook } from '@/sdk';
import { pipelineXpRatingHook } from '@/rating/xp-hook';
import { ThemedText } from '@/components/themed-text';
import { AnimatedNumber, useSafeBack } from '@/components/ui';
import { GameButton, StatRow } from '@/components/game-ui';
import { Countdown, useWindowDeadline } from '@/components/game-ui/countdown';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  GameHost,
  GameResults,
  resolveSessionSeed,
  useGameDeadlineTimeout,
  useGameSession,
} from '@/components/game-host';

import { Grid } from './components/grid';
import { QaPanel } from './components/qa-panel';
import { SymbolOptions } from './components/symbol-options';
import type { SymbolOptionVisual } from './components/symbol-options';
import { Tutorial } from './components/tutorial';
import { ruleGridParamsFromProfile, sessionChallengeRating } from './difficulty';
import { gameDefinition } from './game-definition';
import { createRuleGridQaForceStateHooks, createRuleGridTutorialLifecycle } from './hooks';
import { ruleGridGameReducer } from './reducer';
import { normalizeRuleGridResult } from './scoring';
import {
  buildRuleGridRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistRuleGridSession,
} from './session';
import type { SessionPersistence } from './session';
import { GAME_ID, createInitialRuleGridState } from './types';
import { SCORING_VERSION } from './versions';

export interface RuleGridScreenProps {
  /** Injectable clock for session timing (tests); defaults to the system clock. */
  clock?: Clock;
  /** Injectable tutorial persistence (tests); defaults to an in-memory store. */
  tutorialStore?: TutorialStore;
  /** Fixed session seed (tests); defaults to a random per-session seed. */
  sessionSeed?: string | number;
  /** Injectable session persister (tests); defaults to the db layer. */
  persistSession?: SessionPersistence;
  /** Injectable XP/rating hook; defaults to the pipeline-backed hook. */
  xpHook?: XpRatingHook;
}

export default function RuleGridScreen(props: RuleGridScreenProps = {}) {
  const {
    clock = systemClock,
    tutorialStore,
    sessionSeed,
    persistSession = dbSessionPersister,
    xpHook = pipelineXpRatingHook,
  } = props;
  const goBack = useSafeBack('/games');
  const theme = useTheme();
  const [state, dispatch] = useReducer(ruleGridGameReducer, undefined, createInitialRuleGridState);

  const stateRef = useRef(state);
  const roundStartedAtRef = useRef<number>(0);
  const pauseStartedAtRef = useRef<number | null>(null);

  // Keep a ref of the latest state for event handlers (timers, guards).
  useEffect(() => {
    stateRef.current = state;
  });

  const session = useGameSession({
    gameId: GAME_ID,
    clock,
    canPause: () => {
      const current = stateRef.current;
      return (
        (current.phase === 'showGrid' || current.phase === 'roundResult') &&
        !current.paused
      );
    },
    onPause: () => {
      pauseStartedAtRef.current = clock.now();
      dispatch({ type: 'pause' });
    },
  });

  const tutorial = useMemo(() => createRuleGridTutorialLifecycle(tutorialStore), [tutorialStore]);
  const qaHooks = useMemo(() => createRuleGridQaForceStateHooks(dispatch), [dispatch]);

  const params = state.profile !== null ? ruleGridParamsFromProfile(state.profile) : null;
  const rounds = params?.rounds ?? 7;
  const inSession = state.phase === 'showGrid' || state.phase === 'roundResult';
  const isLastRound = state.roundIndex + 1 >= rounds;
  const rulePrompt = state.currentRound === null ? '' :
    `Find the ? at row ${state.currentRound.blankRow + 1}, column ${state.currentRound.blankCol + 1}. ` +
    'Each row and column contains each symbol once. Dots mark other hidden cells.';

  const renderSymbol = useCallback((v: number) => String(v + 1), []);
  // ---- Result verdicts, derived from the reducer's resolved outcome: the
  // true symbol reads `correct`, the player's own wrong pick reads `wrong`,
  // everything else dims. A timeout (null pick) marks only the answer.
  const resultVisualFor = useCallback(
    (value: number): SymbolOptionVisual => {
      if (state.phase !== 'roundResult' || state.currentRound === null) return 'idle';
      if (value === state.currentRound.answer) return 'correct';
      if (value === state.selectedValue) return 'wrong';
      return 'dim';
    },
    [state.phase, state.currentRound, state.selectedValue],
  );

  // ---- First play: open the tutorial automatically.
  useEffect(() => {
    if (tutorial.shouldShowTutorial(GAME_ID)) {
      dispatch({ type: 'tutorial-open' });
    }
  }, [tutorial]);

  // ---- Per-round start timestamp: set only when a new round enters the
  // answer phase. It is intentionally not keyed by `paused`, so resume cannot
  // grant a fresh response window.
  useEffect(() => {
    if (state.phase !== 'showGrid' || state.currentRound === null || state.profile === null) {
      return;
    }
    roundStartedAtRef.current = clock.now();
  }, [state.phase, state.roundIndex, state.currentRound, state.profile, clock]);

  // ---- Per-round timeout: auto-answer null when the active budget is
  // exhausted. The deadline helper retains the remainder across pauses.
  const roundTimeMs = state.profile === null
    ? 2_000
    : ruleGridParamsFromProfile(state.profile).roundTimeMs;
  useGameDeadlineTimeout(
    state.phase === 'showGrid' && !state.paused && state.currentRound !== null && state.profile !== null,
    () => dispatch({
      type: 'answer',
      selectedValue: null,
      elapsedMs: Math.max(0, clock.now() - roundStartedAtRef.current),
    }),
    roundTimeMs,
    clock,
    `round:${state.sessionId ?? 'idle'}:${state.roundIndex}`,
  );
  // Display only: mirrors the timeout above (same activity, budget and reset
  // key), so the bar shows the true remaining budget after a resume.
  const countdownDeadlineMs = useWindowDeadline(
    state.phase === 'showGrid' && !state.paused && state.currentRound !== null && state.profile !== null,
    roundTimeMs,
    clock,
    `round:${state.sessionId ?? 'idle'}:${state.roundIndex}`,
  );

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
    const resolvedParams = ruleGridParamsFromProfile(state.profile);
    const challengeRating = sessionChallengeRating(
      difficulty,
      state.profile,
      state.stats.roundsCorrect,
      state.stats.roundsPlayed,
      state.stats.totalElapsedMs,
      state.stats.totalBudgetMs,
    );

    const raw = buildRuleGridRawResult({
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
    const normalized = normalizeRuleGridResult(raw, context);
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
      // The record's structured difficulty is authoritative for the shared
      // rating pipeline, so it must carry the final computed challenge rating
      // (SDK difficulty contract: adaptive starts at 0.5 and the game adjusts
      // it during play). The raw result keeps the same value for provenance.
      difficulty: { ...state.profile, challengeRating },
      normalized,
      xp,
      startedAtMs,
      completedAtMs,
      activeDurationMs,
    });
    dispatch({ type: 'persistence-started' });
    void persistRuleGridSession(record, persistSession).then((outcome) => {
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

  // ---- Session controls (mechanics live here; mechanics-free plumbing does not).
  const pauseSession = useCallback(() => {
    session.requestPause();
  }, [session]);

  const resumeSession = useCallback(() => {
    if (session.resumeIfPaused()) {
      if (pauseStartedAtRef.current !== null) {
        roundStartedAtRef.current += Math.max(0, clock.now() - pauseStartedAtRef.current);
        pauseStartedAtRef.current = null;
      }
      dispatch({ type: 'resume' });
    }
  }, [clock, session, dispatch]);

  const quitToLibrary = useCallback(() => {
    session.abandonIfActive();
    goBack();
  }, [session, goBack]);

  const roundKey = `${state.sessionId ?? ''}:${state.roundIndex}`;
  const [notesState, setNotesState] = useState<{
    roundKey: string;
    pencilMode: boolean;
    focusedCell: number | null;
    pencilMarks: Record<number, number[]>;
  }>({ roundKey: '', pencilMode: false, focusedCell: null, pencilMarks: {} });

  const activeNotes =
    notesState.roundKey === roundKey
      ? notesState
      : { roundKey, pencilMode: false, focusedCell: null, pencilMarks: {} };
  const { pencilMode, focusedCell, pencilMarks } = activeNotes;

  const setFocusedCell = useCallback(
    (cell: number) => {
      setNotesState((prev) =>
        prev.roundKey === roundKey
          ? { ...prev, focusedCell: cell }
          : { roundKey, pencilMode: false, focusedCell: cell, pencilMarks: {} },
      );
    },
    [roundKey],
  );

  const togglePencilMode = useCallback(() => {
    setNotesState((prev) =>
      prev.roundKey === roundKey
        ? { ...prev, pencilMode: !prev.pencilMode }
        : { roundKey, pencilMode: true, focusedCell: null, pencilMarks: {} },
    );
  }, [roundKey]);

  const handleSelectSymbol = useCallback(
    (value: number) => {
      const current = stateRef.current;
      if (current.phase !== 'showGrid' || current.paused || current.currentRound === null) {
        return;
      }
      if (pencilMode) {
        const target = focusedCell ?? current.currentRound.blankIndex;
        setNotesState((prev) => {
          const base =
            prev.roundKey === roundKey
              ? prev
              : { roundKey, pencilMode: true, focusedCell: null, pencilMarks: {} };
          const existing = base.pencilMarks[target] ?? [];
          const next = existing.includes(value)
            ? existing.filter((v) => v !== value)
            : [...existing, value].sort((a, b) => a - b);
          return {
            ...base,
            pencilMarks: { ...base.pencilMarks, [target]: next },
          };
        });
        liveAudioHaptics.haptic('light');
        return;
      }
      liveAudioHaptics.playSfx('memory-tile-correct');
      liveAudioHaptics.haptic('light');
      dispatch({
        type: 'answer',
        selectedValue: value,
        elapsedMs: clock.now() - roundStartedAtRef.current,
      });
    },
    [dispatch, clock, pencilMode, focusedCell, roundKey],
  );

  const handleStart = useCallback(() => {
    const current = stateRef.current;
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
          Round {state.roundIndex + 1}/{rounds}
        </ThemedText>
      }
      score={String(state.stats.score)}
      roundProgress={{ value: state.roundIndex + 1, total: rounds }}
      qaPanel={<QaPanel onForceWin={qaHooks.forceWin} onForceLose={qaHooks.forceLose} />}
      tutorialOpen={state.tutorialOpen}
      tutorial={
        <Tutorial onComplete={completeTutorial} onSkip={isDevBuild() ? skipTutorial : undefined} />
      }>
      {state.phase === 'showGrid' && state.currentRound !== null ? (
        <View style={styles.section} testID={testId(GAME_ID, 'show-grid')}>
          <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'rule-prompt')}>
            {rulePrompt}
          </ThemedText>
          {countdownDeadlineMs !== null ? (
            <Countdown
              key={`${state.sessionId}:${state.roundIndex}:${countdownDeadlineMs}`}
              deadlineMs={countdownDeadlineMs}
              windowMs={roundTimeMs}
              clock={clock}
              label="Time left"
              testID={testId(GAME_ID, 'countdown')}
            />
          ) : null}

          <Grid
            size={state.currentRound.size}
            square={state.currentRound.square}
            blankIndex={state.currentRound.blankIndex}
            blanks={state.currentRound.blanks}
            renderSymbol={renderSymbol}
            testIdCell={(i) => testId(GAME_ID, 'cell', String(i))}
            focusedIndex={focusedCell ?? state.currentRound.blankIndex}
            onFocusCell={setFocusedCell}
            pencilMarks={pencilMarks}
          />

          <View style={styles.toolbar}>
            <Pressable
              testID={testId(GAME_ID, 'pencil-toggle')}
              accessibilityRole="switch"
              accessibilityState={{ checked: pencilMode }}
              accessibilityLabel={`Pencil notes ${pencilMode ? 'on' : 'off'}`}
              onPress={togglePencilMode}
              style={[
                styles.pencilToggle,
                {
                  backgroundColor: pencilMode ? theme.logicSoft : theme.surface,
                  borderColor: pencilMode ? theme.logic : theme.border,
                },
              ]}>
              <ThemedText type="caption" themeColor={pencilMode ? 'accentText' : 'textSecondary'}>
                {pencilMode ? 'Pencil: ON' : 'Pencil: OFF'}
              </ThemedText>
            </Pressable>
          </View>

          <SymbolOptions
            options={state.currentRound.options}
            onSelect={handleSelectSymbol}
            renderSymbol={renderSymbol}
          />
        </View>
      ) : null}

      {state.phase === 'roundResult' && state.currentRound !== null ? (
        <View style={styles.section} testID={testId(GAME_ID, 'round-result')}>
          <ThemedText type="bodyLarge" themeColor="text" testID={testId(GAME_ID, 'rule-prompt')}>
            {rulePrompt}
          </ThemedText>

          <Grid
            size={state.currentRound.size}
            square={state.currentRound.square}
            blankIndex={state.currentRound.blankIndex}
            blanks={state.currentRound.blanks}
            renderSymbol={renderSymbol}
            testIdCell={(i) => testId(GAME_ID, 'cell', String(i))}
          />

          <View
            style={[
              styles.verdict,
              {
                backgroundColor:
                  state.roundOutcome === 'correct'
                    ? theme.successSoft
                    : state.roundOutcome === 'timeout'
                      ? theme.warningSoft
                      : theme.dangerSoft,
                borderColor:
                  state.roundOutcome === 'correct'
                    ? theme.success
                    : state.roundOutcome === 'timeout'
                      ? theme.warning
                      : theme.danger,
              },
            ]}
            testID={testId(GAME_ID, 'round-verdict')}>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor:
                    state.roundOutcome === 'correct'
                      ? theme.success
                      : state.roundOutcome === 'timeout'
                        ? theme.warning
                        : theme.danger,
                },
              ]}
              importantForAccessibility="no-hide-descendants"
              testID={testId(GAME_ID, 'round-verdict-glyph')}>
              <AppIcon name={state.roundOutcome === 'correct' ? 'check' : state.roundOutcome === 'timeout' ? 'time' : 'close'} color={state.roundOutcome === 'correct'
                      ? theme.successOn
                      : state.roundOutcome === 'timeout'
                        ? theme.warningOn
                        : theme.dangerOn} size={20} />
            </View>
            <ThemedText
              type="headline"
              themeColor={state.roundCorrect ? 'successText' : 'dangerText'}
              testID={testId(
                GAME_ID,
                state.roundCorrect ? 'round-correct' : state.roundOutcome === 'timeout' ? 'round-timeout' : 'round-wrong',
              )}>
              {state.roundCorrect ? 'Correct!' : state.roundOutcome === 'timeout' ? 'Time up!' : 'Not quite'}
            </ThemedText>

            <ThemedText type="small" themeColor="textSecondary">
              The missing symbol was
            </ThemedText>
            <ThemedText
              type="bodyLarge"
              testID={testId(GAME_ID, 'correct-symbol')}>
              {renderSymbol(state.currentRound.answer)}
            </ThemedText>

            <SymbolOptions
              options={state.currentRound.options}
              onSelect={handleSelectSymbol}
              renderSymbol={renderSymbol}
              visualFor={resultVisualFor}
              disabled
            />
          </View>

          <GameButton
            testID={testId(GAME_ID, 'next-round')}
            label={isLastRound ? 'See results' : 'Next round'}
            onPress={() => dispatch({ type: 'next-round' })}
          />
        </View>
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
              (state.stats.roundsPlayed > 0 ? state.stats.roundsCorrect / state.stats.roundsPlayed : 0) * 100,
            )}%`}
            testID={testId(GAME_ID, 'accuracy')}
          />
          <StatRow
            label="Rounds correct"
            value={`${state.stats.roundsCorrect}/${state.stats.roundsPlayed}`}
            testID={testId(GAME_ID, 'rounds-correct')}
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
  section: {
    gap: Spacing.three,
  },
  // Round verdict: soft verdict fill + verdict border + opaque glyph badge,
  // so the outcome reads on the dark grid without leaning on hue.
  verdict: {
    gap: Spacing.three,
    alignItems: 'center',
    borderRadius: Radii.large,
    borderWidth: 2,
    padding: Spacing.four,
  },
  // Opaque verdict badge: the icon/shape half of the verdict channel.
  badge: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  pencilToggle: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.oneHalf,
    borderRadius: Radii.pill,
    borderWidth: 1,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  finalScore: {
    alignItems: 'center',
    gap: Spacing.one,
  },
});
