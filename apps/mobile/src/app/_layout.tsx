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

async function updateSplash(visible: boolean) {
  try {
    if (visible) await SplashScreen.preventAutoHideAsync?.();
    else await SplashScreen.hideAsync?.();
  } catch (error) {
    if (__DEV__) console.warn("[startup] Splash screen unavailable", error);
  }
}

void updateSplash(true);

// SAFETY: Uses dependency-free RecoveryScreen so provider-level crashes still render a recovery surface.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <RecoveryScreen
      testIDPrefix="root-error-boundary"
      title="Something went wrong"
      message="This screen couldn’t load."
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

type ShellState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready" }
  | {
      readonly kind: "recovery";
      readonly stage: FoundationalBootstrapStage;
      readonly error: Error | null;
    };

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

  const bootstrap = useCallback(async () => {
    setShellState({ kind: "loading" });

    const outcome = await runBootstrap({
      initializeDatabase: async () => {
        const dbInitMeasure = startPerfMeasure("bootstrap-db-init");
        try {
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
        registerGameDefinitions(registry, { loaders: gameScreenLoaders });
      },
      initializeProgression: async (now) => {
        const progressionMeasure = startPerfMeasure("bootstrap-progression");
        try {
          await initializeProgression(getDb(), now);
          progressionMeasure.end({ outcome: "success" });
        } catch (error) {
          progressionMeasure.end({ outcome: "failure" });
          throw error;
        }
      },
      readPreferences: async () => {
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial app bootstrap must populate shell state on mount
    bootstrap();
    return () => {
      cancelledRef.current = true;
    };
  }, [bootstrap]);

  const fontsReady = fontsLoaded || Boolean(fontError);

  useEffect(() => {
    if (shellState.kind === "loading" || !fontsReady) {
      return;
    }
    void updateSplash(false);
  }, [fontsReady, shellState.kind]);

  if (shellState.kind === "recovery") {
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

function RootNavigator() {
  const colorScheme = useColorScheme();
  const { themeId } = useSettings();
  const mode = resolveThemeMode(
    themeId,
    colorScheme === "dark" ? "dark" : "light",
  );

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
      <ToastHost testID="app-toast-host" />
      <RewardCelebrationHost />
    </ThemeProvider>
  );
}
