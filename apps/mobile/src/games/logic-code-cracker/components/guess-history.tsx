/**
 * GuessHistory — PRISM Obsidian Deduction Board with crisp hairline row dividers.
 *
 * Displays previous guesses as luminous crystal orbs (specular highlight dot +
 * `PegSymbol`) paired with emerald/amber feedback pips inside a unified sleek
 * deduction board.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts } from '@/prism/theme';
import { testId } from '@/sdk';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { FeedbackPegs } from './feedback-pegs';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { GAME_ID } from '../types';
import type { GuessEntry } from '../types';

export interface GuessHistoryProps {
  /** Previous guesses in this round. */
  guesses: readonly GuessEntry[];
  /** Number of guesses used so far. */
  guessesUsed: number;
  /** Maximum guesses allowed. */
  guessBudget: number;
}

export function GuessHistory({ guesses, guessesUsed, guessBudget }: GuessHistoryProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'guess-history')}>
      <View style={styles.headerRow}>
        <Text style={[styles.budgetLabel, { color: p.inkSecondary }]}>
          Guess {guessesUsed}/{guessBudget}
        </Text>
      </View>

      {guesses.length > 0 ? (
        <View
          style={[
            styles.board,
            {
              backgroundColor: p.surface,
              borderColor: p.hairline,
            },
          ]}>
          {guesses.map((entry, index) => (
            <View
              key={index}
              style={[
                styles.row,
                index > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: p.hairline,
                },
              ]}
              testID={testId(GAME_ID, 'history-row', String(index))}>
              <View style={styles.topLine}>
                <Text
                  style={[styles.indexText, { color: p.inkMuted }]}
                  importantForAccessibility="no-hide-descendants">
                  {String(index + 1).padStart(2, '0')}
                </Text>

                <View
                  style={styles.guessPegs}
                  accessibilityLabel={entry.guess
                    .map((colorIndex) => `${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`)
                    .join(', ')}>
                  {entry.guess.map((colorIndex, pegIndex) => (
                    <View
                      key={pegIndex}
                      testID={testId(GAME_ID, 'history-peg', `${index}-${pegIndex}`)}
                      style={[
                        styles.guessOrb,
                        { backgroundColor: COLOR_PALETTE[colorIndex] },
                      ]}>
                      <View style={styles.orbSpecular} pointerEvents="none" />
                      <PegSymbol
                        colorIndex={colorIndex}
                        size={15}
                        testID={testId(GAME_ID, 'history-symbol', `${index}-${pegIndex}`)}
                      />
                    </View>
                  ))}
                </View>
              </View>

              <FeedbackPegs
                feedback={entry.feedback}
                testID={testId(GAME_ID, 'history-feedback', String(index))}
              />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.one,
  },
  budgetLabel: {
    fontFamily: PrismFonts.mono,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  board: {
    width: '100%',
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  row: {
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  indexText: {
    fontFamily: PrismFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 20,
  },
  guessPegs: {
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
  },
  guessOrb: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  orbSpecular: {
    position: 'absolute',
    top: 3,
    left: 5,
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
});
