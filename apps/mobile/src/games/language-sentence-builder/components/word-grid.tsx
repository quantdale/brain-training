/**
 * WordChips — the interactive word-tap surface for the Sentence Builder game.
 *
 * Renders scrambled words as tappable chips. Already-placed words are dimmed.
 * Preserves layout width across remounts via the `fieldWidth` prop from the parent.
 *
 * The list is memoized, and each chip is its own memoized leaf that invokes the
 * stable `onTapWord(index)` handler internally. This keeps an unchanged chip
 * from re-rendering when an unrelated chip is tapped (only the tapped chip's
 * `isTapped` changes).
 */
import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget } from '@/components/a11y/touch-target';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';

export interface WordChipsProps {
  words: readonly string[];
  tappedIndices: readonly number[];
  disabled?: boolean;
  /** Semantic testID scope segment (e.g. 'word-grid' or 'tutorial-grid'). */
  testIDScope: string;
  onTapWord: (scrambledIndex: number) => void;
}

/** One tappable word. Memoized so only the tapped chip re-renders. */
const WordChip = memo(function WordChip({
  word,
  index,
  isTapped,
  disabled,
  testIDScope,
  onTapWord,
}: {
  word: string;
  index: number;
  isTapped: boolean;
  disabled: boolean;
  testIDScope: string;
  onTapWord?: (scrambledIndex: number) => void;
}) {
  const theme = useTheme();
  const isDisabled = disabled || isTapped;
  return (
    <Pressable
      testID={testId(GAME_ID, testIDScope, 'word', String(index))}
      accessibilityRole="button"
      accessibilityLabel={word}
      accessibilityState={{ disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onTapWord ? () => onTapWord(index) : undefined}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: isTapped ? theme.border : theme.language,
          borderColor: isTapped ? theme.border : theme.language,
          opacity: pressed ? 0.7 : isTapped ? 0.4 : 1,
        },
      ]}>
      <ThemedText type="smallBold" style={{ color: isTapped ? theme.textSecondary : theme.languageOn }} numberOfLines={1}>
        {word}
      </ThemedText>
    </Pressable>
  );
});

export const WordChips = memo(function WordChips({
  words,
  tappedIndices,
  disabled = false,
  testIDScope,
  onTapWord,
}: WordChipsProps) {
  const tappedSet = useMemo(() => new Set(tappedIndices), [tappedIndices]);

  return (
    <View style={styles.grid} testID={testId(GAME_ID, testIDScope)}>
      {words.map((word, index) => (
        <WordChip
          key={`${word}-${index}`}
          word={word}
          index={index}
          isTapped={tappedSet.has(index)}
          disabled={disabled}
          testIDScope={testIDScope}
          onTapWord={onTapWord}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.oneHalf,
    padding: Spacing.two,
    minHeight: 48,
  },
  chip: {
    // Campaign 065: chips previously rendered at 36 dp with no hit-slop,
    // below the shared 44 dp contract; the floor now comes from the single
    // source of truth.
    ...MinTouchTarget,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    paddingVertical: Spacing.oneHalf,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
