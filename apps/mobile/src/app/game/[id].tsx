import { router, useLocalSearchParams } from "expo-router";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
} from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { getBrioWorldByCategory } from "@/brio/artwork";
import { BrioScreen, TactileButton, TactileCard } from "@/brio/components";
import { BrioFonts, domainKeyForCategory, useBrioTheme } from "@/brio/theme";
import {
  GameLaunchParamsProvider,
  useGameLaunchParams,
  type GameLaunchParams,
} from "@/components/game-host/launch-params";
import { ErrorBoundary } from "@/components/error-boundary";
import { GameNotReady } from "@/components/game-not-ready";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Radii, Spacing } from "@/constants/theme";
import { getDb } from "@/db";
import {
  getGameDefinition,
  getRetiredGameMetadata,
  getValidatedGameModule,
} from "@/registry/registry";
import { gameScreenLoaders } from "@/registry/registry.generated";
import { usePersistentTutorialStore } from "@/hooks/use-persistent-tutorial-store";
import { parseCanonicalGameId } from "@/routing/route-params";
import {
  isDifficultyLevel,
  readLastChallengeRating,
  type DifficultyLevel,
  type GameScreenProps,
} from "@/sdk";
import { gameHref } from "@/workout/routing";
import { WorkoutSessionLaunchProvider } from "@/workout/session-launch-context";
import { parseWorkoutLaunchProvenance } from "@/workout/session-provenance";

export { useGameLaunchParams, type GameLaunchParams };

type RoutedGameScreenProps = GameScreenProps & {
  initialDifficulty?: DifficultyLevel;
  skipIntro?: boolean;
  adaptiveRating?: number;
};

// INVARIANT: Cache validated lazy game components at module scope so component identity stays stable across re-renders.
const lazyComponentCache = new Map<string, ComponentType<RoutedGameScreenProps>>();

function getLazyGameComponent(gameId: string): ComponentType<RoutedGameScreenProps> | undefined {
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
      return { default: moduleSurface.default as ComponentType<RoutedGameScreenProps> };
    } catch (error) {
      // INVARIANT: Evict rejected React.lazy entries from cache so retry can re-attempt loading.
      if (lazyComponentCache.get(gameId) === LazyComponent) lazyComponentCache.delete(gameId);
      throw error;
    }
  });
  lazyComponentCache.set(gameId, LazyComponent);
  return LazyComponent;
}

function lookupRetiredGame(gameId: string | null) {
  if (gameId === null || typeof getRetiredGameMetadata !== "function") {
    return undefined;
  }
  return getRetiredGameMetadata(gameId);
}

