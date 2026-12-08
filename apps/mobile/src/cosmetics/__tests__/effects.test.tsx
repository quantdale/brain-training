/**
 * Wired visual effects for equipped `accent` & `celebration` cosmetics (PR-21).
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import {
  contrastRatio,
  TEXT_CONTRAST_MIN,
  UI_CONTRAST_MIN,
} from '@/theme/contrast';
import { Colors } from '@/theme/tokens';
import {
  ACCENT_COSMETIC_PALETTES,
  applyAccentCosmetic,
  CELEBRATION_COSMETIC_STYLES,
  DEFAULT_CELEBRATION_STYLE,
  resetActiveCosmeticsForTests,
  resolveCelebrationCosmeticStyle,
  setActiveCosmeticSlot,
} from '../index';

describe('accent cosmetic theme effects (PR-21)', () => {
  afterEach(async () => {
    await act(async () => {
      resetActiveCosmeticsForTests();
    });
  });

  it('leaves the default theme untouched when no custom accent or indigo is equipped', () => {
    expect(applyAccentCosmetic(Colors.light, 'light', undefined)).toBe(Colors.light);
    expect(applyAccentCosmetic(Colors.light, 'light', 'cos-accent-indigo')).toBe(Colors.light);
    expect(applyAccentCosmetic(Colors.dark, 'dark', 'cos-accent-indigo')).toBe(Colors.dark);
    expect(applyAccentCosmetic(Colors.light, 'light', 'cos-accent-unknown')).toBe(Colors.light);
  });

  it('applies distinct, WCAG-AA contrast-safe accent palettes in light and dark modes', () => {
    for (const [id, pair] of Object.entries(ACCENT_COSMETIC_PALETTES)) {
      for (const mode of ['light', 'dark'] as const) {
        const base = Colors[mode];
        const themed = applyAccentCosmetic(base, mode, id);
        expect(themed.accent).toBe(pair[mode].base);
        expect(themed.accent).not.toBe(base.accent);
        expect(themed.accentText).toBe(pair[mode].text);
        expect(themed.accentSoft).toBe(pair[mode].soft);
        expect(themed.accentSoftText).toBe(pair[mode].softText);
        expect(themed.accentOn).toBe(pair[mode].on);
        expect(themed.accentStrong).toBe(pair[mode].strong);

        expect(contrastRatio(themed.accentText, base.surface)).toBeGreaterThanOrEqual(
          TEXT_CONTRAST_MIN,
        );
        expect(contrastRatio(themed.accentText, base.background)).toBeGreaterThanOrEqual(
          TEXT_CONTRAST_MIN,
        );
        expect(contrastRatio(themed.accent, base.surface)).toBeGreaterThanOrEqual(
          UI_CONTRAST_MIN,
        );
        expect(contrastRatio(themed.accentSoftText, themed.accentSoft)).toBeGreaterThanOrEqual(
          TEXT_CONTRAST_MIN,
        );
        expect(contrastRatio(themed.accentOn, themed.accent)).toBeGreaterThanOrEqual(
          TEXT_CONTRAST_MIN,
        );
      }
    }
  });

  it('useTheme reacts live when an accent cosmetic is equipped', async () => {
    function AccentProbe() {
      const theme = useTheme();
      return <Text testID="accent-probe">{theme.accent}</Text>;
    }

    const { getByTestId } = await render(<AccentProbe />);
    const initialAccent = getByTestId('accent-probe').props.children;
    expect(initialAccent).toBe(Colors.light.accent);

    await act(async () => {
      setActiveCosmeticSlot('accent', 'cos-accent-emerald');
    });
    expect(getByTestId('accent-probe').props.children).toBe(
      ACCENT_COSMETIC_PALETTES['cos-accent-emerald'].light.base,
    );

    await act(async () => {
      setActiveCosmeticSlot('accent', 'cos-accent-amber');
    });
    expect(getByTestId('accent-probe').props.children).toBe(
      ACCENT_COSMETIC_PALETTES['cos-accent-amber'].light.base,
    );
  });
});

describe('celebration cosmetic styles (PR-21)', () => {
  it('resolves distinct visible motifs for confetti and fireworks celebrations', () => {
    expect(resolveCelebrationCosmeticStyle(undefined)).toBe(DEFAULT_CELEBRATION_STYLE);
    expect(resolveCelebrationCosmeticStyle('cos-celebrate-classic')).toBe(
      DEFAULT_CELEBRATION_STYLE,
    );

    const confetti = resolveCelebrationCosmeticStyle('cos-celebrate-confetti');
    expect(confetti.defaultEmoji).toBe('🎊');
    expect(confetti.flourish).toBeTruthy();
    expect(confetti.borderColor).not.toBe(DEFAULT_CELEBRATION_STYLE.borderColor);

    const fireworks = resolveCelebrationCosmeticStyle('cos-celebrate-fireworks');
    expect(fireworks.defaultEmoji).toBe('🎆');
    expect(fireworks.flourish).toBeTruthy();
    expect(fireworks.borderColor).not.toBe(confetti.borderColor);
    expect(Object.keys(CELEBRATION_COSMETIC_STYLES)).toEqual([
      'cos-celebrate-classic',
      'cos-celebrate-confetti',
      'cos-celebrate-fireworks',
    ]);
  });
});
