/**
 * DifficultySelector — PRISM sleek segmented pill selector for difficulty levels.
 */
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { DEFAULT_SETTINGS, useOptionalSettings } from '@/components/settings/settings-provider';
import { PrismFonts, usePrismTheme } from '@/prism/theme';
import { DIFFICULTY_LABELS, testId } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';

export interface DifficultySelectorProps {
  gameId: string;
  selected: DifficultyLevel | null;
  onSelect: (level: DifficultyLevel) => void;
}

export function DifficultySelector({ gameId, selected, onSelect }: DifficultySelectorProps) {
  const p = usePrismTheme();
  const settings = useOptionalSettings()?.settings ?? DEFAULT_SETTINGS;

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: p.dark ? 'rgba(255,255,255,0.06)' : 'rgba(12,13,17,0.05)',
          borderColor: p.hairline,
        },
      ]}
      accessibilityRole="radiogroup"
      accessibilityLabel="Difficulty">
      {Object.entries(DIFFICULTY_LABELS).map(([level, label]) => {
        const isSelected = selected === level;
        return (
          <Pressable
            key={level}
            testID={testId(gameId, 'difficulty', level)}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSelected }}
            accessibilityHint={
              isSelected ? `Selected difficulty: ${label}` : `Set difficulty to ${label}`
            }
            onPress={() => {
              if (settings.haptics && Platform.OS !== 'web') {
                void Haptics.selectionAsync().catch(() => {});
              }
              onSelect(level as DifficultyLevel);
            }}
            style={({ pressed }) => [
              styles.pill,
              isSelected
                ? { backgroundColor: p.ctaFill }
                : { backgroundColor: 'transparent' },
              pressed && !isSelected ? { opacity: 0.7 } : null,
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: isSelected ? p.ctaInk : p.inkSecondary,
                  fontWeight: isSelected ? '700' : '600',
                  fontFamily: PrismFonts.sans,
                },
              ]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 2,
  },
  pill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  label: {
    fontSize: 13,
    letterSpacing: -0.1,
  },
});
