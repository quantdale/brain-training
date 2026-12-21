/**
 * Continuous Workout Runner — `/workout/[key]` (Change 083 / Task 1.4).
 *
 * Single-route owner for both Daily and Focus workouts. Replaces unbounded
 * per-leg `/game/[id]` stack pushes with:
 *   - Persistent `WorkoutStepper` header (`[Pause/Exit]` + N segments + `Leg X / N`)
 *   - Active leg mounted via `<ErrorBoundary key={...}>` inside `GameHost mode="workout"`
 *   - Concise Leg Ready card & first-play interactive tutorial gate
 *   - Sleek inline `LegCompleteBeat` between legs 1..N-1
 *   - Unified `WorkoutCompletionCard` after the final leg (or when reopening a
 *     completed workout), returning cleanly to Today via `finishWorkout()`.
 */
import { useLocalSearchParams } from 'expo-router';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getBrioWorldByCategory } from '@/brio/artwork';
import { BrioScreen } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';

import { ErrorBoundary } from '@/components/error-boundary';
import {
  WorkoutRunnerHostProvider,
  type WorkoutLegOutcome,
  type WorkoutRunnerHostConfig,
} from '@/components/game-host/game-host';
import {
  GameLaunchParamsProvider,
  type GameLaunchParams,
} from '@/components/game-host/launch-params';
import { GameNotReady } from '@/components/game-not-ready';
import { ThemedText } from '@/components/themed-text';
import { Button, Card } from '@/components/ui';
import {
  LegCompleteBeat,
  WorkoutCompletionCard,
  WorkoutStepper,
  type WorkoutCompletionDomainInfo,
  type WorkoutStepperSegment,
} from '@/components/workout';
import { Spacing, type DomainName } from '@/constants/theme';
import { getDb, type WorkoutInstance } from '@/db';
import { usePersistentTutorialStore } from '@/hooks/use-persistent-tutorial-store';
import { useTheme } from '@/hooks/use-theme';
import {
  getAllGameDefinitions,
  getGameDefinition,
  getValidatedGameModule,
  resolveGameMetadata,
} from '@/registry/registry';
import { gameScreenLoaders } from '@/registry/registry.generated';
import { finishWorkout } from '@/routing/finish-workout';
import {
  isDifficultyLevel,
  type DifficultyLevel,
  type GameScreenProps,
} from '@/sdk';
import {
  effectiveCurrent,
  readCoveredDates,
  reconstructStreak,
} from '@/streaks';
import { emitWorkoutChanged } from '@/workout/events';
import {
  GOLDEN_TRIO_GAME_IDS,
  GOLDEN_TRIO_WELCOME_PILL,
  isGoldenTrioGameIds,
  shouldUseGoldenTrio,
} from '@/workout/golden-trio';
import { eligibleGameIds } from '@/workout/reconcile';
import { advanceWorkoutForSession } from '@/workout/session-advance';
import { WorkoutSessionLaunchProvider } from '@/workout/session-launch-context';
import type { WorkoutSessionProvenance } from '@/workout/session-provenance';
import { canSkipLeg } from '@/workout/skip';
import {
  buildWorkoutSummary,
  type WorkoutCompletionSummary,
  type WorkoutSessionRef,
} from '@/workout/summary';
import { localDateString } from '@/workout/today';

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

function resolveMetadata(gameId: string) {
  return typeof resolveGameMetadata === 'function'
    ? resolveGameMetadata(gameId)
    : getGameDefinition(gameId);
}

function resolveDomainInfo(gameId: string): WorkoutCompletionDomainInfo | null {
  const meta = resolveMetadata(gameId);
  if (!meta?.primaryCategory) return null;
  return {
    label: meta.primaryCategory,
    tone: DOMAIN_BY_CATEGORY[meta.primaryCategory],
  };
}

function resolveGameName(gameId: string): string | null {
  return resolveMetadata(gameId)?.name ?? null;
}

const lazyComponentCache = new Map<string, ComponentType<GameScreenProps>>();

function getLazyGameComponent(
  gameId: string,
): ComponentType<GameScreenProps> | undefined {
  if (lazyComponentCache.has(gameId)) {
    return lazyComponentCache.get(gameId);
  }
  const loader = gameScreenLoaders[gameId];
  if (loader === undefined) {
    return undefined;
  }
  const LazyComponent = lazy(async () => {
    try {
      const moduleSurface = await getValidatedGameModule(gameId);
      return { default: moduleSurface.default as ComponentType<GameScreenProps> };
    } catch (error) {
      if (lazyComponentCache.get(gameId) === LazyComponent) {
        lazyComponentCache.delete(gameId);
      }
      throw error;
    }
  });
  lazyComponentCache.set(gameId, LazyComponent);
  return LazyComponent;
}

