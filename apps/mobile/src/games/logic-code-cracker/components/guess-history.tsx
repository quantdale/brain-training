/**
 * GuessHistory — BRIO 3D Tabletop Code-Breaker History Board.
 *
 * Displays previous guesses as glossy 3D beveled marbles (specular shine dot +
 * bottom lip + `PegSymbol`) paired with crisp emerald/amber feedback pips
 * inside a tactile tabletop card (`borderBottomWidth: 4`).
 */
import { StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { COLOR_LIP_PALETTE, COLOR_NAMES, COLOR_PALETTE } from './color-picker';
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
  const t = useBrioTheme();

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'guess-history')}>
      <View style={styles.headerRow}>
        <View
          style={[
            styles.budgetPill,
            {
              backgroundColor: t.surfaceAlt,
              borderColor: t.border,
            },
          ]}>
          <Text style={[styles.budgetLabel, { color: t.inkSecondary }]}>
            Guess {guessesUsed}/{guessBudget}
          </Text>
        </View>
      </View>

      {guesses.length > 0 ? (
        <View
          style={[
            styles.board,
            {
              backgroundColor: t.surface,
              borderColor: t.border,
              borderBottomColor: t.cardLip,
            },
          ]}>
          {guesses.map((entry, index) => (
            <View
              key={index}
              style={[
                styles.row,
                index % 2 === 1 && {
                  backgroundColor: hexAlpha(t.surfaceAlt, t.dark ? 0.34 : 0.45),
                },
                index > 0 && {
                  borderTopWidth: 1,
                  borderTopColor: t.border,
                },
              ]}
              testID={testId(GAME_ID, 'history-row', String(index))}>
              <View style={styles.topLine}>
                <View
                  style={[
                    styles.indexBadge,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                    },
                  ]}
                  importantForAccessibility="no-hide-descendants">
                  <Text style={[styles.indexText, { color: t.inkMuted }]}>
                    {String(index + 1).padStart(2, '0')}
                  </Text>
                </View>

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
                        {
                          backgroundColor: COLOR_PALETTE[colorIndex],
                          borderBottomColor: COLOR_LIP_PALETTE[colorIndex],
                        },
                      ]}>
                      <View style={styles.orbSheen} pointerEvents="none" />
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
  budgetPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  budgetLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  board: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  row: {
    alignItems: 'flex-start',
    gap: 9,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  indexBadge: {
    minWidth: 26,
    height: 22,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  indexText: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  guessPegs: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  guessOrb: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.25,
    borderColor: 'rgba(255, 255, 255, 0.42)',
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  orbSheen: {
    position: 'absolute',
    top: 1.5,
    left: 4,
    right: 4,
    height: 9,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  orbSpecular: {
    position: 'absolute',
    top: 3.5,
    left: 5.5,
    width: 5.5,
    height: 4,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    transform: [{ rotate: '-20deg' }],
  },
});
