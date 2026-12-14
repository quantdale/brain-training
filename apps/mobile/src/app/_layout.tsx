/**
 * Root layout — app-level providers + navigation stack.
 *
 * - Runs the classified startup pipeline (`runBootstrap`): database
 *   initialization, game registry registration, and progression seeding are
 *   FOUNDATIONAL stages — a failure surfaces an honest recovery-safe screen
 *   instead of a normal shell (`StorageUnavailable` for the storage stage,
 *   `BootstrapRecovery` for catalog/progression). Preference reads are
 *   ANCILLARY: a failure falls back to provider defaults with a stage
 *   diagnostic and the shell still becomes ready.
 * - Theme + settings providers wrap everything, including the game route.
 *   The selected theme id (profile settings, default 'system') is resolved
 *   against the OS scheme by `RootNavigator` so theme changes apply live.
 * - Navigation structure: `(tabs)` group (Home/Games/Progress/Profile) plus
 *   the `game/[id]` route OUTSIDE the tab navigator (NativeTabs only handles
 *   its declared triggers; the game screen must not live inside the tab
 *   navigator — see docs/RECOVERY_DRILL.md wave-2 convergence note).
 */

import { useFonts } from "expo-font";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
  Stack,
  type ErrorBoundaryProps,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusBar, useColorScheme } from "react-native";

import {
  SettingsProvider,
  useSettings,
  type Settings,
} from "@/components/settings/settings-provider";
import { AudioHapticsProvider } from "@/components/sensory/audio-haptics-provider";
import { enqueuePreferenceWrite } from "@/components/settings/profile-preferences";
import { createRatingPipeline } from "@/rating";
import { initDatabase , getDb } from "@/db";
import { initializeProgression } from "@/progression";
import { startPerfMeasure } from "@/sdk/perf";
import { registry, gameScreenLoaders } from "@/registry/registry.generated";
import {
  registerGameDefinitions,
  getGameDefinition,
} from "@/registry/registry";
import {
  runBootstrap,
  type BootstrapDiagnostic,
  type FoundationalBootstrapStage,
} from "@/bootstrap/run-bootstrap";
import StorageUnavailable from "@/components/recovery/storage-unavailable";
import BootstrapRecovery from "@/components/recovery/bootstrap-recovery";
import { RecoveryScreen } from "@/components/recovery-screen";
import { RewardCelebrationHost } from "@/rewards/celebration";
import { THEME_SETTINGS_KEY, resolveThemeMode } from "@/theme/registry";
import { Colors } from "@/theme/tokens";
import { ToastHost, showToast } from "@/components/ui/toast";

// Hold the native splash screen until bootstrap settles (ready or recovery) so
// no blank frame flashes during SQLite / registry / progression startup.
try {
  void SplashScreen.preventAutoHideAsync?.()?.catch(() => {});
} catch {
  // No-op on platforms or test runtimes without a native splash controller.
}

/**
 * Root Expo Router ErrorBoundary (Change 082, AT-12).
 *
 * Uses the dependency-free `RecoveryScreen` (OS scheme + static tokens) so
 * even a provider-level crash renders an honest, accessible recovery surface.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <RecoveryScreen
      testIDPrefix="root-error-boundary"
      title="Something went wrong"
      message="An unexpected error interrupted this screen. Try again to reload — your saved progress is safe on this device."
      steps={[
        "Tap Try Again below to reload this screen.",
        "If the issue persists, close and reopen the app.",
      ]}
      detail={error?.message ?? null}
      retryLabel="Try Again"
      retryAccessibilityLabel="Try Again"
      retryHint="Reloads the screen"
      onRetry={() => {
        void retry();
      }}
    />
  );
}

/** Shell state driven by the classified bootstrap outcome. */
type ShellState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready" }
  | {
      readonly kind: "recovery";
      readonly stage: FoundationalBootstrapStage;
      readonly error: Error | null;
    };

/**
 * Log one ancillary/foundational stage diagnostic with its classification, so
 * a degraded-but-ready shell leaves a stage-specific trace instead of the old
 * generic post-initialization message.
 */