export default function GameScreen() {
  const { id, workoutKey, workoutIndex, difficulty, skipIntro } = useLocalSearchParams<{
    id: string;
    workoutKey?: string | string[];
    workoutIndex?: string | string[];
    difficulty?: string | string[];
    skipIntro?: string | string[];
  }>();
  // SAFETY: Reject malformed or oversized route ids before registry lookup or workout-launch selection.
  const routeGameId = parseCanonicalGameId(id);
  const game = routeGameId === null ? undefined : getGameDefinition(routeGameId);
  const workoutProvenance = useMemo(
    () =>
      parseWorkoutLaunchProvenance({
        gameId: routeGameId,
        instanceKey: workoutKey,
        legIndex: workoutIndex,
      }),
    [routeGameId, workoutKey, workoutIndex],
  );
  const launchParams = useMemo<GameLaunchParams>(() => {
    const rawDifficulty = Array.isArray(difficulty) ? difficulty[0] : difficulty;
    const rawSkipIntro = Array.isArray(skipIntro) ? skipIntro[0] : skipIntro;
    return {
      initialDifficulty: isDifficultyLevel(rawDifficulty) ? rawDifficulty : undefined,
      skipIntro: rawSkipIntro === "1" || rawSkipIntro === "true",
    };
  }, [difficulty, skipIntro]);

  const [loadAttempt, setLoadAttempt] = useState(0);
  const GameScreenComponent = useMemo(
    () => (game ? getLazyGameComponent(game.id) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadAttempt forces retry lookup for a rejected lazy component
    [game, loadAttempt],
  );

  const activeGameIdForHydration =
    GameScreenComponent === undefined ? undefined : game?.id;
  const tutorialStore = usePersistentTutorialStore(activeGameIdForHydration);

  const [warmStartState, setWarmStartState] = useState<{
    readonly gameId: string;
    readonly rating: number | null;
  } | null>(null);

  useEffect(() => {
    if (activeGameIdForHydration === undefined) {
      return;
    }
    let cancelled = false;
    void (async () => {
      let db: ReturnType<typeof getDb> | null = null;
      try {
        db = getDb();
      } catch {
        db = null;
      }
      const rating = db
        ? await readLastChallengeRating(db, activeGameIdForHydration)
        : null;
      if (!cancelled) {
        setWarmStartState({
          gameId: activeGameIdForHydration,
          rating,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeGameIdForHydration]);

  const warmStartReady =
    activeGameIdForHydration === undefined ||
    (warmStartState !== null &&
      warmStartState.gameId === activeGameIdForHydration);
  const warmStartRating =
    warmStartState !== null &&
    warmStartState.gameId === activeGameIdForHydration
      ? warmStartState.rating
      : null;

  const bt = useBrioTheme();

  if (!game) {
    const retiredGame = lookupRetiredGame(routeGameId);
    if (retiredGame) {
      const successorGame = retiredGame.supersededByGameId
        ? getGameDefinition(retiredGame.supersededByGameId)
        : undefined;
      const retiredWorld = getBrioWorldByCategory(retiredGame.primaryCategory);
      const retiredSwatch =
        bt.domains[domainKeyForCategory(retiredGame.primaryCategory)];
      const retiredNote =
        retiredGame.reason ??
        (successorGame
          ? `${retiredGame.name} has been merged into ${successorGame.name}. Your saved history and ratings stay intact.`
          : `${retiredGame.name} has been retired from the library. Your saved history and ratings stay intact.`);

      return (
        <BrioScreen
          scene="realm"
          realmArt={retiredWorld.art}
          veilOpacity={bt.dark ? 0.52 : 0.38}>
          <ScrollView
            contentContainerStyle={styles.gameScroll}
            showsVerticalScrollIndicator={false}>
            <View style={styles.gameColumn}>
              <TactileCard
                padding={22}
                radius={24}
                backgroundColor={bt.cardGlassStrong}
                style={styles.retiredCard}
                testID="game-retired-card">
                <View
                  style={[
                    styles.retiredBadge,
                    {
                      backgroundColor: retiredSwatch.soft,
                      borderColor: retiredSwatch.softBorder,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.retiredBadgeText,
                      { color: retiredSwatch.softText, fontFamily: BrioFonts.display },
                    ]}>
                    Retired · {retiredGame.primaryCategory}
                  </Text>
                </View>
                <ThemedText type="title" testID="game-title">
                  {retiredGame.name}
                </ThemedText>
                <Text
                  testID="game-retired-note"
                  style={[
                    styles.retiredNote,
                    { color: bt.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {retiredNote}
                </Text>
                <View style={styles.retiredActions}>
                  {successorGame ? (
                    <TactileButton
                      testID="game-retired-successor"
                      label={`Play ${successorGame.name}`}
                      tone="primary"
                      onPress={() => router.replace(gameHref(successorGame.id))}
                    />
                  ) : null}
                  <TactileButton
                    testID="game-retired-browse"
                    label="Browse Games"
                    tone={successorGame ? "surface" : "primary"}
                    onPress={() => router.replace("/games")}
                  />
                </View>
              </TactileCard>
            </View>
          </ScrollView>
        </BrioScreen>
      );
    }

    return (
      <BrioScreen scene="observatory">
        <ScrollView
          contentContainerStyle={styles.gameScroll}
          showsVerticalScrollIndicator={false}>
          <View style={styles.gameColumn}>
            <ThemedText type="title" testID="game-title">
              Game
            </ThemedText>
            <GameNotReady variant="not-found" />
          </View>
        </ScrollView>
      </BrioScreen>
    );
  }

  const world = getBrioWorldByCategory(game.primaryCategory);

  return (
    <BrioScreen
      scene="realm"
      realmArt={world.art}
      veilOpacity={bt.dark ? 0.50 : 0.36}>
      <ScrollView
        contentContainerStyle={styles.gameScroll}
        showsVerticalScrollIndicator={false}>
        <View style={styles.gameColumn}>
      {GameScreenComponent ? null : (
        <>
          <ThemedText type="title" testID="game-title">
            {game.name}
          </ThemedText>
          <ThemedView type="accentSoft" style={styles.categoryPill} testID="game-category">
            <ThemedText type="caption" themeColor="accentText">
              {game.primaryCategory}
            </ThemedText>
          </ThemedView>
          {game.description ? (
            <ThemedText type="small" themeColor="textSecondary" testID="game-description">
              {game.description}
            </ThemedText>
          ) : null}
        </>
      )}
      {GameScreenComponent ? (
        tutorialStore === null || !warmStartReady ? (
          // INVARIANT: Wait for persisted tutorial state and warm-start rating before mounting so screens do not flash the tutorial or miss adaptive seeding.
          <GameNotReady variant="loading" />
        ) : (
          <ErrorBoundary
            key={game.id}
            onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
            onError={(error, info) => {
              console.error(
                JSON.stringify({
                  level: "error",
                  component: "game-route",
                  gameId: game.id,
                  message: error.message,
                  stack: error.stack,
                  componentStack: info.componentStack,
                }),
              );
            }}
          >
            <Suspense fallback={<GameNotReady variant="loading" />}>
              <GameLaunchParamsProvider value={launchParams}>
                <WorkoutSessionLaunchProvider provenance={workoutProvenance}>
                  {/* eslint-disable-next-line react-hooks/static-components --
                      Identity is stable: `lazyComponentCache` is module-level and
                      keyed by game id, so this returns the same component object
                      on every render. See the note at the lookup above. */}
                  <GameScreenComponent
                    tutorialStore={tutorialStore}
                    {...(launchParams.initialDifficulty !== undefined
                      ? { initialDifficulty: launchParams.initialDifficulty }
                      : {})}
                    {...(launchParams.skipIntro ? { skipIntro: true } : {})}
                    {...(warmStartRating !== null
                      ? { adaptiveRating: warmStartRating }
                      : {})}
                  />
                </WorkoutSessionLaunchProvider>
              </GameLaunchParamsProvider>
            </Suspense>
          </ErrorBoundary>
        )
      ) : (
        <GameNotReady variant="not-implemented" />
      )}
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

const styles = StyleSheet.create({
  gameScroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.twoHalf,
    paddingBottom: Spacing.five,
    alignItems: "center",
  },
  gameColumn: {
    width: "100%",
    maxWidth: 560,
    flex: 1,
  },
  categoryPill: {
    alignSelf: "flex-start",
    borderRadius: Radii.pill,
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.twoHalf,
  },
  retiredCard: {
    gap: Spacing.three,
  },
  retiredBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  retiredBadgeText: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  retiredNote: {
    fontSize: 15,
    lineHeight: 22,
  },
  retiredActions: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
});
