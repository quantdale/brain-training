/** The shared stage follows the current game-world theme and keeps its
 * bounded card geometry in both appearance modes. */
import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { BRIO_DARK, BRIO_LIGHT } from '@/brio/theme';
import { SettingsProvider } from '@/components/settings/settings-provider';
import { Card } from '@/components/ui/card';

describe('Card stage game-world surface', () => {
  it.each([
    { mode: 'light' as const, theme: BRIO_LIGHT },
    { mode: 'dark' as const, theme: BRIO_DARK },
  ])('uses the $mode stage surface, border and depth', async ({ mode, theme }) => {
    await render(<SettingsProvider initialThemeId={mode}>
      <Card variant="stage" testID="stage-card"><Text>artifact</Text></Card>
    </SettingsProvider>);
    expect(StyleSheet.flatten(screen.getByTestId('stage-card').props.style)).toMatchObject({
      backgroundColor: theme.cardGlassStrong,
      borderColor: theme.border,
      borderBottomColor: theme.cardLip,
      borderWidth: 1,
      borderBottomWidth: 3,
      borderRadius: 22,
    });
  });
});