function logBootstrapDiagnostic(diagnostic: BootstrapDiagnostic): void {
  console.error(
    "[bootstrap] stage failed",
    JSON.stringify({
      stage: diagnostic.stage,
      classification: diagnostic.classification,
      message: diagnostic.message,
    }),
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Manrope: require("../../assets/fonts/Manrope-Regular.ttf"),
    "Manrope-SemiBold": require("../../assets/fonts/Manrope-SemiBold.ttf"),
    "Manrope-Bold": require("../../assets/fonts/Manrope-Bold.ttf"),
    InstrumentSerif: require("../../assets/fonts/InstrumentSerif-Regular.ttf"),
    InstrumentSerifItalic: require("../../assets/fonts/InstrumentSerif-Italic.ttf"),
    JetBrainsMono: require("../../assets/fonts/JetBrainsMono-Medium.ttf"),
    "JetBrainsMono-Bold": require("../../assets/fonts/JetBrainsMono-Bold.ttf"),
  });
  const [shellState, setShellState] = useState<ShellState>({ kind: "loading" });
  const [initialThemeId, setInitialThemeId] = useState<string | undefined>(
    undefined,
  );
  const [initialAudioSettings, setInitialAudioSettings] = useState<
    Partial<Settings> | undefined
  >(undefined);
  const [initialReduceAnimations, setInitialReduceAnimations] = useState<
    boolean | undefined
  >(undefined);
  const cancelledRef = useRef(false);

  /**
   * Persist the sensory toggles into the profile settings JSON. Fire-and-forget
   * for interaction responsiveness, but a rejected write is disclosed: the
   * optimistic in-session toggle stays, and the toast warns it may revert on
   * restart (same pattern as the Profile theme persist).
   */
  const persistSettings = useCallback((settings: Settings) => {
    const onPersistFailure = (error: unknown) => {
      console.error("[startup] failed to persist sensory settings", error);
      showToast({
        title: "Couldn't save your settings",
        detail: "The toggle may reset when you restart — try again.",
        tone: "danger",
      });
    };
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({
        settings: { sfx: settings.sfx, haptics: settings.haptics },
      }),
    ).catch(onPersistFailure);
  }, []);

  const persistReduceAnimations = useCallback((value: boolean) => {
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({
        settings: { reduceAnimations: value },
      }),
    ).catch((error: unknown) => {
      console.error("[startup] failed to persist reduceAnimations", error);
      showToast({
        title: "Couldn't save your settings",
        detail: "The toggle may reset when you restart — try again.",
        tone: "danger",
      });
    });
  }, []);

  /**
   * Run the classified bootstrap pipeline. Every stage is idempotent, so
   * Retry and cold relaunch safely re-run the whole pipeline; a foundational
   * failure returns early with its stage named and the recovery-safe screen
   * renders in place of the shell.
   */
  const bootstrap = useCallback(async () => {
    setShellState({ kind: "loading" });

    const outcome = await runBootstrap({
      initializeDatabase: async () => {
        // Storage-critical: a failed open/migrate means the canonical local
        // DB is unavailable, so the recovery screen must appear instead of a
        // silently broken app.
        const dbInitMeasure = startPerfMeasure("bootstrap-db-init");
        try {
          // Rating pipeline: per-domain XP/rating/currency applied atomically
          // with every completed session. Primary category moves at full
          // weight, secondary domains at half (see src/rating/pipeline.ts).
          await initDatabase({
            rating: createRatingPipeline({
              getDomains: (gameId) => {
                const definition = getGameDefinition(gameId);
                if (!definition) {
                  return [];
                }
                return [
                  definition.primaryCategory,
                  ...(definition.secondaryDomains ?? []),
                ];
              },
            }),
          });
          dbInitMeasure.end({ outcome: "success" });
        } catch (error) {
          dbInitMeasure.end({ outcome: "failure" });
          throw error;
        }
      },
      registerCatalog: () => {
        // 074: the loader map is passed so the registry can validate each
        // module's RUNTIME surface (a missing or non-component `default` export
        // is invisible to `tsc` and breaks only when a player opens the game).
        // Validation is lazy -- see the note in `registry.ts` for why all 42
        // modules are not awaited before the shell renders; see the note in
        // `registry.ts` for the measured reason.
        registerGameDefinitions(registry, { loaders: gameScreenLoaders });
      },
      initializeProgression: async (now) => {
        const progressionMeasure = startPerfMeasure("bootstrap-progression");
        try {
          // Seed versioned quest/achievement definitions and sync
          // progression (idempotent).
          await initializeProgression(getDb(), now);
          progressionMeasure.end({ outcome: "success" });
        } catch (error) {
          progressionMeasure.end({ outcome: "failure" });
          throw error;
        }
      },
      readPreferences: async () => {
        // Persisted theme + sensory selections (profile settings), applied
        // through the providers' initial values.
        const profile = await getDb().profile.get();
        const theme = profile?.settings?.[THEME_SETTINGS_KEY];
        const sfx = profile?.settings?.sfx;
        const haptics = profile?.settings?.haptics;
        const reduceAnimations = profile?.settings?.reduceAnimations;
        return {
          ...(typeof theme === "string" ? { themeId: theme } : {}),
          ...(typeof sfx === "boolean" ? { sfx } : {}),
          ...(typeof haptics === "boolean" ? { haptics } : {}),
          ...(typeof reduceAnimations === "boolean"
            ? { reduceAnimations }
            : {}),
        };
      },
    });

    if (cancelledRef.current) {
      return;
    }

    for (const diagnostic of outcome.diagnostics) {
      logBootstrapDiagnostic(diagnostic);
    }

    if (outcome.status === "recovery-required") {
      setShellState({
        kind: "recovery",
        stage: outcome.failedStage,
        error: outcome.error,
      });
      return;
    }

    const { themeId, sfx, haptics, reduceAnimations } = outcome.preferences;
    if (typeof themeId === "string") {
      setInitialThemeId(themeId);
    }
    if (typeof sfx === "boolean" || typeof haptics === "boolean") {
      setInitialAudioSettings({
        ...(typeof sfx === "boolean" ? { sfx } : {}),
        ...(typeof haptics === "boolean" ? { haptics } : {}),
      });
    }
    if (typeof reduceAnimations === "boolean") {
      setInitialReduceAnimations(reduceAnimations);
    }

    setShellState({ kind: "ready" });
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    // Initial app bootstrap must set the shell state on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    bootstrap();
    return () => {
      cancelledRef.current = true;
    };
  }, [bootstrap]);

  const fontsReady = fontsLoaded || Boolean(fontError);

  // Dismiss the held native splash screen as soon as bootstrap and custom
  // fonts settle into either the normal ready shell or a recovery-safe screen.
  useEffect(() => {
    if (shellState.kind === "loading" || !fontsReady) {
      return;
    }
    try {
      void SplashScreen.hideAsync?.()?.catch(() => {});
    } catch {
      // No-op on platforms or test runtimes without a native splash controller.
    }
  }, [fontsReady, shellState.kind]);

  if (shellState.kind === "recovery") {
    // The storage stage keeps its dedicated copy/testIDs; every other
    // foundational failure gets stage-specific recovery copy. Either way the
    // normal shell is withheld until a retry succeeds.
    if (shellState.stage === "database") {
      return <StorageUnavailable error={shellState.error} onRetry={bootstrap} />;
    }
    return (
      <BootstrapRecovery
        stage={shellState.stage}
        error={shellState.error}
        onRetry={bootstrap}
      />
    );
  }
  if (shellState.kind === "loading" || !fontsReady) {
    return null;
  }

  return (
    <SettingsProvider
      initialThemeId={initialThemeId}
      initialSettings={initialAudioSettings}
      initialReduceAnimations={initialReduceAnimations}
      onSettingsChange={persistSettings}
      onReduceAnimationsChange={persistReduceAnimations}
    >
      <AudioHapticsProvider>
        <RootNavigator />
      </AudioHapticsProvider>
    </SettingsProvider>
  );
}

