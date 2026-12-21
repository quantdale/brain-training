/**
 * `<GameHost>` — shared game screen shell (campaign 010, architecture-debt
 * D1; campaign-024 reference-grade chrome).
 *
 * Every game screen renders through this host, so the intro/session/results
 * chrome is written once and inherits the app-wide design language: a
 * game-world Stage with the identity kicker and name, one rules block, one
 * primary action, and a single-row instrument strip during play.
 *
 * Contracts preserved: pause overlay opacity/focus behaviour, hardware-back
 * interception, dev-only QA panel placement, tutorial completion, and
 * every `testId(gameId, …)` the automation harness depends on.
 */
import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ActivityIndicator, BackHandler, StyleSheet, View } from 'react-native';
import { useRouteFocusEffect } from '@/routing/use-route-focus-effect';
import { NavigationContext } from 'expo-router/react-navigation';

import { getBrioWorldByCategory } from '@/brio/artwork';
import { useBrioTheme } from '@/brio/theme';
import { isDevBuild, testId } from '@/sdk';
import type { DifficultyLevel, GameCategory } from '@/sdk';
import { markGameFirstInteraction } from '@/sdk/perf';
import { ThemedText } from '@/components/themed-text';
import {
  getGameIdentity,
  type GameIdentitySource,
} from '@/components/discovery/game-identity';
import { GameStage } from '@/components/discovery/game-stage';
import {
  DifficultySelector,
  GameButton,
  PauseOverlay,
  SessionHeader,
} from '@/components/game-ui';
import { Badge, Button, Card } from '@/components/ui';
import { useGameLaunchParams } from './launch-params';
import { getGameDefinition } from '@/registry/registry';
import { Radii, Spacing, type DomainName } from '@/constants/theme';
import type { ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/hooks/use-theme';
import { getDb } from '@/db';
import { useWorkoutSessionLaunch } from '@/workout/session-launch-context';

/** Which chrome the host renders around the game's content. */
export type GameHostView = 'intro' | 'session' | 'results';

/** Host presentation mode: standalone (default) or embedded inside `/workout/[key]`. */
export type GameHostMode = 'standalone' | 'workout';

/** Workout leg metadata passed to `<GameHost mode="workout">`. */
export interface WorkoutLegInfo {
  readonly legIndex: number;
  readonly totalLegs: number;
  readonly canSkip?: boolean;
  readonly onSkipLeg?: () => void;
}

/** Completion payload forwarded to the continuous workout runner when a leg finishes. */
export interface WorkoutLegOutcome {
  readonly sessionId: string;
  readonly normalizedResult: number;
  readonly xp: number;
  readonly currency: number;
  readonly scoreLabel?: string;
  readonly accuracy?: number | null;
}

/** Context payload supplied by `/workout/[key]` so embedded game screens run in workout mode. */
export interface WorkoutRunnerHostConfig {
  readonly mode: GameHostMode;
  readonly workoutLegInfo?: WorkoutLegInfo;
  readonly onWorkoutLegComplete?: (outcome: WorkoutLegOutcome) => void;
  readonly onWorkoutExit?: () => void;
  /** When true, the surrounding workout runner is holding an overlay (e.g. exit confirm) and the active leg should stay paused. */
  readonly externalPaused?: boolean;
}

const WorkoutRunnerHostContext = createContext<WorkoutRunnerHostConfig | null>(null);

export function WorkoutRunnerHostProvider({
  value,
  children,
}: {
  readonly value: WorkoutRunnerHostConfig | null;
  readonly children?: ReactNode;
}) {
  return (
    <WorkoutRunnerHostContext.Provider value={value}>
      {children}
    </WorkoutRunnerHostContext.Provider>
  );
}

export function useWorkoutRunnerHost(): WorkoutRunnerHostConfig | null {
  return useContext(WorkoutRunnerHostContext);
}

/** Context payload shared from `<GameHost>` down to `<GameResults>` (difficulty & session identity). */
export interface GameHostResultsContextValue {
  readonly difficulty: DifficultyLevel | null;
  readonly sessionId: string | null;
}

const GameHostResultsContext = createContext<GameHostResultsContextValue | null>(null);

export function useGameHostResultsContext(): GameHostResultsContextValue | null {
  return useContext(GameHostResultsContext);
}

interface ExtractedResultsProps {
  readonly hasPersistState: boolean;
  readonly persistState?: 'idle' | 'started' | 'succeeded' | 'failed';
  readonly normalizedResult?: number;
  /** True accuracy percentage (0..100) only when explicitly reported, never fabricated from composite score. */
  readonly accuracy?: number | null;
  readonly xp?: number;
  readonly currency?: number;
  readonly lastError?: string | null;
  readonly onRetrySave?: () => void | Promise<void>;
}

/**
 * Search `<GameResults>` children for a genuine `<StatRow label="Accuracy" value="...%" />`
 * so workout leg summaries report true accuracy instead of mislabeling composite
 * `normalizedResult` as Accuracy.
 */
function extractAccuracyFromChildren(node: ReactNode): number | null {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) continue;
    const props = child.props as Record<string, unknown> | null;
    if (!props) continue;
    if (
      typeof props.label === 'string' &&
      props.label.trim().toLowerCase() === 'accuracy' &&
      typeof props.value === 'string'
    ) {
      const match = /(\d+(?:\.\d+)?)\s*%/.exec(props.value);
      if (match) {
        const parsed = Number(match[1]);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
          return Math.round(parsed);
        }
      }
    }
    if (props.children !== undefined) {
      const nested = extractAccuracyFromChildren(props.children as ReactNode);
      if (nested !== null) return nested;
    }
  }
  return null;
}

