/**
 * CurrentGuess — displays the guess currently being built.
 *
 * Shows empty slots for the code length, with filled slots for colors
 * already selected. Provides a clear button to reset the current guess.
 */
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { GameButton } from './button';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

export interface CurrentGuessProps {
  /** The colors currently selected (0-based indices). */
  currentGuess: readonly number[];
  /** Total code length (number of pegs). */
  codeLength: number;
  /** Whether to show the clear button. */
  showClear?: boolean;
  /** Callback when clear is pressed. */
  onClear?: () => void;
}

export function CurrentGuess({
  currentGuess,
  codeLength,
  showClear = false,
  onClear,
}: CurrentGuessProps) {
  const theme = useTheme();
  const { pegSize, onLayout } = useCodePegSize(codeLength);

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'current-guess')}>
      <View style={styles.pegs} onLayout={onLayout} testID={testId(GAME_ID, 'guess-pegs')}>
        {Array.from({ length: codeLength }, (_, i) => {
          const colorIndex = i < currentGuess.length ? currentGuess[i] : null;
          return (
            <View
              key={i}
              testID={testId(GAME_ID, 'guess-peg', String(i))}
              accessibilityLabel={
                colorIndex !== null
                  ? `Slot ${i + 1}: ${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`
                  : `Slot ${i + 1}: empty`
              }
              style={[
                styles.peg,
                {
                  width: pegSize,
                  height: pegSize,
                  backgroundColor: colorIndex !== null ? COLOR_PALETTE[colorIndex] : theme.border,
                  borderColor: theme.border,
                },
              ]}>
              {colorIndex !== null ? (
                <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.55)} />
              ) : null}
            </View>
          );
        })}
      </View>
      {showClear && currentGuess.length > 0 && onClear ? (
        <GameButton
          small
          variant="secondary"
          testID={testId(GAME_ID, 'clear-guess')}
          label="Clear"
          onPress={onClear}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.two,
    width: '100%',
  },
  pegs: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    justifyContent: 'center',
  },
  peg: {
    flexShrink: 0,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
