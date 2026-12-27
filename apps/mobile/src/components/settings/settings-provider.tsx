import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import { readCosmeticSettings, setActiveCosmetics } from '@/cosmetics';
import { DEFAULT_THEME_ID, getThemeOption, THEME_SETTINGS_KEY } from '@/theme/registry';
import {
  completePreferenceHydration,
  preferenceChangesBlocked,
  requirePreferenceHydration,
  withAuthoritativePreferences,
} from './profile-preferences';

const WEB_THEME_STORAGE_KEY = 'brain-training.themeId';

function readWebStoredThemeId(): string | null {
  if (Platform.OS !== 'web') return null;
  try {
    const val = typeof window !== 'undefined' ? window.localStorage?.getItem(WEB_THEME_STORAGE_KEY) : null;
    return typeof val === 'string' && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}

function writeWebStoredThemeId(id: string): void {
  if (Platform.OS !== 'web') return;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(WEB_THEME_STORAGE_KEY, id);
    }
  } catch {
  }
}

export type SettingKey = 'sfx' | 'haptics';

export const REDUCE_ANIMATIONS_SETTINGS_KEY = 'reduceAnimations' as const;

export type Settings = Record<SettingKey, boolean>;

export const DEFAULT_SETTINGS: Settings = {
  sfx: true,
  haptics: true,
};

export function readReduceAnimationsSetting(
  profileSettings: Record<string, unknown> | undefined | null,
): boolean | undefined {
  const value = profileSettings?.[REDUCE_ANIMATIONS_SETTINGS_KEY];
  return typeof value === 'boolean' ? value : undefined;
}

export interface SettingsContextValue {
  settings: Settings;
  setSetting: (key: SettingKey, value: boolean) => void;
  reduceAnimationsOverride: boolean | undefined;
  setReduceAnimations: (value: boolean) => void;
  themeId: string;
  setThemeId: (id: string) => void;
  hydratePreferences: (profileSettings: Record<string, unknown>) => void;
  preferenceHydrationError: string | null;
  preferenceHydrationBusy: boolean;
  reconcilePreferences: (read: () => Promise<Record<string, unknown>>) => Promise<void>;
  retryPreferenceHydration: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | undefined>(undefined);

export function SettingsProvider({
  children,
  initialThemeId = DEFAULT_THEME_ID,
  initialSettings,
  initialReduceAnimations,
  onSettingsChange,
  onReduceAnimationsChange,
}: {
  children: ReactNode;
  initialThemeId?: string;
  initialSettings?: Partial<Settings>;
  initialReduceAnimations?: boolean;
  onSettingsChange?: (settings: Settings) => void | Promise<void>;
  onReduceAnimationsChange?: (value: boolean) => void | Promise<void>;
}) {
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS, ...initialSettings });
  const [reduceAnimationsOverride, setReduceAnimationsOverride] = useState<boolean | undefined>(
    initialReduceAnimations,
  );
  const [themeId, updateThemeId] = useState<string>(() => {
    if (initialThemeId !== DEFAULT_THEME_ID) return initialThemeId;
    return readWebStoredThemeId() ?? initialThemeId;
  });
  // SAFETY: Track committed settings in a ref so synchronous toggles compose without double-persisting inside StrictMode or discarded concurrent setState updaters.
  const settingsRef = useRef(settings);
  const reduceAnimationsRef = useRef(reduceAnimationsOverride);
  const [preferenceHydrationError, setPreferenceHydrationError] = useState<string | null>(null);
  const [preferenceHydrationBusy, setPreferenceHydrationBusy] = useState(false);
  const hydrationReadRef = useRef<(() => Promise<Record<string, unknown>>) | null>(null);
  const hydrationInFlightRef = useRef(false);

  const setSetting = useCallback(
    (key: SettingKey, value: boolean) => {
      if (preferenceChangesBlocked()) return;
      const next = { ...settingsRef.current, [key]: value };
      settingsRef.current = next;
      setSettings(next);
      onSettingsChange?.(next);
    },
    [onSettingsChange],
  );

  const setReduceAnimations = useCallback(
    (value: boolean) => {
      if (preferenceChangesBlocked()) return;
      reduceAnimationsRef.current = value;
      setReduceAnimationsOverride(value);
      onReduceAnimationsChange?.(value);
    },
    [onReduceAnimationsChange],
  );

  const setThemeId = useCallback((id: string) => {
    if (!preferenceChangesBlocked()) {
      updateThemeId(id);
      writeWebStoredThemeId(id);
    }
  }, []);

  const hydratePreferences = useCallback((profileSettings: Record<string, unknown>) => {
    const next = {
      sfx: typeof profileSettings.sfx === 'boolean' ? profileSettings.sfx : DEFAULT_SETTINGS.sfx,
      haptics: typeof profileSettings.haptics === 'boolean' ? profileSettings.haptics : DEFAULT_SETTINGS.haptics,
    };
    settingsRef.current = next;
    setSettings(next);
    const nextReduce = readReduceAnimationsSetting(profileSettings);
    reduceAnimationsRef.current = nextReduce;
    setReduceAnimationsOverride(nextReduce);
    const theme = profileSettings[THEME_SETTINGS_KEY];
    updateThemeId(getThemeOption(typeof theme === 'string' ? theme : DEFAULT_THEME_ID).id);
    setActiveCosmetics(readCosmeticSettings(profileSettings).equipped);
    completePreferenceHydration();
  }, []);

  const reconcilePreferences = useCallback(async (read: () => Promise<Record<string, unknown>>) => {
    hydrationReadRef.current = read;
    requirePreferenceHydration();
    hydrationInFlightRef.current = true;
    setPreferenceHydrationBusy(true);
    try {
      hydratePreferences(await read());
      hydrationReadRef.current = null;
      setPreferenceHydrationError(null);
    } catch (error) {
      // SAFETY: Provider owns canonical read-retry state so navigating away cannot drop the write lock or relabel a committed import/wipe as failed.
      setPreferenceHydrationError(error instanceof Error ? error.message : String(error));
    } finally {
      hydrationInFlightRef.current = false;
      setPreferenceHydrationBusy(false);
    }
  }, [hydratePreferences]);

  const retryPreferenceHydration = useCallback(async () => {
    const read = hydrationReadRef.current;
    if (!read || hydrationInFlightRef.current) return;
    hydrationInFlightRef.current = true;
    await withAuthoritativePreferences(() => reconcilePreferences(read));
  }, [reconcilePreferences]);

  const value = useMemo(
    () => ({ settings, setSetting, reduceAnimationsOverride, setReduceAnimations, themeId, setThemeId,
      hydratePreferences, preferenceHydrationError, preferenceHydrationBusy, reconcilePreferences,
      retryPreferenceHydration }),
    [settings, setSetting, reduceAnimationsOverride, setReduceAnimations, themeId, setThemeId,
      hydratePreferences, preferenceHydrationError, preferenceHydrationBusy, reconcilePreferences,
      retryPreferenceHydration],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
}

export function useOptionalSettings(): SettingsContextValue | undefined {
  return useContext(SettingsContext);
}