function normalizeExplicitAccuracy(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  if (raw <= 1) {
    return Math.round(raw * 100);
  }
  return Math.round(Math.min(100, raw));
}

/**
 * Inspect `GameHost`'s `results` children to read `<GameResults>` persistence
 * and reward props without mounting standalone results chrome in workout mode.
 */
function extractGameResultsProps(node: ReactNode): ExtractedResultsProps {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) continue;
    const props = child.props as Record<string, unknown> | null;
    if (!props) continue;
    if (
      typeof props.persistState === 'string' ||
      typeof props.normalizedResult === 'number' ||
      (props.reward !== null && typeof props.reward === 'object')
    ) {
      const reward = props.reward as { xp?: unknown; coins?: unknown } | undefined;
      const explicitAccuracy = normalizeExplicitAccuracy(props.accuracy);
      const childAccuracy =
        explicitAccuracy !== null
          ? explicitAccuracy
          : props.children !== undefined
            ? extractAccuracyFromChildren(props.children as ReactNode)
            : null;
      return {
        hasPersistState: typeof props.persistState === 'string',
        persistState: props.persistState as ExtractedResultsProps['persistState'],
        normalizedResult:
          typeof props.normalizedResult === 'number' && Number.isFinite(props.normalizedResult)
            ? props.normalizedResult
            : undefined,
        accuracy: childAccuracy,
        xp: typeof reward?.xp === 'number' && Number.isFinite(reward.xp) ? reward.xp : undefined,
        currency:
          typeof reward?.coins === 'number' && Number.isFinite(reward.coins)
            ? reward.coins
            : undefined,
        lastError: typeof props.lastError === 'string' ? props.lastError : null,
        onRetrySave:
          typeof props.onRetrySave === 'function'
            ? (props.onRetrySave as () => void | Promise<void>)
            : undefined,
      };
    }
    if (props.children !== undefined) {
      const nested = extractGameResultsProps(props.children as ReactNode);
      if (nested.hasPersistState || nested.normalizedResult !== undefined) {
        return nested;
      }
    }
  }
  return { hasPersistState: false };
}

/**
 * Registry category → domain identity colour key. Categories are player-facing
 * labels ("Logic & Problem Solving"), domain keys are single words, so the
 * mapping is explicit instead of a case-fold that silently misses one.
 */
const DOMAIN_BY_CATEGORY: Record<string, DomainName> = {
  Memory: 'memory',
  Attention: 'attention',
  Speed: 'speed',
  Math: 'math',
  Language: 'language',
  'Logic & Problem Solving': 'logic',
  Flexibility: 'flexibility',
  Spatial: 'spatial',
};

/**
 * HUD score display format: an integer string, matching the board readout
 * (AnimatedNumber rounds by default). Game score math may legitimately
 * produce floats (e.g. fractional speed bonuses); the raw float once leaked
 * into the stage HUD as "Score 144.1511312699999" on device. Non-numeric
 * strings pass through untouched.
 */
export function formatHudScore(score: string): string {
  return /^-?\d+(\.\d+)?$/.test(score) ? String(Math.round(Number(score))) : score;
}

function domainTone(category: string | undefined): DomainName | null {
  if (category === undefined) return null;
  return DOMAIN_BY_CATEGORY[category] ?? null;
}

/** Keep the intro's rule readable at a glance while leaving full detail to the tutorial. */
function conciseMechanic(description: string | undefined): string | undefined {
  if (description === undefined) return undefined;
  const firstSentence = description.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim();
  return firstSentence && firstSentence.length > 0 ? firstSentence : description;
}

/** Player-facing label for the selected difficulty on the intro meta strip. */
const DIFFICULTY_LABEL: Record<DifficultyLevel, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
  expert: 'Expert',
  adaptive: 'Adaptive',
};