/**
 * Navigation + theme wiring. Lives under SettingsProvider so the selected
 * theme id re-renders the ThemeProvider value live on change.
 */
function RootNavigator() {
  const colorScheme = useColorScheme();
  const { themeId } = useSettings();
  // 'unspecified' (iOS) and null behave like the light scheme for resolution.
  const mode = resolveThemeMode(
    themeId,
    colorScheme === "dark" ? "dark" : "light",
  );

  // The status bar was never configured, so system icons kept their default
  // light styling and washed out against the app's light background
  // (campaign-024 baseline screenshot). Style follows the resolved theme.
  const statusBarScheme = mode === "dark" ? "dark" : "light";

  return (
    <ThemeProvider value={mode === "dark" ? DarkTheme : DefaultTheme}>
      <StatusBar
        barStyle={mode === "dark" ? "light-content" : "dark-content"}
        backgroundColor={Colors[statusBarScheme].background}
      />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="cortex-lab" />
        <Stack.Screen name="workout/[key]" />
        <Stack.Screen name="game/[id]" />
        <Stack.Screen name="game-detail/[id]" />
        <Stack.Screen name="results" />
        <Stack.Screen name="progress-detail" />
        <Stack.Screen name="progress-activity" />
        <Stack.Screen name="progress-domain" />
        <Stack.Screen name="progress-game" />
        <Stack.Screen name="rewards" />
        <Stack.Screen name="data-management" />
      </Stack>
      {/* Non-blocking confirmations (claim, equip, export) and reward
          celebrations render once above every route; both hosts are
          pointer-transparent so they never trap input. */}
      <ToastHost testID="app-toast-host" />
      <RewardCelebrationHost />
    </ThemeProvider>
  );
}
