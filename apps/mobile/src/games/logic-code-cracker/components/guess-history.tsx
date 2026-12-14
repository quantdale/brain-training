/**
 * GuessHistory — recessed architectural cipher log for Code Cracker.
 *
 * Each row frames a previous attempt inside a vellum/slate vault strip with
 * indexed row plates, gleaming beveled enamel tokens, and glowing feedback LEDs.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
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
  const p = useCortexTheme();

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'guess-history')}>
      <View style={styles.headerRow}>
        <Text style={[styles.headerPlate, { color: p.muted }]}>CIPHER LOG</Text>
        <Text style={[styles.budgetLabel, { color: p.inkSecondary }]}>
          Guess {guessesUsed}/{guessBudget}
        </Text>
      </View>

      {guesses.map((entry, index) => (
        <View
          key={index}
          style={[
            styles.row,
            {
              borderColor: p.rule,
              backgroundColor: p.vellum,
            },
          ]}
          testID={testId(GAME_ID, 'history-row', String(index))}>
          <View style={styles.topLine}>
            <View
              style={[
                styles.indexBadge,
                { backgroundColor: p.field, borderColor: p.rule },
              ]}
              importantForAccessibility="no-hide-descendants">
              <Text style={[styles.indexText, { color: p.muted }]}>
                {String(index + 1).padStart(2, '0')}
              </Text>
            </View>
            <View
              style={[
                styles.guessPegs,
                { backgroundColor: p.field, borderColor: p.rule },
              ]}
              accessibilityLabel={entry.guess
                .map((colorIndex) => `${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`)
                .join(', ')}>
              {entry.guess.map((colorIndex, pegIndex) => (
                <View
                  key={pegIndex}
                  testID={testId(GAME_ID, 'history-peg', `${index}-${pegIndex}`)}
                  style={[
                    styles.guessPeg,
                    { backgroundColor: COLOR_PALETTE[colorIndex] },
                  ]}>
                  <View style={styles.glossArc} pointerEvents="none" />
                  <PegSymbol
                    colorIndex={colorIndex}
                    size={16}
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
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.one,
  },
  headerPlate: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  budgetLabel: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  row: {
    alignItems: 'flex-start',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.twoHalf,
    borderRadius: Radii.medium,
    borderWidth: 1,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  indexBadge: {
    paddingHorizontal: Spacing.oneHalf,
    paddingVertical: 3,
    borderRadius: Radii.extraSmall,
    borderWidth: 1,
  },
  indexText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  guessPegs: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
    paddingHorizontal: Spacing.oneHalf,
    paddingVertical: Spacing.one,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  guessPeg: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  glossArc: {
    position: 'absolute',
    top: 2,
    left: 6,
    right: 6,
    height: 4,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
});
