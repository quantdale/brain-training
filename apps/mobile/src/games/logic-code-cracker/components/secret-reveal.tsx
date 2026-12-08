/**
 * SecretReveal — displays the secret code after a round ends.
 *
 * Shown during the roundResult phase to reveal what the player was
 * trying to guess. The code is displayed as colored pegs.
 */
import { StyleSheet, View } from 'react-native';
import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

export interface SecretRevealProps {
  /** The secret code to reveal. */
  secretCode: readonly number[];
}

export function SecretReveal({ secretCode }: SecretRevealProps) {
  const theme = useTheme();
  const { pegSize, onLayout } = useCodePegSize(secretCode.length);
  return (
    <View style={styles.container} testID={testId(GAME_ID, 'secret-reveal')}>
      <ThemedText type="caption" themeColor="textSecondary">
        The code was:
      </ThemedText>
      <View style={styles.pegs} onLayout={onLayout} testID={testId(GAME_ID, 'secret-pegs')}>
        {secretCode.map((colorIndex, i) => (
          <View
            key={i}
            testID={testId(GAME_ID, 'secret-peg', String(i))}
            accessibilityLabel={`${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`}
            style={[
              styles.peg,
              { width: pegSize, height: pegSize, backgroundColor: COLOR_PALETTE[colorIndex], borderColor: theme.border },
            ]}>
            <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.55)} />
          </View>
        ))}
      </View>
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