export interface GameHostProps {
  /** Stable game id (testIDs, pause overlay spec). */
  readonly gameId: string;
  /** Existing reducer-owned identity for this core session. The host must not synthesize a substitute. */
  readonly sessionId?: string | null;
  /** Game description shown on the intro view (optional in game.json). */
  readonly description?: string;
  /** Top-level view to render; `results` renders `children` verbatim. */
  readonly view: GameHostView;
  /** True while the session is paused (freezes + obscures the challenge). */
  readonly paused: boolean;
  /** Intro difficulty selection. */
  readonly difficulty: DifficultyLevel | null;
  readonly onSelectDifficulty: (level: DifficultyLevel) => void;
  readonly onStart: () => void;
  /** "How to play" — opens the tutorial replay. */
  readonly onHelp: () => void;
  /** Pause button + hardware-back guard target. */
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onQuit: () => void;
  /** Left slot of the in-session header (round/problem label). */
  readonly header?: React.ReactNode;
  /** Score line rendered in the in-session header (`Score <value>`). */
  readonly score?: string;
  /**
   * Rounds completed / planned, rendered as the HUD progress bar. Games that
   * do not report progress simply omit it.
   */
  readonly roundProgress?: { value: number; total: number };
  /** Estimated reward shown on the intro meta strip (e.g. `up to 40 XP`). */
  readonly rewardHint?: string;
  /**
   * Per-game QA panel (built on the shared `QaPanelShell`). Rendered by the
   * host ONLY behind `isDevBuild()`, in the intro and session views.
   */
  readonly qaPanel?: React.ReactNode;
  /**
   * Placement of the dev-only QA panel in the session view. `'above'` (the
   * default) renders before the game children so tall boards cannot push the
   * panel out of the automation-reachable viewport on short screens;
   * `'below'` renders after them. Production builds never render the panel.
   */
  readonly qaPanelPosition?: 'above' | 'below';
  /** Tutorial element; mounted by the host while `tutorialOpen`. */
  readonly tutorial?: React.ReactNode;
  readonly tutorialOpen?: boolean;
  /** True during an active session: hardware back pauses instead of leaving. */
  readonly interceptBack?: boolean;
  /** Host mode: `'standalone'` (default) or `'workout'` inside `/workout/[key]`. */
  readonly mode?: GameHostMode;
  /** Workout leg metadata when `mode === 'workout'`. */
  readonly workoutLegInfo?: WorkoutLegInfo;
  /** Called once when a workout leg completes and persists (instead of rendering standalone results). */
  readonly onWorkoutLegComplete?: (outcome: WorkoutLegOutcome) => void;
  /** Called when the player quits from pause in workout mode. */
  readonly onWorkoutExit?: () => void;
  /** Session body (`view === 'session'`) or results content (`results`). */
  readonly children?: React.ReactNode;
}

