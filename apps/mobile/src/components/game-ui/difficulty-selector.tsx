/**
 * DifficultySelector — Clean Elevate segmented control for difficulty levels.
 *
 * Renders `Easy`, `Normal`, `Hard`, `Expert`, `Adaptive` in a 1px hairline
 * track with a poised Slate-Cobalt active fill and zero chunky bottom lip.
 */
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioHapticsEnabled, useBrioTheme } from '@/brio/theme';
import { DIFFICULTY_LABELS, testId } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';

export interface DifficultySelectorProps {
  gameId: string;
  selected: DifficultyLevel | null;
  onSelect: (level: DifficultyLevel) => void;
}

export function DifficultySelector({ gameId, selected, onSelect }: DifficultySelectorProps) {
  const t = useBrioTheme();
  const hapticsEnabled = useBrioHapticsEnabled();

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.border,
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
              if (hapticsEnabled && Platform.OS !== 'web') {
                void Haptics.selectionAsync().catch(() => {});
              }
              onSelect(level as DifficultyLevel);
            }}
            style={({ pressed }) => [
              styles.pill,
              isSelected
                ? {
                    backgroundColor: t.primary,
                    borderColor: 'transparent',
                  }
                : {
                    backgroundColor: pressed ? t.surface : 'transparent',
                    borderColor: pressed ? t.border : 'transparent',
                  },
            ]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.82}
              style={[
                styles.label,
                {
                  color: isSelected ? t.primaryOn : t.inkSecondary,
                  fontWeight: isSelected ? '700' : '600',
                  fontFamily: BrioFonts.display,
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
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  pill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  label: {
    fontSize: 12.5,
    letterSpacing: -0.1,
  },
});
