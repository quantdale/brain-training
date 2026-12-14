/**
 * FeedbackPegs — glowing Brass-Gold (exact) and Ivory-Ring (misplaced) LED
 * indicators for Code Cracker guesses.
 *
 * Dual-coded via filled vs hollow ring geometry AND explicit numeric caption
 * (`N exact · M color only`) so zero-match rows and color-vision-deficient
 * players get unambiguous feedback.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import type { GuessFeedback } from '../types';

export interface FeedbackPegsProps {
  feedback: GuessFeedback;
  testID?: string;
}

export function FeedbackPegs({ feedback, testID }: FeedbackPegsProps) {
  const p = useCortexTheme();
  const total = feedback.exact + feedback.colorOnly;

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: p.stage, borderColor: p.stageBorder },
      ]}
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${feedback.exact} exact, ${feedback.colorOnly} color only`}>
      {total > 0 ? (
        <View style={styles.row}>
          {Array.from({ length: total }, (_, i) => {
            const isExact = i < feedback.exact;
            return (
              <View
                key={`match-${i}`}
                testID={isExact ? testId(testID ?? '', 'exact') : testId(testID ?? '', 'color-only')}
                style={[
                  styles.peg,
                  isExact
                    ? {
                        backgroundColor: p.brass,
                        borderColor: p.dark ? '#FDE8A6' : '#F5C842',
                        borderWidth: 1.5,
                      }
                    : {
                        backgroundColor: 'transparent',
                        borderColor: p.stageInk,
                        borderWidth: 2.2,
                      },
                ]}>
                {isExact ? (
                  <View style={styles.ledSpec} pointerEvents="none" />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <Text style={[styles.caption, { color: p.stageMuted }]}>
        {feedback.exact} exact · {feedback.colorOnly} color only
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radii.small,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
    alignItems: 'center',
  },
  peg: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ledSpec: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    transform: [{ translateX: -1.5 }, { translateY: -1.5 }],
  },
  caption: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