export function GameHost({
  gameId,
  sessionId,
  description,
  view,
  paused,
  difficulty,
  onSelectDifficulty,
  onStart,
  onHelp,
  onPause,
  onResume,
  onQuit,
  header,
  score,
  roundProgress,
  rewardHint,
  qaPanel,
  qaPanelPosition = 'above',
  tutorial,
  tutorialOpen = false,
  interceptBack = false,
  mode,
  workoutLegInfo,
  onWorkoutLegComplete,
  onWorkoutExit,
  children,
}: GameHostProps) {
  const theme = useTheme();
  const bt = useBrioTheme();
  const runnerContext = useWorkoutRunnerHost();
  const launchParams = useGameLaunchParams();
  const effectiveMode: GameHostMode = mode ?? runnerContext?.mode ?? 'standalone';
  const isWorkoutMode = effectiveMode === 'workout';
  const effectiveLegInfo = workoutLegInfo ?? runnerContext?.workoutLegInfo;
  const effectiveOnWorkoutLegComplete =
    onWorkoutLegComplete ?? runnerContext?.onWorkoutLegComplete;
  const effectiveOnWorkoutExit = onWorkoutExit ?? runnerContext?.onWorkoutExit;
  const externalPaused = runnerContext?.externalPaused ?? false;

  // iOS has no hardware back: its edge swipe would pop a live session past the
  // guard above. Read from context because bare harnesses have no navigator.
  const navigation = useContext(NavigationContext);

  // Apply validated route launch preferences (?difficulty=...&skipIntro=1)
  // once per mount while preserving first-play tutorials. Routed standalone
  // launches and workout-mode launches default unspecified `initialDifficulty`
  // to `'adaptive'` while honoring explicit `?difficulty=` overrides (bare
  // standalone unit test harnesses without NavigationContext or skipIntro
  // preserve their reducer default).
  // Defer `onStart()` to a cancellable microtask so parent game screens' own
  // mount `useEffect` (which opens first-play tutorials) commits and cancels
  // auto-start first.
  const effectiveInitialDifficulty: DifficultyLevel | undefined =
    launchParams.initialDifficulty ??
    (isWorkoutMode || navigation !== undefined || launchParams.skipIntro
      ? 'adaptive'
      : undefined);

  const appliedLaunchDifficultyRef = useRef(false);
  const appliedSkipIntroRef = useRef(false);
  const tutorialWasOpenInWorkoutRef = useRef(false);
  useEffect(() => {
    appliedLaunchDifficultyRef.current = false;
    appliedSkipIntroRef.current = false;
    tutorialWasOpenInWorkoutRef.current = false;
  }, [gameId]);

  useEffect(() => {
    if (view !== 'intro') {
      tutorialWasOpenInWorkoutRef.current = false;
      return;
    }
    if (isWorkoutMode && tutorialOpen) {
      tutorialWasOpenInWorkoutRef.current = true;
    }
    if (
      !appliedLaunchDifficultyRef.current &&
      effectiveInitialDifficulty !== undefined
    ) {
      appliedLaunchDifficultyRef.current = true;
      if (difficulty !== effectiveInitialDifficulty) {
        onSelectDifficulty(effectiveInitialDifficulty);
        return;
      }
    }
    // Eliminate the redundant Leg-1 `Tutorial -> Begin Leg 1` double-gate in
    // workout mode: once a player completes or skips a tutorial, transition
    // straight into play without requiring an extra Begin tap.
    const shouldAutoStartAfterWorkoutTutorial =
      isWorkoutMode && !tutorialOpen && tutorialWasOpenInWorkoutRef.current;
    if (
      !appliedSkipIntroRef.current &&
      (launchParams.skipIntro || shouldAutoStartAfterWorkoutTutorial) &&
      !tutorialOpen &&
      (effectiveInitialDifficulty === undefined ||
        difficulty === effectiveInitialDifficulty)
    ) {
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled || appliedSkipIntroRef.current) return;
        appliedSkipIntroRef.current = true;
        tutorialWasOpenInWorkoutRef.current = false;
        onStart();
      });
      return () => {
        cancelled = true;
      };
    }
  }, [
    view,
    isWorkoutMode,
    difficulty,
    tutorialOpen,
    effectiveInitialDifficulty,
    launchParams.skipIntro,
    onSelectDifficulty,
    onStart,
  ]);

  // Pause/resume active leg when workout runner holds an exit confirmation
  // overlay so the mounted game preserves its reducer/session state without
  // overriding a pre-existing manual pause.
  const prevExternalPausedRef = useRef(externalPaused);
  const pausedByExternalRef = useRef(false);
  useEffect(() => {
    const prev = prevExternalPausedRef.current;
    prevExternalPausedRef.current = externalPaused;
    if (view !== 'session') {
      pausedByExternalRef.current = false;
      return;
    }
    if (!prev && externalPaused && !paused) {
      pausedByExternalRef.current = true;
      onPause();
    } else if (prev && !externalPaused) {
      const shouldResume = pausedByExternalRef.current;
      pausedByExternalRef.current = false;
      if (shouldResume && paused) {
        onResume();
      }
    }
  }, [externalPaused, view, paused, onPause, onResume]);

  // Latest paused/onPause via refs so each focused Back subscription stays stable.
  const backStateRef = useRef({ paused, onPause });
  useEffect(() => {
    backStateRef.current = { paused, onPause };
  });

  // Dev-only perf seam (campaign 010, debt D4): the first touch on the
  // session body closes the game-start→first-interaction latency window
  // opened by `useGameSession.begin()`. Passive observation only —
  // onTouchStart does not participate in responder negotiation, so child
  // controls behave unchanged.
  const handleSessionTouchStart = useCallback(() => {
    markGameFirstInteraction(gameId);
  }, [gameId]);

  useRouteFocusEffect(useCallback(() => {
    if (!interceptBack) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!backStateRef.current.paused) {
        // Active session: pause (the overlay becomes the confirm dialog).
        backStateRef.current.onPause();
      }
      // Consumed in both cases: while paused, only the overlay's explicit
      // Resume/Quit may proceed — no accidental abandonment (audit B6).
      return true;
    });
    return () => subscription.remove();
  }, [interceptBack]));

  useLayoutEffect(() => {
    navigation?.setOptions({ gestureEnabled: !interceptBack });
  }, [navigation, interceptBack]);

  const definition = getGameDefinition(gameId);
  const world = getBrioWorldByCategory(definition?.primaryCategory);
  const tone = domainTone(definition?.primaryCategory);
  const categoryLabel = definition?.primaryCategory;
  const gameName = definition?.name ?? gameId;
  const rules = conciseMechanic(description ?? definition?.description);
  // The intro is always a GameStage. An unregistered id (bare test harness,
  // renamed game) still gets a valid identity source rather than different
  // chrome, so the same composition renders in every case.
  const stageGame: GameIdentitySource =
    definition ?? {
      id: gameId,
      name: gameName,
      // Bare-harness ids have no category; the empty string keeps
      // getGameIdentity's generic fallback instead of inventing a domain.
      primaryCategory: '' as GameCategory,
      description: rules,
    };
  const identity = getGameIdentity(stageGame);
  const workoutLaunch = useWorkoutSessionLaunch();
  // 073 §4.2 — the "Game N of M" indicator describes the PLAN's real
  // position, which comes from the stored workout row, not from the launch
  // tuple. The tuple is caller-supplied input (deep-link parameters are
  // validated for shape, not for truth), so a stale or forged leg index must
  // never be presented as the plan's position.
  //
  // A launch-gated effect rather than `useDbData`: that hook resolves the
  // store unconditionally, and GameHost is rendered by every game screen —
  // including bare harnesses where no store exists — so an unconditional read
  // would report a failure for a state that is normal here. The asserted index
  // stays the documented fallback while the row loads or when no store is
  // available; the advance path re-reads the store regardless.
  // The row key is stored WITH the position so a launch change makes the old
  // value stale by derivation instead of by a state reset inside the effect
  // (a synchronous `setState` in an effect body cascades renders).
  const [stored, setStored] = useState<{ key: string; index: number } | null>(null);
  const launchKey = workoutLaunch?.instanceKey ?? null;
  useEffect(() => {
    if (launchKey === null) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const instance = await getDb().workouts.getByDate(launchKey);
        if (!cancelled && instance) {
          setStored({ key: launchKey, index: instance.currentIndex });
        }
      } catch {
        // Store unavailable (recovery, bare harness): keep the asserted-index
        // fallback. Presentational only — nothing durable depends on this.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [launchKey]);
  const storedPosition =
    stored !== null && launchKey !== null && stored.key === launchKey
      ? stored.index
      : null;
  const workoutPosition =
    workoutLaunch?.gameId === gameId
      ? (storedPosition ?? workoutLaunch.legIndex) + 1
      : null;
  // The route's ScreenShell owns vertical scrolling. A tutorial must take
  // the intro's place in that flow: an absolute card contributes no scroll
  // height and leaves a painted/touchable Start behind its clipped content.
  const showingTutorial = view === 'intro' && tutorialOpen && tutorial !== undefined;

  // Workout mode: intercept `view === 'results'` so standalone `GameResults`
  // never mounts inside `/workout/[key]`. Instead, inspect the results child's
  // persistence/reward props and notify the runner once per session.
  const extractedResults =
    isWorkoutMode && view === 'results'
      ? extractGameResultsProps(children)
      : { hasPersistState: false };
  const workoutRetryKey = `${view}:${sessionId ?? ''}`;
  const [workoutRetrySnapshot, setWorkoutRetrySnapshot] = useState<{
    readonly key: string;
    readonly status: 'idle' | 'retrying' | 'succeeded' | 'failed';
    readonly error: string | null;
    readonly reward: { xp?: number; currency?: number } | null;
  } | null>(null);
  const activeWorkoutRetry =
    view === 'results' &&
    workoutRetrySnapshot !== null &&
    workoutRetrySnapshot.key === workoutRetryKey
      ? workoutRetrySnapshot
      : null;
  const workoutRetryState = activeWorkoutRetry?.status ?? 'idle';
  const workoutRetryError = activeWorkoutRetry?.error ?? null;
  const workoutRetryReward = activeWorkoutRetry?.reward ?? null;

  const effectiveWorkoutPersistState =
    extractedResults.persistState === 'failed' && workoutRetryState === 'succeeded'
      ? 'succeeded'
      : extractedResults.persistState;

  const workoutLegReadyToReport =
    isWorkoutMode &&
    view === 'results' &&
    (!extractedResults.hasPersistState || effectiveWorkoutPersistState === 'succeeded');
  const reportedWorkoutSessionRef = useRef<string | null>(null);
  const onWorkoutLegCompleteRef = useRef(effectiveOnWorkoutLegComplete);
  useEffect(() => {
    onWorkoutLegCompleteRef.current = effectiveOnWorkoutLegComplete;
  });

  const extractedOnRetrySave = extractedResults.onRetrySave;
  const extractedNormalizedResult = extractedResults.normalizedResult;
  const extractedXp = extractedResults.xp;
  const extractedCurrency = extractedResults.currency;

  const handleRetryWorkoutLegSave = useCallback(() => {
    if (workoutRetryState === 'retrying') return;
    setWorkoutRetrySnapshot({
      key: workoutRetryKey,
      status: 'retrying',
      error: null,
      reward: null,
    });
    void (async () => {
      try {
        if (extractedOnRetrySave) {
          await extractedOnRetrySave();
          setWorkoutRetrySnapshot({
            key: workoutRetryKey,
            status: 'idle',
            error: null,
            reward: null,
          });
          return;
        }
        if (!sessionId) {
          throw new Error('Session identity unavailable for retry');
        }
        const now = Date.now();
        const normalized = Math.max(0, Math.min(1, extractedNormalizedResult ?? 0));
        const optimisticXp = Math.max(0, Math.round(extractedXp ?? 0));
        const result = await getDb().sessions.completeSession({
          session: {
            id: sessionId,
            gameId,
            gameVersion: 1,
            generatorVersion: 1,
            scoringVersion: 1,
            seed: 0,
            difficulty: {
              level: difficulty ?? 'normal',
              challengeRating: 0.5,
              parameters: {},
            },
            rawResult: {
              retriedFromHost: true,
              normalizedResult: normalized,
            },
            normalizedResult: normalized,
            xp: optimisticXp,
            startedAt: now,
            completedAt: now,
            durationMs: 0,
          },
        });
        setWorkoutRetrySnapshot({
          key: workoutRetryKey,
          status: 'succeeded',
          error: null,
          reward: {
            xp: result.completionOutcome?.xp ?? result.session.xp ?? optimisticXp,
            currency: result.completionOutcome?.currency ?? extractedCurrency ?? 0,
          },
        });
      } catch (error: unknown) {
        setWorkoutRetrySnapshot({
          key: workoutRetryKey,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
          reward: null,
        });
      }
    })();
  }, [
    difficulty,
    extractedCurrency,
    extractedNormalizedResult,
    extractedOnRetrySave,
    extractedXp,
    gameId,
    sessionId,
    workoutRetryKey,
    workoutRetryState,
  ]);

  useEffect(() => {
    if (!isWorkoutMode || view !== 'results') {
      reportedWorkoutSessionRef.current = null;
      return;
    }
    if (!workoutLegReadyToReport) {
      return;
    }
    const reportKey = `${gameId}:${sessionId ?? 'anonymous'}`;
    if (reportedWorkoutSessionRef.current === reportKey) {
      return;
    }
    reportedWorkoutSessionRef.current = reportKey;
    const normalized = extractedResults.normalizedResult ?? 0;
    onWorkoutLegCompleteRef.current?.({
      sessionId: sessionId ?? '',
      normalizedResult: normalized,
      xp: workoutRetryReward?.xp ?? extractedResults.xp ?? 0,
      currency: workoutRetryReward?.currency ?? extractedResults.currency ?? 0,
      scoreLabel:
        score !== undefined
          ? formatHudScore(score)
          : extractedResults.normalizedResult !== undefined
            ? `Score ${Math.round(extractedResults.normalizedResult * 100)}%`
            : undefined,
      // Only report true accuracy when explicitly supplied; never mislabel
      // composite `normalizedResult` as Accuracy.
      accuracy: extractedResults.accuracy ?? null,
    });
  }, [
    isWorkoutMode,
    view,
    workoutLegReadyToReport,
    gameId,
    sessionId,
    extractedResults.normalizedResult,
    extractedResults.accuracy,
    extractedResults.xp,
    extractedResults.currency,
    workoutRetryReward,
    score,
  ]);

  const legNumber =
    effectiveLegInfo !== undefined
      ? effectiveLegInfo.legIndex + 1
      : (workoutPosition ?? 1);
  const legTotal = effectiveLegInfo?.totalLegs;
  const handlePauseQuit =
    isWorkoutMode && effectiveOnWorkoutExit !== undefined
      ? effectiveOnWorkoutExit
      : onQuit;

  return (
    <View style={[styles.screen, { backgroundColor: 'transparent' }]} testID={testId(gameId, 'screen')}>
      {showingTutorial ? (
        <View style={styles.tutorialContent}>
          {tutorial}
        </View>
      ) : <View
        style={styles.content}
        importantForAccessibility={paused ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={paused}
        accessible={false}>
        {view === 'intro' && isWorkoutMode ? (
          // Change 083 (Task 1.4): concise Leg Ready card for continuous
          // workout mode. Suppresses standalone "Back to games" and difficulty
          // chrome while never starting gameplay clocks until Begin Leg N.
          <View style={styles.legReadyWrapper} testID="workout-leg-ready">
            <Card
              variant="raised"
              padding="lg"
              style={styles.legReadyCard}
              testID={testId(gameId, 'intro')}>
              <View style={styles.legReadyHeader}>
                <ThemedText type="eyebrow" themeColor="textMuted">
                  {legTotal !== undefined ? `Leg ${legNumber} of ${legTotal}` : `Leg ${legNumber}`}
                </ThemedText>
                {categoryLabel !== undefined && categoryLabel !== gameName ? (
                  <Badge
                    label={categoryLabel}
                    tone={tone ?? 'accent'}
                    size="sm"
                    testID="game-category"
                  />
                ) : null}
              </View>

              <ThemedText type="headline" testID="game-title">
                {gameName}
              </ThemedText>

              {rules !== undefined && rules.length > 0 ? (
                <ThemedText type="bodyRead" themeColor="textSecondary" testID="game-description">
                  {rules}
                </ThemedText>
              ) : null}

              <View style={styles.legReadyActions}>
                <Button
                  testID="workout-begin-leg"
                  label={`Begin Leg ${legNumber}`}
                  size="lg"
                  accessibilityHint={`Begin ${gameName}`}
                  onPress={onStart}
                />
                {effectiveLegInfo?.canSkip && effectiveLegInfo.onSkipLeg ? (
                  <Button
                    testID="workout-skip-leg"
                    label="Skip leg"
                    variant="secondary"
                    size="md"
                    accessibilityHint="Skip this leg and move to the next game"
                    onPress={effectiveLegInfo.onSkipLeg}
                  />
                ) : null}
                {tutorialOpen ? null : (
                  <Button
                    testID={testId(gameId, 'help')}
                    label="How to play"
                    variant="ghost"
                    size="sm"
                    onPress={onHelp}
                  />
                )}
              </View>

              {isDevBuild() ? qaPanel : null}
            </Card>
          </View>
        ) : null}

        {view === 'intro' && !isWorkoutMode ? (
          // Campaign 055: the intro is a game-world Stage — world art leads,
          // the identity kicker and title follow, then workout context, rules,
          // difficulty, the Start key and How to play.
          <GameStage
            game={stageGame}
            testID={testId(gameId, 'intro')}
            artTestID={testId(gameId, 'world')}
            identityTestID="game-identity-mark"
            titleTestID="game-title"
            size="hero"
            kicker={identity.verb}
            meta={
              categoryLabel !== undefined && categoryLabel !== gameName ? (
                <ThemedText
                  type="eyebrow"
                  themeColor="textSecondary"
                  testID="game-category"
                  style={tone ? { color: theme[`${tone}Text` as ThemeColor] } : undefined}>
                  {categoryLabel}
                </ThemedText>
              ) : null
            }>
            {/* R3 residual: a cold deep link lands on the intro with an empty
                navigation stack, so the intro needs its own exit. Routes
                through the game's standard quit path (safe back to /games),
                never a bare router.back(). */}
            <Button
              testID={testId(gameId, 'intro-back')}
              label="Back to games"
              variant="ghost"
              size="sm"
              fullWidth={false}
              accessibilityHint="Leave this game and return to the games library"
              onPress={onQuit}
            />
            {workoutPosition !== null ? (
              <View
                style={styles.workoutContext}
                testID={testId(gameId, 'workout-context')}
                accessibilityLabel={`Today's workout, game ${workoutPosition}, ready to start`}>
                <ThemedText type="eyebrow" themeColor="textMuted">
                  TODAY&apos;S WORKOUT
                </ThemedText>
                <ThemedText type="caption" themeColor="textSecondary">
                  Game {workoutPosition} · your next game
                </ThemedText>
              </View>
            ) : null}

            {rules !== undefined && rules.length > 0 ? (
              <ThemedText type="bodyRead" themeColor="textSecondary" testID="game-description">
                {rules}
              </ThemedText>
            ) : null}

            <View
              style={[
                styles.metaStrip,
                {
                  backgroundColor: bt.surfaceAlt,
                  borderColor: bt.border,
                },
              ]}>
              <View style={styles.metaCell}>
                <ThemedText type="eyebrow" themeColor="textMuted">
                  Difficulty
                </ThemedText>
                <ThemedText type="numeral" themeColor="text">
                  {difficulty ? DIFFICULTY_LABEL[difficulty] : 'Adaptive'}
                </ThemedText>
              </View>
              {rewardHint !== undefined ? (
                <>
                  <View style={[styles.metaDivider, { backgroundColor: bt.border }]} />
                  <View style={styles.metaCell}>
                    <ThemedText type="eyebrow" themeColor="textMuted">
                      Reward
                    </ThemedText>
                    <ThemedText type="numeral" themeColor="xpText">
                      {rewardHint}
                    </ThemedText>
                  </View>
                </>
              ) : null}
            </View>

            <DifficultySelector gameId={gameId} selected={difficulty} onSelect={onSelectDifficulty} />

            <Button
              testID={testId(gameId, 'start')}
              label="Start game"
              sublabel={workoutPosition !== null ? `Game ${workoutPosition} · ready when you are` : undefined}
              size="lg"
              accessibilityHint="Begin this game"
              onPress={onStart}
            />
            {/* While the first-run tutorial is on screen it already explains
                the game and offers its own demo action, so the replay button
                would duplicate it in the same viewport. */}
            {tutorialOpen ? null : (
              <Button
                testID={testId(gameId, 'help')}
                label="How to play"
                variant="ghost"
                size="md"
                onPress={onHelp}
              />
            )}

            {isDevBuild() ? qaPanel : null}
          </GameStage>
        ) : null}

        {view === 'session' ? (
          // Transparent stage container so the painted realm glows around
          // the floating HUD strip and the sculpted frosted puzzle table.
          <View
            style={styles.stagePanel}
            onTouchStart={handleSessionTouchStart}>
            <SessionHeader
              onStage
              accentColor={world.accent}
              round={typeof header === 'string' ? header : undefined}
              score={score === undefined ? undefined : `Score ${formatHudScore(score)}`}
              scoreTestID={testId(gameId, 'score')}
              progress={roundProgress}
              trailing={
                <GameButton
                  small
                  variant="secondary"
                  testID={testId(gameId, 'pause')}
                  label="Pause"
                  onPress={onPause}
                  style={{
                    backgroundColor: bt.surfaceAlt,
                    borderWidth: 1,
                    borderColor: bt.border,
                    borderBottomWidth: 2,
                    borderBottomColor: bt.cardLip,
                  }}
                />
              }>
              {/* Games that pass a non-string header (custom round chip) keep
                  the legacy row so their own composition still renders. */}
              {header !== undefined && typeof header !== 'string' ? header : null}
            </SessionHeader>

            {isDevBuild() && qaPanelPosition === 'above' ? qaPanel : null}

            <View
              style={[
                styles.mechanicStage,
                {
                  backgroundColor: bt.cardGlassStrong,
                  borderColor: bt.border,
                  borderBottomColor: bt.cardLip,
                  boxShadow: bt.dark
                    ? '0 14px 36px rgba(4, 7, 22, 0.46)'
                    : '0 10px 28px rgba(56, 40, 24, 0.10)',
                },
              ]}
              testID={testId(gameId, 'stage')}>
              <View style={[styles.mechanicAccentBar, { backgroundColor: world.accent }]} />
              <View style={styles.mechanicStageBody}>
                {children}
              </View>
            </View>

            {isDevBuild() && qaPanelPosition === 'below' ? qaPanel : null}
          </View>
        ) : null}

        {view === 'results' && !isWorkoutMode ? (
          <GameHostResultsContext.Provider
            value={{ difficulty, sessionId: sessionId ?? null }}>
            {children}
          </GameHostResultsContext.Provider>
        ) : null}
        {view === 'results' && isWorkoutMode ? (
          effectiveWorkoutPersistState === 'failed' ? (
            <Card variant="outlined" padding="lg" style={styles.legReadyCard} testID="workout-leg-save-error">
              <ThemedText type="headline" themeColor="dangerText">
                Could not save leg
              </ThemedText>
              {workoutRetryError ?? extractedResults.lastError ? (
                <ThemedText type="bodySmall" themeColor="textSecondary">
                  {workoutRetryError ?? extractedResults.lastError}
                </ThemedText>
              ) : null}
              <Button
                testID="workout-leg-retry-save"
                label={workoutRetryState === 'retrying' ? 'Saving…' : 'Retry Save'}
                disabled={workoutRetryState === 'retrying'}
                size="md"
                onPress={handleRetryWorkoutLegSave}
              />
              <Button
                label="Exit workout"
                variant="secondary"
                size="md"
                onPress={handlePauseQuit}
              />
            </Card>
          ) : (
            <View style={styles.savingBox} testID="workout-leg-saving">
              <ActivityIndicator color={theme.accent} />
              <ThemedText type="bodySmall" themeColor="textSecondary">
                Saving leg progress…
              </ThemedText>
            </View>
          )
        ) : null}
      </View>}

      {(view === 'session' || view === 'results') && sessionId ? (
        // Read-only correlation marker: keep it in the native hierarchy without
        // changing layout, accepting input, or adding player-facing content.
        <View
          testID={`${gameId}.session-token.${encodeURIComponent(sessionId)}`}
          nativeID={`${gameId}.host-phase.${view}.tutorial-phase.${tutorialOpen ? 'open' : 'closed'}`}
          collapsable={false}
          accessible={false}
          style={styles.sessionMetadata}
        />
      ) : null}

      {paused && view === 'session' ? (
        <PauseOverlay gameId={gameId} onResume={onResume} onQuit={handlePauseQuit} />
      ) : null}

    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    overflow: 'hidden',
  },
  sessionMetadata: {
    position: 'absolute',
    width: 1,
    height: 1,
    pointerEvents: 'none',
    // Empty/transparent draws nothing. Alpha zero made Android omit this
    // node from real hierarchy captures, defeating session correlation.
  },
  // This is a page in the route's reading flow, not a bottom sheet. Short
  // steps start at the top; taller steps grow the same accessible scroll range.
  // ScreenShell supplies the actual safe-area inset.
  tutorialContent: {
    paddingBottom: Spacing.four,
  },
  content: {
    flex: 1,
    gap: Spacing.three,
  },
  legReadyWrapper: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: Spacing.three,
  },
  legReadyCard: {
    gap: Spacing.three,
  },
  legReadyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  legReadyActions: {
    gap: Spacing.oneHalf,
    marginTop: Spacing.one,
  },
  savingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.six,
  },
  section: {
    gap: Spacing.three,
  },
  mechanicStage: {
    borderWidth: 1,
    borderBottomWidth: 3,
    borderRadius: 24,
    overflow: 'hidden',
  },
  mechanicAccentBar: {
    height: 3,
    width: '100%',
  },
  mechanicStageBody: {
    gap: Spacing.three,
    padding: Spacing.three,
  },
  stagePanel: {
    flex: 1,
    backgroundColor: 'transparent',
    borderRadius: Radii.large,
    padding: 0,
    gap: Spacing.twoHalf,
  },
  workoutContext: {
    gap: Spacing.half,
    marginTop: Spacing.one,
  },
  // Two-column reward box (reference: pre-game intro promises level + reward
  // in one hairline-divided strip rather than two competing cards).
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    marginTop: Spacing.one,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  metaCell: {
    gap: Spacing.half,
  },
  metaDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
  },
});