const BARE_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PACK_GAMES = 12;
let nextPackRunNonce = 0;

function decodeWorkoutKey(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

function parsePackGameIds(raw: string | string[] | undefined): string[] {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return [];
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of decoded.split(',')) {
    const id = part.trim();
    if (id.length === 0 || seen.has(id)) continue;
    if (gameScreenLoaders[id] === undefined && getGameDefinition(id) === undefined) {
      continue;
    }
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_PACK_GAMES) break;
  }
  return result;
}

function parsePackTitle(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  try {
    const decoded = decodeURIComponent(trimmed).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return trimmed;
  }
}

function hasAllGoldenTrioLoaders(): boolean {
  return GOLDEN_TRIO_GAME_IDS.every((id) => gameScreenLoaders[id] !== undefined);
}

interface CompletedLegRecord {
  readonly legIndex: number;
  readonly gameId: string;
  readonly outcome: WorkoutLegOutcome;
  readonly completedAt: number;
}

interface PendingBeat {
  readonly completedLegIndex: number;
  readonly completedGameId: string;
  readonly outcome: WorkoutLegOutcome;
  readonly nextGameId: string;
  readonly nextLegIndex: number;
}

type RunnerPhase = 'loading' | 'not-found' | 'error' | 'active-leg' | 'leg-beat' | 'summary';

function buildFallbackSummary(
  instance: WorkoutInstance,
  records: readonly CompletedLegRecord[],
): WorkoutCompletionSummary {
  const sessionRefs: WorkoutSessionRef[] = records.map((rec) => ({
    gameId: rec.gameId,
    normalizedResult: rec.outcome.normalizedResult,
    xp: rec.outcome.xp,
    durationMs: 0,
    completedAt: rec.completedAt,
    workoutProvenance: {
      instanceKey: instance.date,
      legIndex: rec.legIndex,
      gameId: rec.gameId,
    },
  }));
  return buildWorkoutSummary(instance, sessionRefs);
}

