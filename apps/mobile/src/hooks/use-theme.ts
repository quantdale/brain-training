import { useOptionalSettings } from '@/components/settings/settings-provider';
import { Colors } from '@/constants/theme';
import { applyAccentCosmetic, useActiveCosmetics } from '@/cosmetics';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { DEFAULT_THEME_ID, resolveThemeMode } from '@/theme/registry';

export function useTheme() {
  const scheme = useColorScheme();
  const themeId = useOptionalSettings()?.themeId ?? DEFAULT_THEME_ID;
  const theme = resolveThemeMode(themeId, scheme === 'dark' ? 'dark' : 'light');
  const activeCosmetics = useActiveCosmetics();

  return applyAccentCosmetic(Colors[theme], theme, activeCosmetics.accent);
}
