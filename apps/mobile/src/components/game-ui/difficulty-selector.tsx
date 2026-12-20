/**
 * DifficultySelector — Sculpted tactile game difficulty keys.
 *
 * Renders `Easy`, `Normal`, `Hard`, `Expert`, `Adaptive` as physical stone-key
 * pills with bottom lip depth (`borderBottomWidth: 2.5`) and a luminous
 * glowing selected state inside a frosted recessed tray.
 */
import * as Haptics from 'expo-haptics';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioHapticsEnabled, useBrioTheme } from '@/brio/theme';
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
              {
                borderBottomWidth: pressed ? 1 : 2.5,
                transform: [{ translateY: pressed ? 1.5 : 0 }],
              },
              isSelected
                ? {
                    backgroundColor: t.primary,
                    borderColor: t.dark
                      ? 'rgba(255, 204, 190, 0.44)'
                      : 'rgba(255, 255, 255, 0.36)',
                    borderBottomColor: t.primaryLip,
                    boxShadow: t.dark
                      ? `0 4px 14px ${hexAlpha(t.primary, 0.46)}`
                      : `0 4px 12px ${hexAlpha(t.primary, 0.30)}`,
                  }
                : {
                    backgroundColor: pressed ? t.cardGlassStrong : t.cardGlass,
                    borderColor: t.border,
                    borderBottomColor: t.cardLip,
                  },
            ]}>
            {isSelected ? <View style={styles.selectedGleam} /> : null}
            <Text
              style={[
                styles.label,
                {
                  color: isSelected ? t.primaryOn : t.inkSecondary,
                  fontWeight: isSelected ? '800' : '600',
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
    flexWrap: 'wrap',
    alignItems: 'center',
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    gap: 5,
  },
  pill: {
    flexGrow: 1,
    flexShrink: 1,
    maxWidth: '100%',
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  selectedGleam: {
    position: 'absolute',
    top: 0,
    left: 6,
    right: 6,
    height: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.30)',
  },
  label: {
    fontSize: 12,
    letterSpacing: -0.1,
    textAlign: 'center',
  },
});
