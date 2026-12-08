/**
 * LetterTiles — tactile letter-tile unscrambling board for Word Scramble.
 *
 * Players tap letter tiles in the scrambled rack to place them into the answer
 * slots, and tap any placed slot (or Backspace / Clear) to return letters and
 * adjust their spelling before submitting.
 */
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget } from '@/components/a11y/touch-target';
import { GameButton } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';

export interface LetterTilesProps {
  /** Scrambled letters to arrange. */
  scrambled: string;
  /** Indices into `scrambled` placed into the answer slots in order. */
  placedIndices: readonly number[];
  /** True during roundResult (read-only verdict view). */
  disabled?: boolean;
  /** Verdict state when `disabled` is true. */
  outcome?: 'passed' | 'failed' | null;
  /** Optional prefix for tutorial vs gameplay testIDs. */
  testIdPrefix?: string;
  onPlaceLetter: (tileIndex: number, event?: GestureResponderEvent) => void;
  onUnplaceLetter: (slotIndex: number, event?: GestureResponderEvent) => void;
  onBackspace: (event?: GestureResponderEvent) => void;
  onClear: (event?: GestureResponderEvent) => void;
}

export const LetterTiles = memo(function LetterTiles({
  scrambled,
  placedIndices,
  disabled = false,
  outcome = null,
  testIdPrefix,
  onPlaceLetter,
  onUnplaceLetter,
  onBackspace,
  onClear,
}: LetterTilesProps) {
  const theme = useTheme();
  const letters = useMemo(() => scrambled.split(''), [scrambled]);
  const usedSet = useMemo(() => new Set(placedIndices), [placedIndices]);

  const makeId = (...parts: string[]) =>
    testIdPrefix ? testId(GAME_ID, testIdPrefix, ...parts) : testId(GAME_ID, ...parts);

  const slotBorderColor =
    outcome === 'passed'
      ? theme.success
      : outcome === 'failed'
        ? theme.danger
        : theme.language;
  const slotBgColor =
    outcome === 'passed'
      ? theme.successSoft
      : outcome === 'failed'
        ? theme.dangerSoft
        : theme.languageSoft;
  const slotTextColor =
    outcome === 'passed'
      ? theme.successText
      : outcome === 'failed'
        ? theme.dangerText
        : theme.language;

  return (
    <View style={styles.container}>
      {/* Answer slots */}
      <View
        style={styles.row}
        testID={makeId('answer-slots')}
        accessibilityLabel={`Built word: ${
          placedIndices.length > 0
            ? placedIndices.map((i) => letters[i]?.toUpperCase() ?? '').join('')
            : 'empty'
        }`}>
        {letters.map((_, slotIndex) => {
          const tileIndex = placedIndices[slotIndex];
          const letter = tileIndex !== undefined ? letters[tileIndex]?.toUpperCase() : '';
          const filled = tileIndex !== undefined;
          return (
            <Pressable
              key={`slot-${slotIndex}`}
              testID={makeId('answer-slot', String(slotIndex))}
              accessibilityRole="button"
              accessibilityLabel={
                filled
                  ? `Slot ${slotIndex + 1}: ${letter}, tap to remove`
                  : `Slot ${slotIndex + 1}: empty`
              }
              accessibilityState={{ disabled: disabled || !filled }}
              disabled={disabled || !filled}
              onPress={(event) => onUnplaceLetter(slotIndex, event)}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: filled ? slotBgColor : theme.surface,
                  borderColor: filled ? slotBorderColor : theme.border,
                  opacity: pressed && filled ? 0.65 : 1,
                },
              ]}>
              <ThemedText
                type="headline"
                style={{ color: filled ? slotTextColor : theme.textSecondary }}>
                {filled ? letter : '·'}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* Scrambled letter rack */}
      <View style={styles.row} testID={makeId('letter-rack')}>
        {letters.map((rawLetter, tileIndex) => {
          const upper = rawLetter.toUpperCase();
          const used = usedSet.has(tileIndex);
          const tileDisabled = disabled || used;
          return (
            <Pressable
              key={`tile-${tileIndex}`}
              testID={makeId('letter-tile', String(tileIndex))}
              accessibilityRole="button"
              accessibilityLabel={`Letter ${upper}`}
              accessibilityState={{ disabled: tileDisabled }}
              disabled={tileDisabled}
              onPress={(event) => onPlaceLetter(tileIndex, event)}
              style={({ pressed }) => [
                styles.tile,
                {
                  backgroundColor: used ? theme.border : theme.language,
                  borderColor: used ? theme.border : theme.language,
                  opacity: pressed ? 0.7 : used ? 0.35 : 1,
                },
              ]}>
              <ThemedText
                type="headline"
                style={{ color: used ? theme.textSecondary : theme.languageOn }}>
                {upper}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {/* Editing controls */}
      {!disabled ? (
        <View style={styles.controls}>
          <GameButton
            testID={makeId('backspace')}
            label="Backspace"
            variant="secondary"
            disabled={placedIndices.length === 0}
            onPress={onBackspace}
          />
          <GameButton
            testID={makeId('clear')}
            label="Clear"
            variant="secondary"
            disabled={placedIndices.length === 0}
            onPress={onClear}
          />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.oneHalf,
  },
  tile: {
    ...MinTouchTarget,
    minWidth: 46,
    minHeight: 48,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: {
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
  },
});