export default function ContinuousWorkoutScreen() {
  const theme = useTheme();
  const bt = useBrioTheme();
  const {
    key: rawKey,
    games: rawGames,
    title: rawTitle,
    difficulty: rawDifficulty,
  } = useLocalSearchParams<{
    key?: string | string[];
    games?: string | string[];
    title?: string | string[];
    difficulty?: string | string[];
  }>();
  const instanceKey = useMemo(() => decodeWorkoutKey(rawKey), [rawKey]);
  const hasGamesParam = rawGames !== undefined;
  const packGameIds = useMemo(() => parsePackGameIds(rawGames), [rawGames]);
  const packTitle = useMemo(() => parsePackTitle(rawTitle), [rawTitle]);
  const isQuestPack = hasGamesParam && packGameIds.length > 0;
  const legDifficulty = useMemo<DifficultyLevel>(() => {
    const value = Array.isArray(rawDifficulty) ? rawDifficulty[0] : rawDifficulty;
    return isDifficultyLevel(value) ? value : 'adaptive';
  }, [rawDifficulty]);

  const [phase, setPhase] = useState<RunnerPhase>(() =>
    instanceKey === null && !isQuestPack ? 'not-found' : 'loading',
  );
  const [instance, setInstance] = useState<WorkoutInstance | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isGoldenTrio, setIsGoldenTrio] = useState(false);
  const [streakDays, setStreakDays] = useState<number | null>(null);
  const [packRunId, setPackRunId] = useState(0);

  const [completedLegs, setCompletedLegs] = useState<CompletedLegRecord[]>([]);
  const [pendingBeat, setPendingBeat] = useState<PendingBeat | null>(null);
  const [summary, setSummary] = useState<WorkoutCompletionSummary | null>(null);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // True only when advancing from `LegCompleteBeat` ("Continue →") so Legs 2..N
  // enter gameplay directly without a redundant "Begin Leg N" double-tap while
  // initial entry/resume from Home keeps a safe non-running ready card.
  const [autoStartLeg, setAutoStartLeg] = useState(false);

  const completedLegsRef = useRef<CompletedLegRecord[]>(completedLegs);
  useEffect(() => {
    completedLegsRef.current = completedLegs;
  }, [completedLegs]);

  // Lifecycle & async-operation coordination refs:
  // - `mountedRef` prevents post-unmount state updates from delayed DB writes.
  // - `opEpochRef` invalidates in-flight async continuations upon reload or exit.
  // - `skippingRef` / `completingLegRef` enforce synchronous mutual exclusion
  //   between `handleSkipLeg`, `handleContinueNextLeg`, and `handleLegComplete`
  //   even across rapid same-tick taps before React commits state updates.
  // - `pendingBeatRef` avoids stale `pendingBeat` closures after async awaits.
  const mountedRef = useRef(true);
  const opEpochRef = useRef(0);
  const skippingRef = useRef(false);
  const completingLegRef = useRef(false);
  const pendingBeatRef = useRef<PendingBeat | null>(pendingBeat);
  useEffect(() => {
    pendingBeatRef.current = pendingBeat;
  }, [pendingBeat]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      opEpochRef.current += 1;
    };
  }, []);

  const loadLiveStreakDays = useCallback(
    async (hadInSessionCompletion: boolean): Promise<number | null> => {
      try {
        const db = getDb();
        if (typeof db.sessions?.getDistinctActivityDates !== 'function') {
          return null;
        }
        const now = new Date();
        const todayKey = localDateString(now);
        const [activityDates, profile] = await Promise.all([
          db.sessions.getDistinctActivityDates(now.getTime()),
          typeof db.profile?.get === 'function'
            ? db.profile.get().catch(() => null)
            : Promise.resolve(null),
        ]);
        const settings = (profile?.settings ?? {}) as Record<string, unknown>;
        const covered = readCoveredDates(settings);
        const dates =
          hadInSessionCompletion && !activityDates.includes(todayKey)
            ? [...activityDates, todayKey]
            : activityDates;
        const state = reconstructStreak(dates, todayKey, covered);
        const current = effectiveCurrent(state, todayKey);
        return current > 0 ? current : null;
      } catch {
        return null;
      }
    },
    [],
  );

  const loadSummaryFor = useCallback(
    async (
      targetInstance: WorkoutInstance,
      inSessionRecords: readonly CompletedLegRecord[],
    ): Promise<WorkoutCompletionSummary> => {
      if (isQuestPack) {
        return buildFallbackSummary(targetInstance, inSessionRecords);
      }
      try {
        const dbSummary = await getDb().workouts.getWorkoutSummary(targetInstance.date);
        if (dbSummary) {
          return dbSummary;
        }
      } catch {
        // Fallback to pure in-session summary below when DB summary is unavailable.
      }
      return buildFallbackSummary(targetInstance, inSessionRecords);
    },
    [isQuestPack],
  );

  useEffect(() => {
    let cancelled = false;
    opEpochRef.current += 1;
    skippingRef.current = false;
    completingLegRef.current = false;

    (async () => {
      // Multi-leg Quest Pack path (`?games=<csv>&title=<label>`): run all
      // requested games sequentially without overwriting the Daily Workout row.
      if (hasGamesParam) {
        if (packGameIds.length === 0) {
          if (!cancelled) {
            setInstance(null);
            setIsGoldenTrio(false);
            setPhase('not-found');
          }
          return;
        }
        const now = Date.now();
        const packInstance: WorkoutInstance = {
          date: instanceKey ?? `pack-${now}`,
          gameIds: [...packGameIds],
          status: 'active',
          currentIndex: 0,
          rerollAttempt: 0,
          seedVersion: 1,
          createdAt: now,
          updatedAt: now,
          skippedIndices: [],
        };
        if (!cancelled) {
          nextPackRunNonce += 1;
          setPackRunId(nextPackRunNonce);
          setLoadError(null);
          setPendingBeat(null);
          setCompletedLegs([]);
          completedLegsRef.current = [];
          setExitConfirmOpen(false);
          setSkipping(false);
          setAutoStartLeg(false);
          setIsGoldenTrio(false);
          setStreakDays(null);
          setInstance(packInstance);
          setPhase('active-leg');
        }
        return;
      }

      if (instanceKey === null) {
        if (!cancelled) {
          setInstance(null);
          setIsGoldenTrio(false);
          setPhase('not-found');
        }
        return;
      }
      setPhase('loading');
      setLoadError(null);
      setPendingBeat(null);
      setExitConfirmOpen(false);
      setSkipping(false);
      setAutoStartLeg(false);
      setIsGoldenTrio(false);
      setStreakDays(null);
      try {
        const db = getDb();
        // Reconcile persisted daily/template workouts against the active catalog
        // on direct launch/reload so pre-upgrade workouts referencing retired
        // game IDs safely swap unplayed retired legs instead of deadlocking.
        let loaded: WorkoutInstance | null = null;
        if (typeof db.workouts.reconcile === 'function') {
          const eligible =
            typeof getAllGameDefinitions === 'function' ? eligibleGameIds() : [];
          loaded =
            eligible.length > 0
              ? await db.workouts.reconcile(instanceKey, eligible)
              : await db.workouts.getByDate(instanceKey);
        } else {
          loaded = await db.workouts.getByDate(instanceKey);
        }
        if (cancelled) return;

        // Day-1 Golden Trio: `useWorkout` seeds the 3-game Golden Trio for new
        // 0-session users so Today and the runner never disagree. Never silently
        // overwrite an existing daily workout (e.g. an explicit Quick (2) or
        // shuffled plan); only create Golden Trio if no row exists yet on direct
        // deep link, and show the welcome pill whenever the active workout IS
        // the Day-1 Golden Trio.
        let goldenTrioActive = false;
        if (BARE_DATE_KEY_RE.test(instanceKey)) {
          const totalSessions =
            typeof db.sessions?.getCount === 'function'
              ? await db.sessions.getCount().catch(() => null)
              : null;
          if (cancelled) return;
          if (totalSessions !== null && shouldUseGoldenTrio(totalSessions)) {
            if (
              !loaded &&
              hasAllGoldenTrioLoaders() &&
              typeof db.workouts.getOrCreate === 'function'
            ) {
              loaded = await db.workouts.getOrCreate(instanceKey, {
                gameIds: [...GOLDEN_TRIO_GAME_IDS],
                seedVersion: 1,
              });
              if (cancelled) return;
              goldenTrioActive = true;
            } else if (loaded && isGoldenTrioGameIds(loaded.gameIds)) {
              goldenTrioActive = true;
            }
          }
        }

        if (!loaded || loaded.gameIds.length === 0) {
          setInstance(null);
          setPhase('not-found');
          return;
        }
        setIsGoldenTrio(goldenTrioActive);
        setInstance(loaded);
        if (
          loaded.status === 'completed' ||
          loaded.currentIndex >= loaded.gameIds.length
        ) {
          const [loadedSummary, liveStreak] = await Promise.all([
            loadSummaryFor(loaded, []),
            loadLiveStreakDays(false),
          ]);
          if (cancelled) return;
          setSummary(loadedSummary);
          setStreakDays(liveStreak);
          setPhase('summary');
        } else {
          setPhase('active-leg');
        }
      } catch (error) {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : String(error));
        setPhase('error');
      }
    })();

    return () => {
      cancelled = true;
      opEpochRef.current += 1;
    };
  }, [
    hasGamesParam,
    instanceKey,
    packGameIds,
    reloadNonce,
    loadLiveStreakDays,
    loadSummaryFor,
  ]);

  const activeLegIndex = instance?.currentIndex ?? 0;
  const activeGameId =
    instance && activeLegIndex < instance.gameIds.length
      ? instance.gameIds[activeLegIndex]
      : undefined;

  const GameScreenComponent = useMemo(
    () => (activeGameId ? getLazyGameComponent(activeGameId) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeGameId, loadAttempt],
  );

  const tutorialStore = usePersistentTutorialStore(
    phase === 'active-leg' && GameScreenComponent !== undefined
      ? activeGameId
      : undefined,
  );

  // Quest Pack runs leave `legProvenance` null so each game persists its session
  // normally without overwriting or advancing the main Daily Workout record.
  const legProvenance = useMemo<WorkoutSessionProvenance | null>(() => {
    if (isQuestPack || !instance || !activeGameId || instance.status !== 'active') {
      return null;
    }
    return {
      instanceKey: instance.date,
      legIndex: activeLegIndex,
      gameId: activeGameId,
    };
  }, [isQuestPack, instance, activeGameId, activeLegIndex]);

  const handleLegComplete = useCallback(
    (outcome: WorkoutLegOutcome) => {
      if (!instance || !activeGameId || completingLegRef.current || skippingRef.current) {
        return;
      }
      completingLegRef.current = true;
      const startEpoch = opEpochRef.current;
      const finishedLegIndex = activeLegIndex;
      const finishedGameId = activeGameId;
      const provenance: WorkoutSessionProvenance = {
        instanceKey: instance.date,
        legIndex: finishedLegIndex,
        gameId: finishedGameId,
      };

      const nextRecord: CompletedLegRecord = {
        legIndex: finishedLegIndex,
        gameId: finishedGameId,
        outcome,
        completedAt: Date.now(),
      };
      const mergedRecords = [
        ...completedLegsRef.current.filter((r) => r.legIndex !== finishedLegIndex),
        nextRecord,
      ];
      completedLegsRef.current = mergedRecords;
      setCompletedLegs(mergedRecords);

      void (async () => {
        try {
          let updatedInstance: WorkoutInstance | null = null;
          if (!isQuestPack) {
            try {
              const advanceResult = await advanceWorkoutForSession({
                gameId: finishedGameId,
                workoutProvenance: provenance,
              });
              updatedInstance = advanceResult.instance;
            } catch {
              // If atomic commit already advanced or DB is mocked, re-read or derive next position.
              try {
                updatedInstance = await getDb().workouts.getByDate(instance.date);
              } catch {
                updatedInstance = null;
              }
            }
            // Always notify subscribers (e.g. Home's useWorkout) after a persisted leg:
            // SessionRepository.completeSession advances the workout atomically in-tx,
            // so the follow-up advanceWorkoutForSession call idempotently returns
            // advanced: false and would otherwise leave Home stale.
            emitWorkoutChanged();
          }

          if (!mountedRef.current || opEpochRef.current !== startEpoch) {
            return;
          }

          const nextIndex = Math.min(finishedLegIndex + 1, instance.gameIds.length);
          const resolvedInstance: WorkoutInstance =
            updatedInstance && updatedInstance.currentIndex >= nextIndex
              ? updatedInstance
              : {
                  ...instance,
                  currentIndex: nextIndex,
                  status: nextIndex >= instance.gameIds.length ? 'completed' : 'active',
                };

          setInstance(resolvedInstance);

          if (
            resolvedInstance.status === 'completed' ||
            resolvedInstance.currentIndex >= resolvedInstance.gameIds.length
          ) {
            const [finalSummary, liveStreak] = await Promise.all([
              loadSummaryFor(resolvedInstance, mergedRecords),
              loadLiveStreakDays(true),
            ]);
            if (!mountedRef.current || opEpochRef.current !== startEpoch) {
              return;
            }
            setSummary(finalSummary);
            setStreakDays(liveStreak);
            setPendingBeat(null);
            setPhase('summary');
            return;
          }

          const nextGameId = resolvedInstance.gameIds[resolvedInstance.currentIndex];
          setPendingBeat({
            completedLegIndex: finishedLegIndex,
            completedGameId: finishedGameId,
            outcome,
            nextGameId,
            nextLegIndex: resolvedInstance.currentIndex,
          });
          setPhase('leg-beat');
        } finally {
          completingLegRef.current = false;
        }
      })();
    },
    [instance, activeGameId, activeLegIndex, isQuestPack, loadLiveStreakDays, loadSummaryFor],
  );

  const handleSkipLeg = useCallback(() => {
    if (!instance || skippingRef.current || completingLegRef.current || !canSkipLeg(instance)) {
      return;
    }
    skippingRef.current = true;
    const startEpoch = opEpochRef.current;
    setSkipping(true);
    setAutoStartLeg(false);
    void (async () => {
      try {
        let updated: WorkoutInstance | null = null;
        if (isQuestPack) {
          const targetIndex = instance.currentIndex + 1;
          const skipped = new Set(instance.skippedIndices);
          skipped.add(instance.currentIndex);
          updated = {
            ...instance,
            currentIndex: targetIndex,
            skippedIndices: [...skipped].sort((a, b) => a - b),
            status: targetIndex >= instance.gameIds.length ? 'completed' : 'active',
            updatedAt: Date.now(),
          };
        } else {
          updated = await getDb().workouts.skipToLeg(
            instance.date,
            instance.currentIndex + 1,
          );
        }
        if (!mountedRef.current || opEpochRef.current !== startEpoch) {
          return;
        }
        if (updated) {
          setInstance(updated);
          if (!isQuestPack) {
            emitWorkoutChanged();
          }
          const currentBeat = pendingBeatRef.current;
          if (
            updated.status === 'completed' ||
            updated.currentIndex >= updated.gameIds.length
          ) {
            const [finalSummary, liveStreak] = await Promise.all([
              loadSummaryFor(updated, completedLegsRef.current),
              loadLiveStreakDays(completedLegsRef.current.length > 0),
            ]);
            if (!mountedRef.current || opEpochRef.current !== startEpoch) {
              return;
            }
            setSummary(finalSummary);
            setStreakDays(liveStreak);
            setPendingBeat(null);
            setPhase('summary');
          } else if (currentBeat) {
            const nextGameId = updated.gameIds[updated.currentIndex];
            if (nextGameId && updated.status === 'active') {
              setPendingBeat({
                ...currentBeat,
                nextGameId,
                nextLegIndex: updated.currentIndex,
              });
            }
          }
        }
      } catch (error) {
        console.error('[workout-runner] skip leg failed', error);
      } finally {
        skippingRef.current = false;
        if (mountedRef.current) {
          setSkipping(false);
        }
      }
    })();
  }, [instance, isQuestPack, loadLiveStreakDays, loadSummaryFor]);

  const handleSkipUnavailableLeg = useCallback(() => {
    if (!instance || skippingRef.current || completingLegRef.current) {
      return;
    }
    if (canSkipLeg(instance)) {
      handleSkipLeg();
      return;
    }
    skippingRef.current = true;
    const startEpoch = opEpochRef.current;
    setSkipping(true);
    setAutoStartLeg(false);
    void (async () => {
      try {
        const targetIndex = instance.currentIndex + 1;
        const skipped = new Set(instance.skippedIndices);
        skipped.add(instance.currentIndex);
        let updated: WorkoutInstance | null = null;
        if (!isQuestPack && targetIndex < instance.gameIds.length) {
          try {
            updated = await getDb().workouts.skipToLeg(instance.date, targetIndex);
          } catch {
            updated = null;
          }
        }
        const resolved: WorkoutInstance = updated ?? {
          ...instance,
          currentIndex: targetIndex,
          skippedIndices: [...skipped].sort((a, b) => a - b),
          status: targetIndex >= instance.gameIds.length ? 'completed' : 'active',
          updatedAt: Date.now(),
        };
        if (!mountedRef.current || opEpochRef.current !== startEpoch) {
          return;
        }
        setInstance(resolved);
        if (!isQuestPack && updated) {
          emitWorkoutChanged();
        }
        if (
          resolved.status === 'completed' ||
          resolved.currentIndex >= resolved.gameIds.length
        ) {
          const [finalSummary, liveStreak] = await Promise.all([
            loadSummaryFor(resolved, completedLegsRef.current),
            loadLiveStreakDays(completedLegsRef.current.length > 0),
          ]);
          if (!mountedRef.current || opEpochRef.current !== startEpoch) {
            return;
          }
          setSummary(finalSummary);
          setStreakDays(liveStreak);
          setPendingBeat(null);
          setPhase('summary');
        }
      } finally {
        skippingRef.current = false;
        if (mountedRef.current) {
          setSkipping(false);
        }
      }
    })();
  }, [instance, isQuestPack, handleSkipLeg, loadLiveStreakDays, loadSummaryFor]);

  const handleDirectExit = useCallback(() => {
    opEpochRef.current += 1;
    setExitConfirmOpen(false);
    finishWorkout();
  }, []);

  const handleContinueNextLeg = useCallback(() => {
    if (skippingRef.current || completingLegRef.current) {
      return;
    }
    setAutoStartLeg(true);
    setPendingBeat(null);
    setPhase('active-leg');
  }, []);

  const legLaunchParams = useMemo<GameLaunchParams>(
    () => ({
      initialDifficulty: legDifficulty,
      skipIntro: autoStartLeg,
    }),
    [legDifficulty, autoStartLeg],
  );

  const runnerHostConfig = useMemo<WorkoutRunnerHostConfig | null>(() => {
    if (!instance || phase !== 'active-leg') return null;
    return {
      mode: 'workout',
      workoutLegInfo: {
        legIndex: activeLegIndex,
        totalLegs: instance.gameIds.length,
        canSkip: canSkipLeg(instance) && !skipping,
        onSkipLeg: handleSkipLeg,
      },
      onWorkoutLegComplete: handleLegComplete,
      onWorkoutExit: handleDirectExit,
      externalPaused: exitConfirmOpen,
    };
  }, [
    instance,
    phase,
    activeLegIndex,
    skipping,
    handleSkipLeg,
    handleLegComplete,
    handleDirectExit,
    exitConfirmOpen,
  ]);

  const stepperSegments = useMemo<WorkoutStepperSegment[]>(() => {
    if (!instance) return [];
    const skipped = new Set(instance.skippedIndices ?? []);
    return instance.gameIds.map((gameId, index) => {
      const domain = resolveDomainInfo(gameId)?.tone;
      const label = resolveGameName(gameId) ?? gameId;
      if (skipped.has(index)) {
        return { status: 'skipped', domain, label };
      }
      if (index < instance.currentIndex || instance.status === 'completed') {
        return { status: 'completed', domain, label };
      }
      if (index === instance.currentIndex) {
        return { status: 'current', domain, label };
      }
      return { status: 'upcoming', domain, label };
    });
  }, [instance]);

  const totalSessionCoins = useMemo(() => {
    const byLeg = new Map<number, number>();
    for (const leg of completedLegs) {
      if (leg.outcome.currency !== undefined) {
        byLeg.set(leg.legIndex, leg.outcome.currency);
      }
    }
    if (summary) {
      return summary.outcomes.reduce((sum, entry) => {
        if (!entry.played) return sum;
        const inSession = byLeg.get(entry.position);
        if (inSession !== undefined) return sum + inSession;
        const persistedXp = entry.session?.xp ?? 0;
        // Canonical per-session currency award formula (`Math.floor(xp / 5)`).
        return sum + Math.floor(Math.max(0, persistedXp) / 5);
      }, 0);
    }
    return completedLegs.reduce((sum, leg) => sum + (leg.outcome.currency ?? 0), 0);
  }, [completedLegs, summary]);

  if (phase === 'loading') {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: theme.background }]}
        testID="workout-runner-loading">
        <View style={styles.centered}>
          <ActivityIndicator color={theme.accent} />
          <ThemedText type="bodySmall" themeColor="textSecondary">
            Loading workout…
          </ThemedText>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'error') {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: theme.background }]}
        testID="workout-runner-error">
        <View style={styles.recoveryWrap}>
          <Card variant="raised" padding="lg" style={styles.recoveryCard}>
            <ThemedText type="headline" themeColor="dangerText">
              Could not load workout
            </ThemedText>
            {loadError ? (
              <ThemedText type="bodySmall" themeColor="textSecondary">
                {loadError}
              </ThemedText>
            ) : null}
            <Button
              testID="workout-recovery-retry"
              label="Try again"
              size="md"
              onPress={() => setReloadNonce((n) => n + 1)}
            />
            <Button
              testID="workout-recovery-home"
              label="Back to Today"
              variant="secondary"
              size="md"
              onPress={handleDirectExit}
            />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'not-found' || !instance) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: theme.background }]}
        testID="workout-runner-not-found">
        <View style={styles.recoveryWrap}>
          <Card variant="raised" padding="lg" style={styles.recoveryCard}>
            <ThemedText type="headline">Workout not found</ThemedText>
            <ThemedText type="bodySmall" themeColor="textSecondary">
              This workout could not be loaded. Return to Today to start or resume your workout.
            </ThemedText>
            <Button
              testID="workout-recovery-home"
              label="Back to Today"
              size="lg"
              onPress={handleDirectExit}
            />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'summary' && summary) {
    return (
      <BrioScreen scene="observatory">
        <View style={styles.safe} testID="workout-runner-summary">
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {isQuestPack && packTitle ? (
              <View style={styles.bannerWrap}>
                <View
                  testID="workout-pack-title"
                  style={[
                    styles.contextPill,
                    {
                      backgroundColor: bt.cardGlassStrong,
                      borderColor: bt.border,
                    },
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.contextPillText,
                      { color: bt.ink, fontFamily: BrioFonts.display },
                    ]}>
                    {packTitle}
                  </Text>
                </View>
              </View>
            ) : null}
            <WorkoutCompletionCard
              mode="unified"
              summary={summary}
              totalCoins={totalSessionCoins}
              streakDays={streakDays}
              packTitle={isQuestPack ? (packTitle ?? undefined) : undefined}
              celebrationKey={isQuestPack ? `${summary.key}:${packRunId}` : undefined}
              resolveGameName={resolveGameName}
              resolveGameDomain={resolveDomainInfo}
              onDone={handleDirectExit}
              testID="workout-unified-summary"
            />
          </ScrollView>
        </View>
      </BrioScreen>
    );
  }

  const activeWorld = getBrioWorldByCategory(
    activeGameId ? resolveMetadata(activeGameId)?.primaryCategory : undefined,
  );

  return (
    <BrioScreen
      scene="realm"
      realmArt={activeWorld.art}
      veilOpacity={bt.dark ? 0.50 : 0.36}>
      <View style={styles.safe} testID="workout-runner-screen">
      <WorkoutStepper
        segments={stepperSegments}
        currentLegNumber={
          phase === 'leg-beat' && pendingBeat
            ? pendingBeat.completedLegIndex + 1
            : Math.min(instance.currentIndex + 1, instance.gameIds.length)
        }
        totalLegs={instance.gameIds.length}
        onExit={() => setExitConfirmOpen(true)}
      />

      {isQuestPack && packTitle ? (
        <View style={styles.runnerBannerWrap}>
          <View
            testID="workout-pack-title"
            style={[
              styles.contextPill,
              {
                backgroundColor: bt.cardGlassStrong,
                borderColor: bt.border,
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.contextPillText,
                { color: bt.ink, fontFamily: BrioFonts.display },
              ]}>
              {packTitle}
            </Text>
          </View>
        </View>
      ) : null}

      {isGoldenTrio && phase === 'active-leg' && activeLegIndex === 0 ? (
        <View style={styles.runnerBannerWrap}>
          <View
            testID="workout-golden-trio-pill"
            style={[
              styles.contextPill,
              {
                backgroundColor: bt.cardGlassStrong,
                borderColor: hexAlpha(bt.mint, bt.dark ? 0.48 : 0.34),
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.contextPillText,
                { color: bt.mintText, fontFamily: BrioFonts.sans },
              ]}>
              {GOLDEN_TRIO_WELCOME_PILL}
            </Text>
          </View>
        </View>
      ) : null}

      {phase === 'leg-beat' && pendingBeat ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <LegCompleteBeat
            completedGameName={
              resolveGameName(pendingBeat.completedGameId) ?? pendingBeat.completedGameId
            }
            scoreLabel={pendingBeat.outcome.scoreLabel}
            accuracyPercent={pendingBeat.outcome.accuracy ?? null}
            normalizedResult={pendingBeat.outcome.normalizedResult}
            xp={pendingBeat.outcome.xp}
            currency={pendingBeat.outcome.currency}
            nextGameName={
              resolveGameName(pendingBeat.nextGameId) ?? pendingBeat.nextGameId
            }
            nextDomainLabel={resolveDomainInfo(pendingBeat.nextGameId)?.label}
            nextDomainTone={resolveDomainInfo(pendingBeat.nextGameId)?.tone}
            onContinue={handleContinueNextLeg}
            canSkipNext={canSkipLeg(instance)}
            onSkipNext={handleSkipLeg}
            busy={skipping}
            onExit={handleDirectExit}
          />
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          {activeGameId && GameScreenComponent ? (
            tutorialStore === null ? (
              <GameNotReady variant="loading" />
            ) : (
              <ErrorBoundary
                key={`${instance.date}:${activeLegIndex}:${activeGameId}:${loadAttempt}`}
                onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
                onError={(error, info) => {
                  console.error(
                    JSON.stringify({
                      level: 'error',
                      component: 'workout-runner',
                      workoutKey: instance.date,
                      legIndex: activeLegIndex,
                      gameId: activeGameId,
                      message: error.message,
                      stack: error.stack,
                      componentStack: info.componentStack,
                    }),
                  );
                }}>
                <Suspense fallback={<GameNotReady variant="loading" />}>
                  <WorkoutSessionLaunchProvider provenance={legProvenance}>
                    <WorkoutRunnerHostProvider value={runnerHostConfig}>
                      <GameLaunchParamsProvider value={legLaunchParams}>
                        {/* eslint-disable-next-line react-hooks/static-components --
                            Identity is stable: lazyComponentCache is module-level and keyed by game id. */}
                        <GameScreenComponent tutorialStore={tutorialStore} />
                      </GameLaunchParamsProvider>
                    </WorkoutRunnerHostProvider>
                  </WorkoutSessionLaunchProvider>
                </Suspense>
              </ErrorBoundary>
            )
          ) : (
            <Card variant="raised" padding="lg" style={styles.recoveryCard}>
              <GameNotReady variant="not-implemented" />
              <Button
                testID="workout-skip-unavailable"
                label="Skip stage"
                size="md"
                disabled={skipping}
                onPress={handleSkipUnavailableLeg}
              />
              <Button
                label="Back to Today"
                variant="secondary"
                size="md"
                onPress={handleDirectExit}
              />
            </Card>
          )}
        </ScrollView>
      )}

      {exitConfirmOpen ? (
        <View
          style={[styles.exitOverlay, { backgroundColor: theme.scrim }]}
          testID="workout-exit-confirm">
          <Card variant="raised" padding="lg" style={styles.recoveryCard}>
            <ThemedText type="headline">Leave workout?</ThemedText>
            <ThemedText type="bodySmall" themeColor="textSecondary">
              Completed legs are saved. You can resume right where you left off.
            </ThemedText>
            <Button
              testID="workout-exit-cancel"
              label="Keep playing"
              size="lg"
              onPress={() => setExitConfirmOpen(false)}
            />
            <Button
              testID="workout-exit-confirm-button"
              label="Exit to Today"
              variant="secondary"
              size="md"
              onPress={handleDirectExit}
            />
          </Card>
        </View>
      ) : null}
      </View>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  scrollContent: {
    flexGrow: 1,
    padding: Spacing.three,
  },
  recoveryWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  exitOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    padding: Spacing.four,
    zIndex: 20,
  },
  recoveryCard: {
    gap: Spacing.three,
  },
  bannerWrap: {
    alignItems: 'center',
    marginBottom: Spacing.two,
  },
  runnerBannerWrap: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  contextPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: '100%',
  },
  contextPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.15,
    textAlign: 'center',
  },
});
