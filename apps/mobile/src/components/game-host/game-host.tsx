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

export type GameHostView = 'intro' | 'session' | 'results';

export type GameHostMode = 'standalone' | 'workout';

export interface WorkoutLegInfo {
  readonly legIndex: number;
  readonly totalLegs: number;
  readonly canSkip?: boolean;
  readonly onSkipLeg?: () => void;
}

export interface WorkoutLegOutcome {
  readonly sessionId: string;
  readonly normalizedResult: number;
  readonly xp: number;
  readonly currency: number;
  readonly scoreLabel?: string;
  readonly accuracy?: number | null;
}

export interface WorkoutRunnerHostConfig {
  readonly mode: GameHostMode;
  readonly workoutLegInfo?: WorkoutLegInfo;
  readonly onWorkoutLegComplete?: (outcome: WorkoutLegOutcome) => void;
  readonly onWorkoutExit?: () => void;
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
  readonly accuracy?: number | null;
  readonly xp?: number;
  readonly currency?: number;
  readonly lastError?: string | null;
  readonly onRetrySave?: () => void | Promise<void>;
}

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

export function formatHudScore(score: string): string {
  return /^-?\d+(\.\d+)?$/.test(score) ? String(Math.round(Number(score))) : score;
}

function domainTone(category: string | undefined): DomainName | null {
  if (category === undefined) return null;
  return DOMAIN_BY_CATEGORY[category] ?? null;
}

function conciseMechanic(description: string | undefined): string | undefined {
  if (description === undefined) return undefined;
  const firstSentence = description.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim();
  return firstSentence && firstSentence.length > 0 ? firstSentence : description;
}

const DIFFICULTY_LABEL: Record<DifficultyLevel, string> = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
  expert: 'Expert',
  adaptive: 'Adaptive',
};

export interface GameHostProps {
  readonly gameId: string;
  readonly sessionId?: string | null;
  readonly description?: string;
  readonly view: GameHostView;
  readonly paused: boolean;
  readonly difficulty: DifficultyLevel | null;
  readonly onSelectDifficulty: (level: DifficultyLevel) => void;
  readonly onStart: () => void;
  readonly onHelp: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onQuit: () => void;
  readonly header?: React.ReactNode;
  readonly score?: string;
  readonly roundProgress?: { value: number; total: number };
  readonly rewardHint?: string;
  readonly qaPanel?: React.ReactNode;
  readonly qaPanelPosition?: 'above' | 'below';
  readonly tutorial?: React.ReactNode;
  readonly tutorialOpen?: boolean;
  readonly interceptBack?: boolean;
  readonly mode?: GameHostMode;
  readonly workoutLegInfo?: WorkoutLegInfo;
  readonly onWorkoutLegComplete?: (outcome: WorkoutLegOutcome) => void;
  readonly onWorkoutExit?: () => void;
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

  // SAFETY: Disable iOS edge-swipe gesture during active sessions so players cannot pop past the pause guard; read NavigationContext defensively for bare test harnesses.
  const navigation = useContext(NavigationContext);

  // INVARIANT: Defer skipIntro auto-start to a cancellable microtask so parent first-play tutorial mount effects commit and cancel auto-start first.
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

  const backStateRef = useRef({ paused, onPause });
  useEffect(() => {
    backStateRef.current = { paused, onPause };
  });

  const handleSessionTouchStart = useCallback(() => {
    markGameFirstInteraction(gameId);
  }, [gameId]);

  useRouteFocusEffect(useCallback(() => {
    if (!interceptBack) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!backStateRef.current.paused) {
        backStateRef.current.onPause();
      }
      // SAFETY: Consume hardware back while active or paused so only explicit Resume/Quit can leave a session.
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
  const stageGame: GameIdentitySource =
    definition ?? {
      id: gameId,
      name: gameName,
      primaryCategory: '' as GameCategory,
      description: rules,
    };
  const identity = getGameIdentity(stageGame);
  const workoutLaunch = useWorkoutSessionLaunch();
  // SAFETY: Derive "Game N of M" from the stored workout row rather than caller-supplied route params; store rowKey with position so stale values expire by derivation without setState-in-effect.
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
  const showingTutorial = view === 'intro' && tutorialOpen && tutorial !== undefined;

  // INVARIANT: Intercept results in workout mode so standalone GameResults never mounts inside /workout/[key], and never mislabel composite normalizedResult as true Accuracy.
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
    // INVARIANT: Avoid opacity: 0 on the 1x1 session correlation marker because Android omits alpha-zero nodes from hierarchy captures.
  },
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
