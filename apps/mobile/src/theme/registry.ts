/**
 * Theme registry seam — BRIO Daylight Studio (Light, default) & Midnight Arcade (Dark).
 */
export interface ThemeOption {
  id: string;
  label: string;
  mode: 'system' | 'light' | 'dark';
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'system', label: 'System', mode: 'system' },
  { id: 'light', label: 'Daylight', mode: 'light' },
  { id: 'dark', label: 'Midnight', mode: 'dark' },
] as const satisfies readonly ThemeOption[];

export const DEFAULT_THEME_ID = 'light';

export const THEME_SETTINGS_KEY = 'theme';

export function getThemeOption(id: string | null | undefined): ThemeOption {
  const match = THEME_OPTIONS.find((option) => option.id === id);
  return match ?? THEME_OPTIONS[1];
}

export function resolveThemeMode(
  themeId: string | null | undefined,
  systemScheme: 'light' | 'dark' | null | undefined,
): 'light' | 'dark' {
  const mode = getThemeOption(themeId).mode;
  if (mode === 'system') {
    return systemScheme ?? 'light';
  }
  return mode;
}
